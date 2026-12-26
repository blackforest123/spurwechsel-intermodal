import type { ComputedRoute, KnowledgeNode } from '../types/graph';

/**
 * Compact tuple format stored in `public/data/station-ids.json`:
 * [name, dbIdNum, sbbIdNumOr0IfSame, lat3, lon3, isMainStation(0|1)]
 * Derived from open-source `trainline-eu/stations` (ODbL) for DE/CH/FR/AT/IT rail stations.
 */
export type StationIndexTuple = [string, number, number, number, number, 0 | 1];

export interface ResolvedStationIds {
  /** Official canonical rail station name (used in bahn.de / sbb.ch deep links) */
  name: string;
  /** 7-digit DB EVA/IBNR ID for bahn.de `soid`/`zoid` */
  dbId?: string;
  /** 7-digit SBB DiDok/UIC ID for sbb.ch `stops=..._I<id>` */
  sbbId?: string;
  /** Where the IDs came from */
  source: 'curated' | 'index' | 'opendata_ch' | 'fallback';
}

export interface ResolvedRouteBookingStations {
  from: ResolvedStationIds;
  to: ResolvedStationIds;
  /** Departure time of the first rail/transit leg (HH:MM) */
  transitDepartTime?: string;
}

const OPENDATA_CH_URL = 'https://transport.opendata.ch/v1/locations';
const STATION_INDEX_URL = './data/station-ids.json';

let stationIndexPromise: Promise<StationIndexTuple[]> | null = null;
let injectedStationIndex: StationIndexTuple[] | null = null;
const opendataCache = new Map<string, { name: string; id: string } | null>();

/** Allows tests or Node scripts to provide the parsed station-ids.json directly. */
export function setStationIndexOverride(entries: StationIndexTuple[] | null): void {
  injectedStationIndex = entries;
  if (entries) {
    stationIndexPromise = Promise.resolve(entries);
  } else {
    stationIndexPromise = null;
  }
}

async function loadStationIndex(): Promise<StationIndexTuple[]> {
  if (injectedStationIndex) return injectedStationIndex;
  if (!stationIndexPromise) {
    stationIndexPromise = (async () => {
      try {
        const res = await fetch(STATION_INDEX_URL);
        if (!res.ok) return [];
        const data = (await res.json()) as unknown;
        return Array.isArray(data) ? (data as StationIndexTuple[]) : [];
      } catch {
        return [];
      }
    })();
  }
  return stationIndexPromise;
}

function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const GENERIC_STATION_WORDS = new Set([
  'bahnhof',
  'bf',
  'bhf',
  'station',
  'gare',
  'stazione',
  'haltestelle',
  'halt',
  'busbahnhof',
  'zob',
  'de',
  'du',
  'di',
  'la',
  'le',
  'am',
  'im',
  'an',
  'der',
  'bei',
]);

function normalizeStationText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/\bhauptbahnhof\b/g, 'hbf')
    .replace(/\bhb\b/g, 'hbf')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenizeCore(raw: string): string[] {
  const norm = normalizeStationText(raw);
  if (!norm) return [];
  const rawTokens = norm.split(/\s+/);
  const filtered = rawTokens.filter((t) => t.length > 0 && !GENERIC_STATION_WORDS.has(t));
  return filtered.length > 0 ? filtered : rawTokens;
}

function cleanQueryForApi(raw: string): string {
  return raw
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\bHauptbahnhof\b/gi, 'Hbf')
    .replace(/\bBahnhof\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface IndexCandidate {
  entry: StationIndexTuple;
  score: number;
  distKm: number | null;
  allQueryTokensMatched: boolean;
}

function findBestIndexMatch(
  entries: StationIndexTuple[],
  label: string,
  coords?: [number, number]
): IndexCandidate | null {
  if (entries.length === 0) return null;

  const qNorm = normalizeStationText(label);
  const qTokens = tokenizeCore(label);
  const qSet = new Set(qTokens);
  const wantsHbf = qSet.has('hbf');
  const qFirst = qTokens[0] || '';

  let best: IndexCandidate | null = null;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const [name, , , lat, lon, isMain] = entry;

    let distKm: number | null = null;
    if (coords) {
      // Quick bounding box reject (> ~0.25 deg ≈ 20-28 km) unless name matches cleanly
      const dLat = Math.abs(lat - coords[1]);
      const dLon = Math.abs(lon - coords[0]);
      if (dLat < 0.25 && dLon < 0.35) {
        distKm = haversineKm(coords[0], coords[1], lon, lat);
      } else if (qFirst && !normalizeStationText(name).includes(qFirst)) {
        continue;
      }
    }

    const cNorm = normalizeStationText(name);
    const cTokens = tokenizeCore(name);
    const cSet = new Set(cTokens);

    // Count query token overlap
    let matchedQ = 0;
    for (const qt of qTokens) {
      if (cSet.has(qt) || cTokens.some((ct) => ct.startsWith(qt) && qt.length >= 4)) {
        matchedQ++;
      }
    }
    const allQueryTokensMatched = qTokens.length > 0 && matchedQ === qTokens.length;
    const tokenRatio = qTokens.length > 0 ? matchedQ / qTokens.length : 0;

    // Require either meaningful name overlap or very tight coordinate proximity
    if (matchedQ === 0 && (distKm === null || distKm > 0.45)) continue;

    let score = 0;

    if (cNorm === qNorm) {
      score += 120;
    } else if (allQueryTokensMatched) {
      score += 75;
      // Extra bonus if candidate has no extra distinguishing words (e.g. "Bludenz" vs "Bludenz-Moos")
      const extraTokens = cTokens.filter((ct) => !qSet.has(ct));
      if (extraTokens.length === 0) score += 25;
      else score -= Math.min(18, extraTokens.length * 4);
    } else {
      score += tokenRatio * 42;
      // Penalize missing distinguishing query tokens like "Terminal", "West", "Süd", "Bad"
      const missingCount = qTokens.length - matchedQ;
      score -= missingCount * 16;
    }

    if (wantsHbf && cSet.has('hbf')) score += 18;
    if (isMain === 1) score += 12;

    if (distKm !== null) {
      if (distKm <= 0.35) score += 95;
      else if (distKm <= 0.9) score += 65;
      else if (distKm <= 2.5) score += 35;
      else if (distKm <= 6.0) score += 12;
      else if (distKm > 15) score -= 45;
    }

    if (!best || score > best.score) {
      best = { entry, score, distKm, allQueryTokensMatched };
    }
  }

  // Reject weak matches when coordinates were far away or name didn't match well
  if (!best) return null;
  if (best.distKm !== null && best.distKm > 4.0 && !best.allQueryTokensMatched) return null;
  if (best.score < 55) return null;

  return best;
}

async function fetchOpendataChStation(
  label: string,
  coords?: [number, number]
): Promise<{ name: string; id: string } | null> {
  const query = cleanQueryForApi(label) || label.trim();
  if (!query) return null;

  const cacheKey = `${query.toLowerCase()}|${coords ? `${coords[0].toFixed(2)},${coords[1].toFixed(2)}` : ''}`;
  if (opendataCache.has(cacheKey)) {
    return opendataCache.get(cacheKey) || null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const url = `${OPENDATA_CH_URL}?type=station&query=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      opendataCache.set(cacheKey, null);
      return null;
    }
    const data = (await res.json()) as {
      stations?: Array<{
        id?: string | null;
        name?: string | null;
        icon?: string | null;
        coordinate?: { x?: number | null; y?: number | null };
      }>;
    };

    const candidates = (data.stations || []).filter(
      (s) => s.id && /^\d{7}$/.test(String(s.id)) && s.name
    );

    if (candidates.length === 0) {
      opendataCache.set(cacheKey, null);
      return null;
    }

    const qTokens = tokenizeCore(label);
    let bestPick: { name: string; id: string; score: number } | null = null;

    for (const s of candidates) {
      const id = String(s.id);
      const name = String(s.name);
      const cTokens = tokenizeCore(name);
      const cSet = new Set(cTokens);
      let matched = 0;
      for (const qt of qTokens) {
        if (cSet.has(qt) || cTokens.some((ct) => ct.startsWith(qt) && qt.length >= 4)) matched++;
      }

      let score = qTokens.length > 0 ? (matched / qTokens.length) * 60 : 0;
      if (matched === qTokens.length && qTokens.length > 0) score += 25;
      if (s.icon === 'train') score += 15;

      if (coords && typeof s.coordinate?.x === 'number' && typeof s.coordinate?.y === 'number') {
        // Note: transport.opendata.ch uses coordinate.x = latitude, coordinate.y = longitude
        const dist = haversineKm(coords[0], coords[1], s.coordinate.y, s.coordinate.x);
        if (dist <= 0.5) score += 80;
        else if (dist <= 1.5) score += 45;
        else if (dist <= 5) score += 15;
        else if (dist > 15) score -= 50;
      }

      if (!bestPick || score > bestPick.score) {
        bestPick = { name, id, score };
      }
    }

    const result = bestPick && bestPick.score >= 55 ? { name: bestPick.name, id: bestPick.id } : null;
    opendataCache.set(cacheKey, result);
    return result;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Resolves official 7-digit DB IBNR and SBB DiDok/UIC station IDs for any European rail stop.
 * Resolution order:
 * 1. Curated KnowledgeNode IDs (`db_ibnr` / `sbb_id`)
 * 2. Local static index `public/data/station-ids.json` (18,903 DE/CH/FR/AT/IT rail stations)
 * 3. Live `transport.opendata.ch/v1/locations` fallback (covers newer stops like Grindelwald Terminal)
 */
export async function resolveStationIds(
  label: string,
  coords?: [number, number],
  curatedNode?: KnowledgeNode
): Promise<ResolvedStationIds> {
  let dbId = curatedNode?.db_ibnr || undefined;
  let sbbId = curatedNode?.sbb_id || undefined;
  let canonicalName = curatedNode?.db_name || curatedNode?.name || label;

  if (dbId && sbbId) {
    return { name: canonicalName, dbId, sbbId, source: 'curated' };
  }

  const index = await loadStationIndex();
  const match = findBestIndexMatch(index, label, coords);

  // Determine whether the static index match is an exact/high-confidence hit
  const isHighConfidenceIndexHit = Boolean(
    match &&
      (match.allQueryTokensMatched ||
        (match.distKm !== null && match.distKm <= 0.35 && match.score >= 110))
  );

  if (match && isHighConfidenceIndexHit) {
    const [entryName, dbNum, sbbNum] = match.entry;
    const entryDbId = dbNum > 0 ? String(dbNum) : undefined;
    const entrySbbId = sbbNum > 0 ? String(sbbNum) : entryDbId;

    if (!dbId && entryDbId) dbId = entryDbId;
    if (!sbbId && entrySbbId) sbbId = entrySbbId;
    if (!curatedNode?.db_name && entryName) canonicalName = entryName;

    if (dbId && sbbId) {
      return { name: canonicalName, dbId, sbbId, source: curatedNode ? 'curated' : 'index' };
    }
  }

  // Live fallback via CORS-enabled transport.opendata.ch (especially for newer Swiss/border stops
  // like "Grindelwald Terminal" 8505226 that are not yet in trainline-eu/stations)
  const liveMatch = await fetchOpendataChStation(label, coords);
  if (liveMatch) {
    if (!sbbId) sbbId = liveMatch.id;
    // Swiss UIC IDs (85xxxxx) are identical in DB HAFAS and SBB DiDok!
    if (!dbId && liveMatch.id.startsWith('85')) {
      dbId = liveMatch.id;
    }
    if (!curatedNode?.db_name) {
      canonicalName = liveMatch.name;
    }
    if (dbId || sbbId) {
      // Fill missing dbId from nearby static index match if available and close
      if (!dbId && match && match.entry[1] > 0 && (match.distKm === null || match.distKm <= 1.5)) {
        dbId = String(match.entry[1]);
      }
      return { name: canonicalName, dbId, sbbId, source: 'opendata_ch' };
    }
  }

  // Last resort: use lower-confidence static index match if present
  if (match) {
    const [entryName, dbNum, sbbNum] = match.entry;
    const entryDbId = dbNum > 0 ? String(dbNum) : undefined;
    const entrySbbId = sbbNum > 0 ? String(sbbNum) : entryDbId;
    if (!dbId && entryDbId) dbId = entryDbId;
    if (!sbbId && entrySbbId) sbbId = entrySbbId;
    if (!curatedNode?.db_name && entryName) canonicalName = entryName;
    return { name: canonicalName, dbId, sbbId, source: 'index' };
  }

  return { name: canonicalName, dbId, sbbId, source: 'fallback' };
}

/**
 * Resolves the start & destination rail station IDs for a route's transit span
 * so DB (bahn.de) and SBB (sbb.ch) booking links can be pre-filled automatically.
 */
export async function resolveRouteBookingStations(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>
): Promise<ResolvedRouteBookingStations | null> {
  const transitLegs = route.legs.filter((l) => l.bookingProvider !== 'none');
  if (transitLegs.length === 0) return null;

  const railLegs = transitLegs.filter((l) => l.bookingProvider !== 'flix');
  const activeSpan = railLegs.length > 0 ? railLegs : transitLegs;

  const firstLeg = activeSpan[0];
  const lastLeg = activeSpan[activeSpan.length - 1];

  const firstNode = nodeMap.get(firstLeg.fromNodeId);
  const lastNode = nodeMap.get(lastLeg.toNodeId);

  const fromLabel =
    firstNode?.db_name || firstNode?.name || firstLeg.fromLabelOverride || firstLeg.fromNodeId;
  const toLabel =
    lastNode?.db_name || lastNode?.name || lastLeg.toLabelOverride || lastLeg.toNodeId;

  const fromCoords = firstNode?.coordinates || firstLeg.geometry[0];
  const toCoords =
    lastNode?.coordinates || lastLeg.geometry[lastLeg.geometry.length - 1];

  const [from, to] = await Promise.all([
    resolveStationIds(fromLabel, fromCoords, firstNode),
    resolveStationIds(toLabel, toCoords, lastNode),
  ]);

  return {
    from,
    to,
    transitDepartTime: firstLeg.departTime || undefined,
  };
}
