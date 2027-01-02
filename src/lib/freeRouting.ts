import type {
  CountryCode,
  BikeSurfaceProfile,
  ComputedRoute,
  KnowledgeGraph,
  KnowledgeNode,
  RouteEndpoint,
  RouteLeg,
  RoutePreference,
  TravelProfile,
  ViaSegmentMode,
  ViaStop,
} from '../types/graph';
import { findIntermodalRoutes, formatMinutes } from './router';
import {
  fetchResilientOsmRoute,
  mapBikeProfileToBrouter,
  type AlpineWalkTailSplit,
} from './osmBikeRouting';

/**
 * Operating area: Deutschland, Schweiz, Frankreich, Österreich und Norditalien (inkl. Liechtenstein).
 */
export const REGION_BOUNDS = {
  minLng: -5.5,
  maxLng: 17.5,
  minLat: 42.2,
  maxLat: 55.2,
};

export function isWithinPilotRegion(lng: number, lat: number): boolean {
  return (
    lng >= REGION_BOUNDS.minLng &&
    lng <= REGION_BOUNDS.maxLng &&
    lat >= REGION_BOUNDS.minLat &&
    lat <= REGION_BOUNDS.maxLat
  );
}

export const COUNTRY_LABELS: Record<CountryCode, string> = {
  DE: 'Deutschland',
  FR: 'Frankreich',
  CH: 'Schweiz',
  AT: 'Österreich',
  IT: 'Italien',
};

const AREA_KEYWORDS: Array<[CountryCode, string[]]> = [
  ['CH', ['schweiz', 'suisse', 'svizzera', 'svizra', 'switzerland', 'liechtenstein']],
  [
    'AT',
    [
      'österreich',
      'osterreich',
      'austria',
      'autriche',
      'tirol',
      'vorarlberg',
      'salzburg',
      'kärnten',
      'steiermark',
      'oberösterreich',
      'niederösterreich',
      'burgenland',
      'wien',
    ],
  ],
  [
    'IT',
    [
      'italia',
      'italien',
      'italy',
      'lombardia',
      'piemonte',
      'trentino',
      'südtirol',
      'alto adige',
      'veneto',
      "valle d'aosta",
      'liguria',
      'emilia-romagna',
      'emilia',
      'toscana',
      'friuli',
    ],
  ],
  [
    'FR',
    [
      'france',
      'frankreich',
      'grand est',
      'haut-rhin',
      'bas-rhin',
      'bourgogne',
      'auvergne',
      'rhône',
      'savoie',
      'provence',
      'franche-comté',
      'alsace',
      'ile-de-france',
      'île-de-france',
      'occitanie',
      'nouvelle-aquitaine',
      'bretagne',
      'normandie',
      'pays de la loire',
      'centre-val',
      'hauts-de-france',
      'corse',
    ],
  ],
  [
    'DE',
    [
      'deutschland',
      'germany',
      'baden-württemberg',
      'bayern',
      'bavaria',
      'rheinland-pfalz',
      'saarland',
      'hessen',
      'nordrhein-westfalen',
      'thüringen',
      'sachsen',
      'sachsen-anhalt',
      'berlin',
      'brandenburg',
      'hamburg',
      'bremen',
      'niedersachsen',
      'schleswig-holstein',
      'mecklenburg-vorpommern',
    ],
  ],
];

/** Rough polygon-free fallback (bbox heuristics) when no reverse-geocode area names are available. */
function countryFromBbox(lng: number, lat: number): CountryCode {
  // Western / southern France
  if (lng < 6.0 && lat <= 51.1) return 'FR';
  if (lng < 7.56 && lat > 47.58 && lat <= 49.15) return 'FR';
  if (lng < 7.1 && lat < 46.2) return 'FR';
  // Austria (east of Rhine / north of Alpine main ridge)
  if (lng > 9.53 && lat >= 46.37 && lat <= 49.05) {
    if (lat > 47.55 && lng < 13.0) return 'DE'; // Bavaria / Allgäu
    if (lat > 48.75 && lng < 14.0) return 'DE'; // Upper Palatinate / Lower Bavaria
    return 'AT';
  }
  // Northern Italy
  if (lat < 46.65 && lng >= 6.65 && lng <= 13.95) {
    if (lat > 45.82 && lng >= 8.4 && lng <= 9.35) return 'CH'; // Ticino south tip
    if (lat > 46.15 && lng >= 7.0 && lng <= 8.2) return 'CH'; // Valais south edge
    return 'IT';
  }
  // Switzerland core
  if (lat >= 45.82 && lat <= 47.78 && lng >= 5.95 && lng <= 10.49) {
    if (lng > 9.6 && lat > 47.27) return 'AT';
    if (lng < 6.95 && lat > 47.0 && lat < 47.5) return 'FR';
    return 'CH';
  }
  return 'DE';
}

export function inferCountryFromCoords(lng: number, lat: number, areas?: string[]): CountryCode {
  const joined = (areas || []).join(' ').toLowerCase();
  if (joined) {
    for (const [code, words] of AREA_KEYWORDS) {
      if (words.some((w) => joined.includes(w))) return code;
    }
    if (joined.includes('basel') || joined.includes('zürich') || joined.includes('aargau')) return 'CH';
  }
  return countryFromBbox(lng, lat);
}

export function nodeToEndpoint(node: KnowledgeNode): RouteEndpoint {
  const isGraphEdgeNode = node.type === 'hub' || node.type === 'region';
  return {
    kind: isGraphEdgeNode ? 'node' : 'custom',
    id: node.id,
    name: node.name,
    shortName: node.short_name,
    subtitle:
      node.type === 'event'
        ? `Event · ${node.event_date_label || node.event_date || ''} · ${node.region_label}`
        : `${node.region_label} (${node.country})`,
    country: node.country,
    coordinates: node.coordinates,
    nodeId: isGraphEdgeNode ? node.id : undefined,
  };
}

export function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Decode Google / MOTIS encoded polyline with configurable precision (Transitous uses 7).
 */
export function decodePolyline(encoded: string, precision = 7): [number, number][] {
  const factor = Math.pow(10, precision);
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coords.push([lng / factor, lat / factor]);
  }
  return coords;
}

export async function searchRegionalPlaces(
  query: string,
  graphNodes: KnowledgeNode[],
  customNodes: KnowledgeNode[]
): Promise<RouteEndpoint[]> {
  const q = query.trim().toLowerCase();
  const routableLocal = [
    ...graphNodes.filter(
      (n) => n.type === 'hub' || n.type === 'region' || n.type === 'poi' || n.type === 'event'
    ),
    ...customNodes,
  ];

  const localMatches = routableLocal
    .filter(
      (n) =>
        !q ||
        n.name.toLowerCase().includes(q) ||
        n.short_name.toLowerCase().includes(q) ||
        n.region_label.toLowerCase().includes(q) ||
        (n.type === 'event' && (n.event_category || '').toLowerCase().includes(q))
    )
    .sort((a, b) => {
      // Name hits first (e.g. "Sellaronda" → event before unrelated region matches)
      const an = a.name.toLowerCase().includes(q) || a.short_name.toLowerCase().includes(q) ? 0 : 1;
      const bn = b.name.toLowerCase().includes(q) || b.short_name.toLowerCase().includes(q) ? 0 : 1;
      return an - bn;
    })
    .slice(0, 6)
    .map(nodeToEndpoint);

  if (q.length < 2) {
    return localMatches;
  }

  const remoteResults: RouteEndpoint[] = [];
  const seenKeys = new Set(localMatches.map((m) => m.name.toLowerCase()));

  try {
    const url = new URL('https://api.transitous.org/api/v1/geocode');
    url.searchParams.set('text', query.trim());
    url.searchParams.set('place', '47.92,7.78');
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const items = await res.json();
      if (Array.isArray(items)) {
        // Transitous already sorts by relevance (lower/more negative score = better match).
        // Only lift an exact city/place match (e.g. "Berlin" PLACE) ahead of a nearby ZOB/bus stop,
        // without demoting major railway stations ("Berlin Hauptbahnhof") behind hotels/POIs.
        const sortedItems = [...items].sort((a, b) => {
          const aExactPlace =
            a?.type === 'PLACE' && String(a?.name || '').trim().toLowerCase() === q ? 0 : 1;
          const bExactPlace =
            b?.type === 'PLACE' && String(b?.name || '').trim().toLowerCase() === q ? 0 : 1;
          if (aExactPlace !== bExactPlace) return aExactPlace - bExactPlace;
          const aScore = typeof a?.score === 'number' ? a.score : 0;
          const bScore = typeof b?.score === 'number' ? b.score : 0;
          return aScore - bScore;
        });
        for (const item of sortedItems) {
          const lat = Number(item.lat);
          const lon = Number(item.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          if (!isWithinPilotRegion(lon, lat)) continue;

          const name = String(item.name || '').trim();
          if (!name) continue;
          const areaNames: string[] = Array.isArray(item.areas)
            ? item.areas
                .map((a: { name?: string }) => String(a?.name || ''))
                .filter((n: string) => Boolean(n) && n.toLowerCase() !== 'france métropolitaine')
            : [];
          const topArea = (areaNames[0] || '').toLowerCase();
          if (
            topArea &&
            [
              'polska',
              'poland',
              'česko',
              'czechia',
              'slovensko',
              'magyarország',
              'slovenija',
              'hrvatska',
              'nederland',
              'belgië',
              'belgique',
              'danmark',
              'united kingdom',
              'españa',
            ].some((other) => topArea.includes(other))
          ) {
            continue;
          }
          const country = inferCountryFromCoords(lon, lat, areaNames);
          const areaSuffix = areaNames.slice(0, 2).join(', ');
          const dedupeCoordKey = `${name.toLowerCase()}|${Math.round(lat * 100)}|${Math.round(lon * 100)}`;
          const dedupeAreaKey = `${name.toLowerCase()}|${country}|${areaSuffix.toLowerCase()}`;
          if (
            seenKeys.has(dedupeCoordKey) ||
            seenKeys.has(dedupeAreaKey) ||
            seenKeys.has(name.toLowerCase())
          ) {
            continue;
          }
          seenKeys.add(dedupeCoordKey);
          seenKeys.add(dedupeAreaKey);

          remoteResults.push({
            kind: 'custom',
            id: `custom:${lon.toFixed(4)},${lat.toFixed(4)}`,
            name,
            shortName: name.length > 24 ? `${name.slice(0, 22)}…` : name,
            subtitle: `${item.type === 'STOP' ? 'Haltestelle' : 'Ort'} · ${areaSuffix || country}`,
            country,
            coordinates: [lon, lat],
          });

          if (remoteResults.length >= 6) break;
        }
      }
    }
  } catch {
    // Graceful fallback to local matches
  }

  return [...localMatches, ...remoteResults].slice(0, 9);
}

export async function reverseGeocodeRegionalPoint(
  lng: number,
  lat: number
): Promise<RouteEndpoint> {
  let name = `Ort (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  let areaLabel = 'Kartenpunkt';
  let country = inferCountryFromCoords(lng, lat);

  try {
    const url = new URL('https://api.transitous.org/api/v1/reverse-geocode');
    url.searchParams.set('place', `${lat.toFixed(5)},${lng.toFixed(5)}`);
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const items = await res.json();
      if (Array.isArray(items) && items.length > 0) {
        const best =
          items.find((it: { type?: string }) => it.type === 'STOP') ||
          items.find((it: { type?: string }) => it.type === 'PLACE') ||
          items[0];
        if (best?.name) {
          name = String(best.name);
        }
        const areaNames: string[] = Array.isArray(best?.areas)
          ? best.areas.map((a: { name?: string }) => String(a?.name || '')).filter(Boolean)
          : [];
        if (areaNames.length > 0) {
          areaLabel = areaNames.slice(0, 2).join(', ');
          country = inferCountryFromCoords(lng, lat, areaNames);
        }
      }
    }
  } catch {
    // Keep coordinate fallback
  }

  return {
    kind: 'custom',
    id: `custom:${lng.toFixed(4)},${lat.toFixed(4)}`,
    name,
    shortName: name.length > 24 ? `${name.slice(0, 22)}…` : name,
    subtitle: `${areaLabel} (${country})`,
    country,
    coordinates: [lng, lat],
  };
}

interface OsmBikeSegment {
  coordinates: [number, number][];
  distanceKm: number;
  elevationGainM: number;
  durationMin: number;
  osmEnriched: boolean;
  walkTail?: AlpineWalkTailSplit;
}

async function fetchBikeOrWalkSegment(
  from: [number, number],
  to: [number, number],
  mode: 'bike' | 'walk',
  bikeSurfaceProfile: BikeSurfaceProfile = 'trekking'
): Promise<OsmBikeSegment> {
  const crowKm = haversineKm(from, to);
  const estKm = Number(Math.max(0.4, crowKm * 1.28).toFixed(1));
  const fallbackSpeedKmh = mode === 'bike' ? 16.5 : 4.6;
  const fallback: OsmBikeSegment = {
    coordinates: [from, to],
    distanceKm: estKm,
    elevationGainM: Math.round(estKm * 12),
    durationMin: Math.max(4, Math.round((estKm / fallbackSpeedKmh) * 60)),
    osmEnriched: false,
  };

  if (crowKm < 0.15) {
    return {
      coordinates: [from, to],
      distanceKm: 0.2,
      elevationGainM: 0,
      durationMin: 3,
      osmEnriched: false,
    };
  }

  try {
    const brouterProfile = mode === 'bike' ? mapBikeProfileToBrouter(bikeSurfaceProfile) : 'shortest';
    const resolved = await fetchResilientOsmRoute(from, to, mode, brouterProfile);
    if (!resolved) return fallback;
    return {
      coordinates: resolved.coordinates,
      distanceKm: resolved.distanceKm,
      elevationGainM: resolved.elevationGainM,
      durationMin: resolved.durationMin,
      osmEnriched: true,
      walkTail: resolved.walkTail,
    };
  } catch {
    return fallback;
  }
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 9 * 60 + 15;
  return ((h * 60 + m) % 1440 + 1440) % 1440;
}

function findClosestHubs(coords: [number, number], graph: KnowledgeGraph, count: number): KnowledgeNode[] {
  return graph.nodes
    .filter((n) => n.is_core_hub || n.type === 'region')
    .map((node) => ({
      node,
      dist: haversineKm(coords, node.coordinates) * (node.is_core_hub ? 1.0 : 1.15),
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, count)
    .map((x) => x.node);
}

function inferBookingProvider(
  agencyName: string,
  legCountry: CountryCode,
  mode: RouteLeg['mode']
): RouteLeg['bookingProvider'] {
  if (mode === 'walk' || mode === 'bike') return 'none';
  const a = agencyName.toLowerCase();
  if (a.includes('flix')) return 'flix';
  if (
    a.includes('sbb') ||
    a.includes('sob') ||
    a.includes('bls') ||
    a.includes('rhb') ||
    a.includes('tilo') ||
    a.includes('thurbo') ||
    a.includes('postauto')
  ) {
    return 'sbb';
  }
  if (
    a.includes('sncf') ||
    a.includes('ter') ||
    a.includes('tgv') ||
    a.includes('ouigo') ||
    a.includes('ratp') ||
    a.includes('fluo')
  ) {
    return 'sncf';
  }
  if (
    a.includes('oebb') ||
    a.includes('öbb') ||
    a.includes('westbahn') ||
    a.includes('vvt') ||
    a.includes('vmobil')
  ) {
    return 'oebb';
  }
  if (
    a.includes('trenitalia') ||
    a.includes('trenord') ||
    a.includes('italo') ||
    a.includes('sad') ||
    a.includes('suedtirol') ||
    a.includes('südtirol')
  ) {
    return 'trenitalia';
  }
  if (legCountry === 'CH') return 'sbb';
  if (legCountry === 'FR') return 'sncf';
  if (legCountry === 'AT') return 'oebb';
  if (legCountry === 'IT') return 'trenitalia';
  return 'db';
}

/** True if the curated node is part of the rail/bus backbone (has at least one edge). */
function isBackboneHub(graph: KnowledgeGraph, nodeId: string | undefined): boolean {
  if (!nodeId) return false;
  return graph.edges.some((e) => e.from === nodeId || e.to === nodeId);
}

function findBestHubPair(
  from: RouteEndpoint,
  to: RouteEndpoint,
  graph: KnowledgeGraph,
  departureTime: string,
  profile: TravelProfile,
  preference: RoutePreference
): { entry: KnowledgeNode; exit: KnowledgeNode } | null {
  // Events, POIs and accommodations are curated nodes WITHOUT edges: treat them like free points
  const fromIsHub = from.kind === 'node' && isBackboneHub(graph, from.nodeId);
  const toIsHub = to.kind === 'node' && isBackboneHub(graph, to.nodeId);

  const entryCandidates = fromIsHub
    ? graph.nodes.filter((n) => n.id === from.nodeId)
    : findClosestHubs(from.coordinates, graph, 3);
  const exitCandidates = toIsHub
    ? graph.nodes.filter((n) => n.id === to.nodeId)
    : findClosestHubs(to.coordinates, graph, 3);

  const directCrowKm = haversineKm(from.coordinates, to.coordinates);
  const minPerKm = profile === 'walk' ? 14 : 4.2;
  let bestPair: { entry: KnowledgeNode; exit: KnowledgeNode } | null = null;
  let bestScore = Infinity;

  for (const entry of entryCandidates) {
    for (const exit of exitCandidates) {
      if (entry.id === exit.id) continue;
      const firstKm = !fromIsHub ? haversineKm(from.coordinates, entry.coordinates) * 1.24 : 0;
      const lastKm = !toIsHub ? haversineKm(exit.coordinates, to.coordinates) * 1.24 : 0;
      if (!fromIsHub && firstKm > 65) continue;
      if (!toIsHub && lastKm > 65) continue;
      if (firstKm + lastKm > directCrowKm * 0.92) continue;

      const backbone = findIntermodalRoutes(graph, {
        fromId: entry.id,
        toId: exit.id,
        departureTime,
        profile,
        preference,
      })[0];
      if (!backbone) continue;

      const score = firstKm * minPerKm + backbone.totalDurationMin + lastKm * minPerKm;
      if (score < bestScore) {
        bestScore = score;
        bestPair = { entry, exit };
      }
    }
  }

  return bestPair;
}

export interface EarlyExitStopCandidate {
  legIndex: number;
  name: string;
  lat: number;
  lon: number;
  arrivalIso?: string;
}

export type RoutingFailureKind = 'offline' | 'timeout' | 'rate_limited' | 'network_error';

export interface RoutingFailureSignal {
  kind: RoutingFailureKind;
  status?: number;
  message: string;
  atMs: number;
}

let lastRoutingFailure: RoutingFailureSignal | null = null;

export function getLastRoutingFailure(): RoutingFailureSignal | null {
  return lastRoutingFailure;
}

export function clearLastRoutingFailure(): void {
  lastRoutingFailure = null;
}

function recordRoutingFailure(kind: RoutingFailureKind, message: string, status?: number): void {
  lastRoutingFailure = { kind, status, message, atMs: Date.now() };
}

async function fetchDirectTransitousRoute(
  from: RouteEndpoint,
  to: RouteEndpoint,
  travelDate: string,
  departureTime: string,
  profile: TravelProfile,
  accessMode: 'bike_and_walk' | 'walk_only' = 'walk_only',
  bikeSurfaceProfile: BikeSurfaceProfile = 'trekking',
  regionalOnly = false,
  outEarlyStops?: EarlyExitStopCandidate[]
): Promise<ComputedRoute | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    recordRoutingFailure('offline', 'Keine Internetverbindung (Offline-Modus).');
    return null;
  }
  try {
    const [, m] = travelDate.split('-').map(Number);
    const offset = m > 3 && m < 10 ? '+02:00' : '+01:00';
    const requestedMs = new Date(`${travelDate}T${departureTime}:00${offset}`).getTime();
    const minAllowedMs = Date.now() - 60_000;
    const effectiveMs = Number.isFinite(requestedMs)
      ? Math.max(requestedMs, minAllowedMs)
      : Date.now();
    let isoTime = new Date(effectiveMs).toISOString();
    let shiftedToTypicalDay = false;

    const url = new URL('https://api.transitous.org/api/v1/plan');
    url.searchParams.set('fromPlace', `${from.coordinates[1]},${from.coordinates[0]}`);
    url.searchParams.set('toPlace', `${to.coordinates[1]},${to.coordinates[0]}`);
    url.searchParams.set('time', isoTime);
    url.searchParams.set('numItineraries', '4');
    // Exclude long-distance rail when "regionalOnly" is checked (bikes usually need no reservation on Regio).
    // For bike trips, also exclude BUS and COACH because Transitous GTFS feeds do not guarantee bike/cargo carriage on buses.
    const transitModes =
      profile === 'bike'
        ? regionalOnly
          ? 'REGIONAL_RAIL,REGIONAL_FAST_RAIL,SUBWAY,METRO,TRAM'
          : 'RAIL,REGIONAL_RAIL,REGIONAL_FAST_RAIL,LONG_DISTANCE,HIGHSPEED_RAIL,SUBWAY,METRO,TRAM'
        : regionalOnly
          ? 'REGIONAL_RAIL,REGIONAL_FAST_RAIL,SUBWAY,METRO,TRAM,BUS'
          : 'RAIL,REGIONAL_RAIL,REGIONAL_FAST_RAIL,LONG_DISTANCE,HIGHSPEED_RAIL,SUBWAY,METRO,TRAM,BUS,COACH';
    url.searchParams.set('transitModes', transitModes);
    if (accessMode === 'bike_and_walk') {
      url.searchParams.set('preTransitModes', 'WALK,BIKE');
      url.searchParams.set('postTransitModes', 'WALK,BIKE');
      url.searchParams.set('maxPreTransitTime', '2400');
      url.searchParams.set('maxPostTransitTime', '5400');
    } else {
      url.searchParams.set('preTransitModes', 'WALK');
      url.searchParams.set('postTransitModes', 'WALK');
      url.searchParams.set('maxPreTransitTime', '1800');
      url.searchParams.set('maxPostTransitTime', '5400');
    }

    let res = await fetch(url.toString(), { signal: AbortSignal.timeout(11000) });
    if (!res.ok) {
      if (res.status === 429) {
        recordRoutingFailure('rate_limited', 'Fahrplan-API kurzzeitig überlastet (HTTP 429).', 429);
        return null;
      }
      // e.g. "query time 2027-06-12 06:15 is outside of loaded timetable window [A, B["
      const errText = await res.text().catch(() => '');
      const win = errText.match(
        /window \[(\d{4}-\d{2}-\d{2}) [\d:]+, (\d{4}-\d{2}-\d{2}) [\d:]+\[/
      );
      if (!win) {
        recordRoutingFailure('network_error', `Fahrplan-API antwortete mit HTTP ${res.status}.`, res.status);
        return null;
      }
      const winEndMs = new Date(`${win[2]}T00:00:00Z`).getTime();
      const winStartMs = Math.max(new Date(`${win[1]}T00:00:00Z`).getTime(), minAllowedMs);
      const WEEK_MS = 7 * 86_400_000;
      if (effectiveMs < winEndMs) return null;
      // Same weekday + time of day, in the last full week before the end of the loaded window
      const weeksBack = Math.ceil((effectiveMs - winEndMs + 2 * 86_400_000) / WEEK_MS);
      const shiftedMs = effectiveMs - weeksBack * WEEK_MS;
      if (shiftedMs < winStartMs) return null;
      isoTime = new Date(shiftedMs).toISOString();
      url.searchParams.set('time', isoTime);
      shiftedToTypicalDay = true;
      res = await fetch(url.toString(), { signal: AbortSignal.timeout(11000) });
      if (!res.ok) {
        recordRoutingFailure(
          res.status === 429 ? 'rate_limited' : 'network_error',
          res.status === 429
            ? 'Fahrplan-API kurzzeitig überlastet (HTTP 429).'
            : `Fahrplan-API antwortete mit HTTP ${res.status}.`,
          res.status
        );
        return null;
      }
    }
    const data = await res.json();
    const itin = Array.isArray(data?.itineraries)
      ? data.itineraries.find((it: { startTime?: string }) => {
          const ts = it?.startTime ? new Date(it.startTime).getTime() : NaN;
          return !Number.isFinite(ts) || ts >= minAllowedMs;
        }) || null
      : null;
    if (!itin || !Array.isArray(itin.legs) || itin.legs.length === 0) return null;

    const berlinFmt = new Intl.DateTimeFormat('de-DE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Europe/Berlin',
    });

    const legs: RouteLeg[] = [];
    const countriesSet = new Set<CountryCode>([from.country, to.country]);
    let railKm = 0;
    let bikeKm = 0;
    let busKm = 0;
    let walkKm = 0;
    let totalElevationGainM = 0;
    let hasBus = false;
    let hasFlix = false;
    let hasBikeLeg = false;
    let hasAlpineWalkTail = false;
    let bikeExitStationName = '';

    for (let i = 0; i < itin.legs.length; i++) {
      const raw = itin.legs[i];
      const rawMode = String(raw.mode || 'WALK').toUpperCase();
      // Skip tiny internal station transfer walks on the timeline
      const durMin = Math.max(1, Math.round((Number(raw.duration) || 60) / 60));
      if (rawMode === 'WALK' && durMin <= 5 && i > 0 && i < itin.legs.length - 1) {
        continue;
      }

      const mode: RouteLeg['mode'] =
        rawMode === 'BIKE' || rawMode === 'BICYCLE'
          ? 'bike'
          : rawMode === 'BUS' || rawMode === 'COACH'
            ? 'bus'
            : rawMode === 'METRO' || rawMode === 'SUBWAY' || rawMode === 'TRAM'
              ? 'sbahn'
              : rawMode === 'WALK'
                ? 'walk'
                : 'rail';

      const fromCoord: [number, number] = [Number(raw.from?.lon), Number(raw.from?.lat)];
      const toCoord: [number, number] = [Number(raw.to?.lon), Number(raw.to?.lat)];
      const fromCountry =
        Number.isFinite(fromCoord[0]) && Number.isFinite(fromCoord[1])
          ? inferCountryFromCoords(fromCoord[0], fromCoord[1])
          : from.country;
      const toCountry =
        Number.isFinite(toCoord[0]) && Number.isFinite(toCoord[1])
          ? inferCountryFromCoords(toCoord[0], toCoord[1])
          : to.country;
      if (mode !== 'walk') {
        countriesSet.add(fromCountry);
        countriesSet.add(toCountry);
      }

      const geom: [number, number][] = raw.legGeometry?.points
        ? decodePolyline(raw.legGeometry.points, Number(raw.legGeometry.precision) || 7)
        : [fromCoord, toCoord];

      let distKm = 0;
      for (let g = 1; g < geom.length; g++) {
        distKm += haversineKm(geom[g - 1], geom[g]);
      }
      distKm = Number(Math.max(0.2, distKm).toFixed(1));

      const fromName =
        raw.from?.name === 'START' ? from.name : String(raw.from?.name || from.shortName);
      const toName = raw.to?.name === 'END' ? to.name : String(raw.to?.name || to.shortName);

      const prevLeg = legs.length > 0 ? legs[legs.length - 1] : null;
      const prevWasTransit = Boolean(
        prevLeg && (prevLeg.mode === 'rail' || prevLeg.mode === 'sbahn' || prevLeg.mode === 'bus')
      );

      // Enrich Transitous BIKE leg with BRouter elevation & automatic alpine Bike -> Walk split!
      if (mode === 'bike') {
        hasBikeLeg = true;
        const isLastLeg = i === itin.legs.length - 1;
        if (prevWasTransit && !bikeExitStationName) {
          bikeExitStationName = fromName;
        }
        const enriched =
          Number.isFinite(fromCoord[0]) && Number.isFinite(toCoord[0])
            ? await fetchBikeOrWalkSegment(fromCoord, toCoord, 'bike', bikeSurfaceProfile)
            : null;
        const depTime = berlinFmt.format(new Date(raw.startTime));
        const depMin = parseMinutes(depTime);
        const transferBefore = prevWasTransit
          ? {
              hubId: prevLeg!.toNodeId,
              hubName: fromName,
              bufferMin: 7,
              elevatorStatus: 'operational' as const,
              elevatorNotes: `Ausstieg in ${fromName} & Weiterfahrt per Rad – lokale Aufzug- und Bahnsteighinweise prüfen.`,
              bikeRating: 4.2,
            }
          : undefined;

        if (isLastLeg && enriched?.walkTail) {
          hasAlpineWalkTail = true;
          const wt = enriched.walkTail;
          const bikeStartMin = depMin + (transferBefore ? 7 : 0);
          const bikeEndMin = bikeStartMin + wt.bikeDurationMin;
          const walkStartMin = bikeEndMin + 3;
          const walkEndMin = walkStartMin + wt.walkDurationMin;

          bikeKm += wt.bikeDistanceKm;
          walkKm += wt.walkDistanceKm;
          totalElevationGainM += wt.bikeElevationGainM + wt.walkElevationGainM;

          legs.push({
            edgeId: `live-${i}-bike-main`,
            fromNodeId: i === 0 ? from.id : `live-stop-${i}`,
            toNodeId: `live-bikedepot-${i}`,
            fromLabelOverride: fromName,
            toLabelOverride: `Radabstellpunkt vor ${to.shortName}`,
            mode: 'bike',
            lineName: `Rad-Etappe ab ${fromName}`,
            operator: 'OpenStreetMap (BRouter)',
            durationMin: wt.bikeDurationMin,
            distanceKm: wt.bikeDistanceKm,
            elevationGainM: wt.bikeElevationGainM,
            departTime: formatMinutes(bikeStartMin),
            arriveTime: formatMinutes(bikeEndMin),
            bikeCarriage: {
              allowed: true,
              rating: 'excellent',
              cost: '0 € · fahrbarer Abschnitt',
              notes: `Fahrt per Rad ab ${fromName} bis zum Ende des gut fahrbaren Weges; danach steiler Schlussabschnitt zu Fuß.`,
            },
            accessibility: 'Rad- und Bergwege bis zum Abstellpunkt.',
            bookingProvider: 'none',
            geometry: wt.bikeCoordinates,
            osmEnriched: true,
            transferBefore,
          });

          legs.push({
            edgeId: `live-${i}-alpine-walk`,
            fromNodeId: `live-bikedepot-${i}`,
            toNodeId: to.id,
            fromLabelOverride: `Radabstellpunkt vor ${to.shortName}`,
            toLabelOverride: toName,
            mode: 'walk',
            lineName: `Zu Fuß zum Ziel (${wt.walkDistanceKm} km)`,
            operator: 'Alpiner Schlussabschnitt (OSM)',
            durationMin: wt.walkDurationMin,
            distanceKm: wt.walkDistanceKm,
            elevationGainM: wt.walkElevationGainM,
            departTime: formatMinutes(walkStartMin),
            arriveTime: formatMinutes(walkEndMin),
            bikeCarriage: {
              allowed: true,
              rating: 'good',
              cost: 'Rad abstellen · weiter zu Fuß',
              notes: `Steiler oder unbefestigter Schlussabschnitt (↗ ${wt.walkElevationGainM} hm) – Rad sicher abstellen und zu Fuß weiter.`,
            },
            accessibility: 'Berg-/Fußweg (nicht barrierefrei).',
            bookingProvider: 'none',
            geometry: wt.walkCoordinates,
            osmEnriched: true,
            transferBefore: {
              hubId: `live-bikedepot-${i}`,
              hubName: `Radabstellpunkt vor ${to.shortName}`,
              bufferMin: 3,
              elevatorStatus: 'step_free',
              elevatorNotes: 'Fahrrad hier sicher anschließen und die letzten steilen Meter zu Fuß gehen.',
              bikeRating: 4.0,
            },
          });
          continue;
        }

        const bikeDist = enriched?.osmEnriched ? enriched.distanceKm : distKm;
        const bikeGain = enriched?.osmEnriched ? enriched.elevationGainM : 0;
        const bikeDur = enriched?.osmEnriched ? enriched.durationMin : durMin;
        const bikeGeom = enriched?.osmEnriched ? enriched.coordinates : geom;
        const bikeStartMin = depMin + (transferBefore ? 7 : 0);
        const bikeEndMin = bikeStartMin + bikeDur;

        bikeKm += bikeDist;
        totalElevationGainM += bikeGain;

        legs.push({
          edgeId: `live-${i}-BIKE`,
          fromNodeId: i === 0 ? from.id : `live-stop-${i}`,
          toNodeId: isLastLeg ? to.id : `live-stop-${i + 1}`,
          fromLabelOverride: fromName,
          toLabelOverride: toName,
          mode: 'bike',
          lineName: isLastLeg ? `Letzte Meile per Rad ab ${fromName}` : `Anfahrt per Rad bis ${toName}`,
          operator: enriched?.osmEnriched ? 'OpenStreetMap (BRouter)' : 'Live Intermodal (Transitous)',
          durationMin: bikeDur,
          distanceKm: bikeDist,
          elevationGainM: bikeGain,
          departTime: formatMinutes(bikeStartMin),
          arriveTime: formatMinutes(bikeEndMin),
          bikeCarriage: {
            allowed: true,
            rating: 'excellent',
            cost: '0 € · selbst gefahren',
            notes: `Direkte Rad-Etappe ${fromName} → ${toName}.`,
          },
          accessibility: 'Öffentliche Rad- und Wirtschaftswege.',
          bookingProvider: 'none',
          geometry: bikeGeom,
          osmEnriched: Boolean(enriched?.osmEnriched),
          transferBefore,
        });
        continue;
      }

      if (mode === 'rail' || mode === 'sbahn') railKm += distKm;
      if (mode === 'bus') {
        busKm += distKm;
        hasBus = true;
      }
      if (mode === 'walk') walkKm += distKm;

      const agencyStr = String(raw.agencyName || '');
      const agencyLower = agencyStr.toLowerCase();
      const shortNameUpper = String(raw.routeShortName || '').toUpperCase();
      const isFlixLeg = rawMode === 'COACH' || agencyLower.includes('flix');
      if (isFlixLeg) hasFlix = true;

      const isNoBikeHsr =
        shortNameUpper.includes('OUIGO') ||
        shortNameUpper.includes('FRECCIAROSSA') ||
        shortNameUpper.includes('FRECCIARGENTO') ||
        shortNameUpper.includes('ITALO');
      const isLongDistanceRail =
        /\b(TGV|ICE|ECE|EC|IC|RJX|RJ|RAILJET)\b/.test(shortNameUpper) ||
        shortNameUpper.startsWith('TGV') ||
        shortNameUpper.startsWith('ICE') ||
        shortNameUpper.startsWith('ECE') ||
        shortNameUpper.startsWith('RJX') ||
        shortNameUpper.startsWith('EC') ||
        shortNameUpper.startsWith('IC') ||
        rawMode === 'HIGHSPEED_RAIL' ||
        rawMode === 'LONG_DISTANCE';

      const bikeCarriage: RouteLeg['bikeCarriage'] = isFlixLeg
        ? {
            allowed: true,
            rating: 'caution',
            cost: 'FlixBus: Radplatz vorab buchen (ca. 9–15 €)',
            notes:
              'Standard-Rad am Heckträger (begrenzte Plätze) oder Faltrad im Gepäckraum; E-Bikes oft nur ohne Akku/Gewichtslimit, keine Cargo-Räder.',
          }
        : mode === 'bus'
          ? {
              allowed: false,
              rating: 'restricted',
              cost: 'Bus: Fahrradmitnahme vorab prüfen',
              notes: 'In Regionalbussen ist die Fahrradmitnahme oft eingeschränkt oder nicht garantiert.',
            }
          : mode === 'walk'
            ? {
                allowed: true,
                rating: 'excellent',
                cost: 'Frei begehbar',
                notes: 'Zugangs- oder Schlussweg zu Fuß.',
              }
            : isNoBikeHsr
              ? {
                  allowed: false,
                  rating: 'restricted',
                  cost: 'Nur zerlegt in Tasche / Faltrad',
                  notes:
                    'Hochgeschwindigkeitszug ohne reguläre Radstellplätze – nur Faltrad oder verpacktes Rad (max. 130×90 cm).',
                }
              : isLongDistanceRail
                ? {
                    allowed: true,
                    rating: 'caution',
                    cost: 'Fernverkehr: Fahrradstellplatz reservierungspflichtig',
                    notes:
                      'Stellplatz vorab bei DB / SBB / SNCF / ÖBB reservieren; Haken-/Längenlimits für E-Bikes & Kompakt-Cargo prüfen.',
                  }
                : {
                    allowed: true,
                    rating: 'good',
                    cost: 'Regionalverkehr (DE/CH/FR/AT/IT-Tarif)',
                    notes: 'Live-ÖV-Verbindung aus europäischen Open-Data-Fahrplänen (Transitous).',
                  };

      const prevWasBike = prevLeg?.mode === 'bike';
      legs.push({
        edgeId: `live-${i}-${rawMode}`,
        fromNodeId: i === 0 ? from.id : `live-stop-${i}`,
        toNodeId: i === itin.legs.length - 1 ? to.id : `live-stop-${i + 1}`,
        fromLabelOverride: fromName,
        toLabelOverride: toName,
        mode,
        lineName:
          raw.routeShortName
            ? `${raw.routeShortName}${raw.from?.track ? ` (Gleis ${raw.from.track})` : ''}`
            : mode === 'walk'
              ? 'Fußweg / Zugang'
              : isFlixLeg
                ? 'Fernbus (Flix / Coach)'
                : 'Regionalverkehr',
        operator: agencyStr || 'Live ÖV (Europa)',
        durationMin: durMin,
        distanceKm: distKm,
        elevationGainM: 0,
        departTime: berlinFmt.format(new Date(raw.startTime)),
        arriveTime: berlinFmt.format(new Date(raw.endTime)),
        bikeCarriage,
        accessibility: 'Live-Fahrplandaten – lokale Aufzugs- und Umstiegshinweise prüfen.',
        bookingProvider: inferBookingProvider(agencyStr, fromCountry, mode),
        geometry: geom,
        liveTransit: true,
        transferBefore: prevWasBike
          ? {
              hubId: `live-stop-${i}`,
              hubName: fromName,
              bufferMin: 8,
              elevatorStatus: 'operational',
              elevatorNotes: `Umstieg vom Rad auf ${raw.routeShortName || 'Bahn/ÖV'} in ${fromName}.`,
              bikeRating: 4.1,
            }
          : undefined,
      });

      if (outEarlyStops && (mode === 'rail' || mode === 'sbahn')) {
        const currentLegIndex = legs.length - 1;
        if (Array.isArray(raw.intermediateStops)) {
          for (const st of raw.intermediateStops) {
            const sLat = Number(st?.lat);
            const sLon = Number(st?.lon);
            const sName = String(st?.name || '').trim();
            if (!sName || !Number.isFinite(sLat) || !Number.isFinite(sLon)) continue;
            outEarlyStops.push({
              legIndex: currentLegIndex,
              name: sName,
              lat: sLat,
              lon: sLon,
              arrivalIso: typeof st?.arrival === 'string' ? st.arrival : undefined,
            });
          }
        }
        // Also include the leg's transfer hub endpoint (raw.to), e.g. Freiburg Hauptbahnhof
        const endLat = Number(raw.to?.lat);
        const endLon = Number(raw.to?.lon);
        const endName = String(raw.to?.name || '').trim();
        if (endName && endName !== 'END' && Number.isFinite(endLat) && Number.isFinite(endLon)) {
          outEarlyStops.push({
            legIndex: currentLegIndex,
            name: endName,
            lat: endLat,
            lon: endLon,
            arrivalIso: typeof raw.endTime === 'string' ? raw.endTime : undefined,
          });
        }
      }
    }

    if (legs.length === 0) return null;

    const totalDistanceKm = Number((railKm + bikeKm + busKm + walkKm).toFixed(1));
    const startMin = parseMinutes(legs[0].departTime);
    const endMin = parseMinutes(legs[legs.length - 1].arriveTime);
    const computedSpanMin = (endMin - startMin + 1440) % 1440;
    const totalDurationMin = Math.max(
      5,
      computedSpanMin > 0 ? computedSpanMin : Math.round((Number(itin.duration) || 0) / 60)
    );
    const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
    const co2TripKg = Number(((railKm * 28 + busKm * 75) / 1000).toFixed(2));
    const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));
    const countries = Array.from(countriesSet) as Array<CountryCode>;

    const warnings: string[] = [];
    if (profile === 'bike' && hasBus && !hasFlix) {
      warnings.push(
        'Diese Live-ÖV-Verbindung nutzt mindestens einen Bus – für Fahrräder besser die Bahn+Rad-Option prüfen.'
      );
    }
    if (hasFlix) {
      warnings.push(
        'Enthält Fernbus (z. B. FlixBus): Radplatzkapazität am Heckträger und E-Bike-/Akku-Regeln direkt auf flixbus.de prüfen (kein Buchungs-API).'
      );
    }
    if (shiftedToTypicalDay) {
      warnings.push(
        'Der Fahrplan für dieses Datum ist noch nicht veröffentlicht – Zeiten und Anschlüsse basieren auf einem typischen gleichen Wochentag. Kurz vor der Reise erneut prüfen.'
      );
    }

    const shortExit = bikeExitStationName ? bikeExitStationName.split(',')[0].split(' ')[0] : '';
    const routeLabel =
      hasBikeLeg && hasAlpineWalkTail && railKm > 0
        ? `Empfohlen · Bahn + Rad + Fuß ab ${shortExit || 'Zielbahnhof'}`
        : hasBikeLeg && railKm > 0
          ? `Empfohlen · Live-Bahn + Rad ab ${shortExit || 'Zielbahnhof'}`
          : 'Live-ÖV · Tür zu Tür (DE · CH · FR · AT · IT)';
    const routeSubtitle =
      hasBikeLeg && hasAlpineWalkTail
        ? `Echte Bahnverbindung bis ${bikeExitStationName}, weiter per Rad bis zum Abstellpunkt, dann zu Fuß zum Ziel`
        : hasBikeLeg && railKm > 0
          ? `Echte Bahnverbindung bis ${bikeExitStationName || 'Bahnhof'}, dann ${bikeKm.toFixed(1)} km per Rad`
          : 'Direkt berechnete Echtzeit-Verbindung aus offenen europäischen Fahrplandaten';

    return {
      id: `live-free-${accessMode}-${from.id}-${to.id}`,
      label: routeLabel,
      subtitle: routeSubtitle,
      legs,
      totalDurationMin,
      totalDistanceKm,
      totalElevationGainM,
      transferCount: Math.max(0, legs.filter((l) => l.mode !== 'walk').length - 1),
      bikeDistanceKm: Number(bikeKm.toFixed(1)),
      railDistanceKm: Number(railKm.toFixed(1)),
      busDistanceKm: Number(busKm.toFixed(1)),
      walkDistanceKm: Number(walkKm.toFixed(1)),
      departTime: legs[0].departTime,
      arriveTime: legs[legs.length - 1].arriveTime,
      co2TripKg,
      co2CarKg,
      co2SavedKg,
      crossBorder: countries.length > 1,
      countries,
      bikeFriendlyScore:
        hasBus && profile === 'bike'
          ? 'eingeschränkt'
          : hasBikeLeg && railKm > 0
            ? 'hoch'
            : 'mittel',
      warnings,
      isFreeRoute: true,
    };
  } catch (err) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      recordRoutingFailure('offline', 'Keine Internetverbindung (Offline-Modus).');
    } else if (
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError' || /timeout/i.test(err.message))
    ) {
      recordRoutingFailure('timeout', 'Zeitüberschreitung beim Abruf der Fahrplandaten.');
    } else {
      recordRoutingFailure('network_error', 'Fahrplandaten aktuell nicht erreichbar.');
    }
    return null;
  }
}

async function buildLiveRailPlusBikeLastMile(
  liveTransitRoute: ComputedRoute | null,
  to: RouteEndpoint,
  profile: TravelProfile,
  bikeSurfaceProfile: BikeSurfaceProfile = 'trekking'
): Promise<ComputedRoute | null> {
  if (!liveTransitRoute || profile === 'walk') return null;

  let lastRailIdx = -1;
  for (let i = liveTransitRoute.legs.length - 1; i >= 0; i--) {
    const m = liveTransitRoute.legs[i].mode;
    if (m === 'rail' || m === 'sbahn') {
      lastRailIdx = i;
      break;
    }
  }
  if (lastRailIdx < 0) return null;

  const trailingLegs = liveTransitRoute.legs.slice(lastRailIdx + 1);
  if (trailingLegs.length === 0) return null;
  const hasTrailingBus = trailingLegs.some((l) => l.mode === 'bus');
  const trailingDist = trailingLegs.reduce((s, l) => s + l.distanceKm, 0);
  if (!hasTrailingBus && trailingDist < 0.8) return null;

  const lastRailLeg = liveTransitRoute.legs[lastRailIdx];
  const exitCoords = lastRailLeg.geometry[lastRailLeg.geometry.length - 1];
  if (!exitCoords) return null;

  const crowKm = haversineKm(exitCoords, to.coordinates);
  if (crowKm < 0.4 || crowKm > 45) return null;

  const bikeSeg = await fetchBikeOrWalkSegment(exitCoords, to.coordinates, 'bike', bikeSurfaceProfile);
  const keptLegs = liveTransitRoute.legs.slice(0, lastRailIdx + 1);
  const exitStationName = lastRailLeg.toLabelOverride || 'Zielbahnhof';

  const railArrMin = parseMinutes(lastRailLeg.arriveTime);
  const transferMin = 7;
  const bikeDepMin = railArrMin + transferMin;
  const bikeArrMin = bikeDepMin + bikeSeg.durationMin;

  const bikeLeg: RouteLeg = {
    edgeId: `live-lastmile-bike-${to.id}`,
    fromNodeId: lastRailLeg.toNodeId,
    toNodeId: to.id,
    fromLabelOverride: exitStationName,
    toLabelOverride: to.name,
    mode: 'bike',
    lineName: `Letzte Meile per Rad ab ${exitStationName}`,
    operator: bikeSeg.osmEnriched ? 'OpenStreetMap Radroute' : 'Direkte Schätzung',
    durationMin: bikeSeg.durationMin,
    distanceKm: bikeSeg.distanceKm,
    elevationGainM: bikeSeg.elevationGainM,
    departTime: formatMinutes(bikeDepMin),
    arriveTime: formatMinutes(bikeArrMin),
    bikeCarriage: {
      allowed: true,
      rating: 'excellent',
      cost: '0 € · statt Regionalbus',
      notes: `Ersetzt den Bus-Abschnitt ab ${exitStationName} durch eine direkte Rad-Etappe bis ${to.name}.`,
    },
    accessibility: 'Öffentliche Rad- und Wirtschaftswege.',
    bookingProvider: 'none',
    geometry: bikeSeg.coordinates,
    osmEnriched: bikeSeg.osmEnriched,
    transferBefore: {
      hubId: lastRailLeg.toNodeId,
      hubName: exitStationName,
      bufferMin: transferMin,
      elevatorStatus: 'step_free',
      elevatorNotes: `Ausstieg in ${exitStationName} & Start der letzten Rad-Meile.`,
      bikeRating: 4.5,
    },
  };

  const legs = [...keptLegs, bikeLeg];
  const railDistanceKm = Number(
    legs
      .filter((l) => l.mode === 'rail' || l.mode === 'sbahn')
      .reduce((s, l) => s + l.distanceKm, 0)
      .toFixed(1)
  );
  const busDistanceKm = Number(
    legs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const walkDistanceKm = Number(
    legs.filter((l) => l.mode === 'walk').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const bikeDistanceKm = bikeSeg.distanceKm;
  const totalDistanceKm = Number(
    (railDistanceKm + busDistanceKm + walkDistanceKm + bikeDistanceKm).toFixed(1)
  );
  const startMin = parseMinutes(legs[0].departTime);
  const totalDurationMin = Math.max(10, (bikeArrMin - startMin + 1440) % 1440);
  const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
  const co2TripKg = Number(((railDistanceKm * 28 + busDistanceKm * 75) / 1000).toFixed(2));
  const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));

  return {
    id: `live-rail-bike-${to.id}`,
    label: `Empfohlen · Live-Bahn + Rad ab ${exitStationName.split(' ')[0]}`,
    subtitle: `Echte Bahnverbindung bis ${exitStationName}, dann ${bikeSeg.distanceKm} km per Rad statt Bus`,
    legs,
    totalDurationMin,
    totalDistanceKm,
    totalElevationGainM: bikeSeg.elevationGainM,
    transferCount: Math.max(1, legs.filter((l) => l.mode !== 'walk').length - 1),
    bikeDistanceKm,
    railDistanceKm,
    busDistanceKm,
    walkDistanceKm,
    departTime: legs[0].departTime,
    arriveTime: bikeLeg.arriveTime,
    co2TripKg,
    co2CarKg,
    co2SavedKg,
    crossBorder: liveTransitRoute.crossBorder,
    countries: liveTransitRoute.countries,
    bikeFriendlyScore: busDistanceKm > 0 ? 'mittel' : 'hoch',
    warnings: [],
    isFreeRoute: true,
  };
}

/**
 * Builds a genuine "Mehr Rad" intermodal alternative by exiting the live rail leg early
 * at the intermediate station closest to the destination (12–65 km crow-flies) and
 * riding the rest via BRouter (e.g. Freiburg → Achern by RE7, then bike to Tonbach
 * instead of looping all the way north via Rastatt and Baiersbronn).
 */
export async function buildEarlyExitScenicBikeRoute(
  liveBase: ComputedRoute | null,
  earlyStops: EarlyExitStopCandidate[],
  to: RouteEndpoint,
  bikeSurfaceProfile: BikeSurfaceProfile
): Promise<ComputedRoute | null> {
  if (!liveBase || earlyStops.length === 0) return null;

  // Score stops: prefer exiting on an earlier train leg to avoid rail loops/extra transfers,
  // and strongly prefer major hubs (e.g. Freiburg Hbf, Basel SBB) over nearby suburban stops (e.g. Denzlingen).
  const ranked = earlyStops
    .map((st) => {
      const distKm = haversineKm([st.lon, st.lat], to.coordinates);
      const isMainHub = /\b(hbf|hauptbahnhof|hb|sbb|centrale|part-dieu)\b/i.test(st.name);
      const isStation = /\b(bahnhof|bf\.?)\b/i.test(st.name);
      const priorTransitLegs = liveBase.legs
        .slice(0, st.legIndex)
        .filter((l) => l.mode === 'rail' || l.mode === 'sbahn' || l.mode === 'bus').length;
      const hubBonus = isMainHub ? 10 : isStation ? 2 : 0;
      return {
        st,
        distKm,
        score: distKm + priorTransitLegs * 18 - hubBonus,
      };
    })
    .filter((x) => {
      if (x.distKm < 12 || x.distKm > 65) return false;
      const targetLeg = liveBase.legs[x.st.legIndex];
      if (!targetLeg || (targetLeg.mode !== 'rail' && targetLeg.mode !== 'sbahn')) return false;
      const hasLaterTransit = liveBase.legs
        .slice(x.st.legIndex + 1)
        .some((l) => l.mode === 'rail' || l.mode === 'sbahn' || l.mode === 'bus');
      const legEndPt = targetLeg.geometry[targetLeg.geometry.length - 1];
      const distFromLegEnd = legEndPt ? haversineKm(legEndPt, [x.st.lon, x.st.lat]) : 0;
      return hasLaterTransit || distFromLegEnd >= 8;
    })
    .sort((a, b) => a.score - b.score);

  const pick = ranked[0];
  if (!pick) return null;

  const { st } = pick;
  const targetLeg = liveBase.legs[st.legIndex];
  if (!targetLeg || (targetLeg.mode !== 'rail' && targetLeg.mode !== 'sbahn')) return null;

  // Slice the rail leg's geometry up to the chosen station
  let bestGeomIdx = targetLeg.geometry.length - 1;
  let bestGeomDist = Infinity;
  for (let i = 1; i < targetLeg.geometry.length; i++) {
    const d = haversineKm(targetLeg.geometry[i], [st.lon, st.lat]);
    if (d < bestGeomDist) {
      bestGeomDist = d;
      bestGeomIdx = i;
    }
  }
  const slicedGeom = targetLeg.geometry.slice(0, Math.max(2, bestGeomIdx + 1));
  slicedGeom[slicedGeom.length - 1] = [st.lon, st.lat];

  let railLegKm = 0;
  for (let i = 1; i < slicedGeom.length; i++) {
    railLegKm += haversineKm(slicedGeom[i - 1], slicedGeom[i]);
  }
  railLegKm = Number(Math.max(1, railLegKm).toFixed(1));

  const berlinFmt = new Intl.DateTimeFormat('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Europe/Berlin',
  });
  const arrivalHHMM =
    st.arrivalIso && Number.isFinite(new Date(st.arrivalIso).getTime())
      ? berlinFmt.format(new Date(st.arrivalIso))
      : targetLeg.arriveTime;
  const railDurMin = Math.max(
    5,
    (parseMinutes(arrivalHHMM) - parseMinutes(targetLeg.departTime) + 1440) % 1440
  );

  // Compute the real OSM bike leg via BRouter
  const bikeSeg = await fetchBikeOrWalkSegment(
    [st.lon, st.lat],
    to.coordinates,
    'bike',
    bikeSurfaceProfile
  );
  if (!bikeSeg || bikeSeg.distanceKm > 85) return null;

  const transferMin = 6;
  const bikeStartMin = parseMinutes(arrivalHHMM) + transferMin;
  const bikeDepart = formatMinutes(bikeStartMin);
  const bikeArrive = formatMinutes(bikeStartMin + bikeSeg.durationMin);

  const shortStop = st.name
    .replace(/\b(Hauptbahnhof|Bahnhof|Bf\.?)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const keptLegs: RouteLeg[] = liveBase.legs.slice(0, st.legIndex).map((l) => ({ ...l }));
  keptLegs.push({
    ...targetLeg,
    toNodeId: `early-exit-${shortStop.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    toLabelOverride: st.name,
    geometry: slicedGeom,
    distanceKm: railLegKm,
    durationMin: railDurMin,
    arriveTime: arrivalHHMM,
  });
  keptLegs.push({
    edgeId: `early-exit-bike-${shortStop.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    fromNodeId: `early-exit-${shortStop.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    toNodeId: to.id,
    fromLabelOverride: st.name,
    toLabelOverride: to.name,
    mode: 'bike',
    lineName: `Rad-Etappe ab ${shortStop} (${bikeSeg.distanceKm} km)`,
    operator: bikeSeg.osmEnriched ? 'OpenStreetMap (BRouter)' : 'Direkte Schätzung',
    durationMin: bikeSeg.durationMin,
    distanceKm: bikeSeg.distanceKm,
    elevationGainM: bikeSeg.elevationGainM,
    departTime: bikeDepart,
    arriveTime: bikeArrive,
    bikeCarriage: {
      allowed: true,
      rating: 'excellent',
      cost: 'Frei befahrbar',
      notes: `Früher Ausstieg in ${st.name} vermeidet Bahnumweg – Weiterfahrt direkt per Rad bis ${to.name}.`,
    },
    accessibility: 'Offenes Rad- und Straßennetz.',
    bookingProvider: 'none',
    geometry: bikeSeg.coordinates,
    osmEnriched: bikeSeg.osmEnriched,
    transferBefore: {
      hubId: `early-exit-${shortStop.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      hubName: st.name,
      bufferMin: transferMin,
      elevatorStatus: 'operational',
      elevatorNotes: 'Umstieg vom Zug aufs Fahrrad.',
      bikeRating: 4.2,
    },
  });

  const totalDistanceKm = Number(keptLegs.reduce((s, l) => s + l.distanceKm, 0).toFixed(1));
  const bikeDistanceKm = Number(
    keptLegs.filter((l) => l.mode === 'bike').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const railDistanceKm = Number(
    keptLegs
      .filter((l) => l.mode === 'rail' || l.mode === 'sbahn')
      .reduce((s, l) => s + l.distanceKm, 0)
      .toFixed(1)
  );
  const busDistanceKm = Number(
    keptLegs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const walkDistanceKm = Number(
    keptLegs.filter((l) => l.mode === 'walk').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const totalElevationGainM = keptLegs.reduce((s, l) => s + l.elevationGainM, 0);
  const startMin = parseMinutes(keptLegs[0].departTime);
  const endMin = parseMinutes(keptLegs[keptLegs.length - 1].arriveTime);
  const totalDurationMin = Math.max(10, (endMin - startMin + 1440) % 1440);
  const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
  const co2TripKg = Number(((railDistanceKm * 28 + busDistanceKm * 75) / 1000).toFixed(2));
  const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));

  return {
    id: `live-early-exit-bike-${shortStop.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${to.id}`,
    label: `Mehr Rad · Bahn bis ${shortStop} + ${bikeSeg.distanceKm} km Rad`,
    subtitle: `Früher Ausstieg in ${st.name} statt Bahnumweg – ${bikeSeg.distanceKm} km Rad bis ${to.shortName}`,
    legs: keptLegs,
    totalDurationMin,
    totalDistanceKm,
    totalElevationGainM,
    transferCount: keptLegs.filter((l) => Boolean(l.transferBefore)).length,
    bikeDistanceKm,
    railDistanceKm,
    busDistanceKm,
    walkDistanceKm,
    departTime: keptLegs[0].departTime,
    arriveTime: keptLegs[keptLegs.length - 1].arriveTime,
    co2TripKg,
    co2CarKg,
    co2SavedKg,
    crossBorder: liveBase.crossBorder,
    countries: liveBase.countries,
    bikeFriendlyScore: 'hoch',
    warnings: [],
    isFreeRoute: true,
  };
}

async function computeSinglePairRoutes(
  graph: KnowledgeGraph,
  from: RouteEndpoint,
  to: RouteEndpoint,
  departureTime: string,
  travelDate: string,
  profile: TravelProfile,
  preference: RoutePreference,
  bikeSurfaceProfile: BikeSurfaceProfile = 'trekking',
  regionalOnly = false
): Promise<ComputedRoute[]> {
  if (from.id === to.id) return [];

  const results: ComputedRoute[] = [];
  const activeMode: 'bike' | 'walk' = profile === 'walk' ? 'walk' : 'bike';
  const directCrowKm = haversineKm(from.coordinates, to.coordinates);
  const startMin = parseMinutes(departureTime);
  const earlyStopsIntermodal: EarlyExitStopCandidate[] = [];
  const earlyStopsWalk: EarlyExitStopCandidate[] = [];
  const wantEarlyExitBike = profile === 'bike' && preference === 'scenic_bike';

  // Live-First: Always query live European transit (Transitous) + direct OSM Bike/Walk first!
  // Curated knowledge-graph routes are only used as a fallback if live returns no transit route.
  const [directBikeSeg, liveIntermodalRoute, liveTransitWalkRoute] = await Promise.all([
    directCrowKm <= 160
      ? fetchBikeOrWalkSegment(from.coordinates, to.coordinates, activeMode, bikeSurfaceProfile)
      : Promise.resolve(null),
    profile !== 'walk'
      ? fetchDirectTransitousRoute(
          from,
          to,
          travelDate,
          departureTime,
          profile,
          'bike_and_walk',
          bikeSurfaceProfile,
          regionalOnly,
          wantEarlyExitBike ? earlyStopsIntermodal : undefined
        )
      : Promise.resolve(null),
    fetchDirectTransitousRoute(
      from,
      to,
      travelDate,
      departureTime,
      profile,
      'walk_only',
      bikeSurfaceProfile,
      regionalOnly,
      wantEarlyExitBike ? earlyStopsWalk : undefined
    ),
  ]);

  // If walk-only live transit had a trailing bus (and native intermodal didn't already give us Rail+Bike), build Rail+Bike last mile
  const liveTransitBase = liveTransitWalkRoute || liveIntermodalRoute;
  const hasLiveTransit = Boolean(
    liveTransitBase &&
      liveTransitBase.legs.some((l) => l.mode === 'rail' || l.mode === 'sbahn' || l.mode === 'bus')
  );
  const liveRailBikeRoute =
    liveIntermodalRoute && liveIntermodalRoute.bikeDistanceKm > 0
      ? liveIntermodalRoute
      : await buildLiveRailPlusBikeLastMile(liveTransitBase, to, profile, bikeSurfaceProfile);

  // Genuine "Mehr Rad" early-exit alternative (e.g. Freiburg -> Achern RE7 + bike to Tonbach)
  const earlyExitBikeRoute = wantEarlyExitBike
    ? await buildEarlyExitScenicBikeRoute(
        liveIntermodalRoute || liveTransitWalkRoute,
        liveIntermodalRoute ? earlyStopsIntermodal : earlyStopsWalk,
        to,
        bikeSurfaceProfile
      )
    : null;
  if (earlyExitBikeRoute) {
    results.push(earlyExitBikeRoute);
  }

  // Fallback only: if live returned no transit route (e.g. offline/API outage), check curated backbone / hub bridge
  let curatedDirectFallback: ComputedRoute[] = [];
  if (!hasLiveTransit && from.kind === 'node' && to.kind === 'node' && from.nodeId && to.nodeId) {
    curatedDirectFallback = findIntermodalRoutes(graph, {
      fromId: from.nodeId,
      toId: to.nodeId,
      departureTime,
      profile,
      preference,
    });
  }

  const hubPair =
    !hasLiveTransit && curatedDirectFallback.length === 0 && directCrowKm > 6
      ? findBestHubPair(from, to, graph, departureTime, profile, preference)
      : null;
  const entry = hubPair ? { node: hubPair.entry } : null;
  const exit = hubPair ? { node: hubPair.exit } : null;
  const shouldBuildHubBridge = Boolean(entry && exit);

  const [firstMileSeg, lastMileSeg] = shouldBuildHubBridge
    ? await Promise.all([
        entry && entry.node.id !== from.id
          ? fetchBikeOrWalkSegment(from.coordinates, entry.node.coordinates, activeMode, bikeSurfaceProfile)
          : Promise.resolve(null),
        exit && exit.node.id !== to.id
          ? fetchBikeOrWalkSegment(exit.node.coordinates, to.coordinates, activeMode, bikeSurfaceProfile)
          : Promise.resolve(null),
      ])
    : [null, null];

  // Mountain-barrier & extreme detour guard for static hubBridgeRoute:
  // Prevents straight-line hub matches across mountain walls (e.g. Brig -> Grimselpass -> Grindelwald = 115 km vs 34 km crow-flies!)
  const isAbsurdHubDetour = (
    seg: OsmBikeSegment | null,
    fromCoords: [number, number],
    toCoords: [number, number]
  ): boolean => {
    if (!seg) return false;
    const crowKm = haversineKm(fromCoords, toCoords);
    if (seg.distanceKm > 75) return true;
    if (seg.elevationGainM > 1800) return true;
    if (crowKm >= 4 && seg.distanceKm > crowKm * 2.1) return true;
    return false;
  };

  const hubDetourBlocked =
    Boolean(entry && isAbsurdHubDetour(firstMileSeg, from.coordinates, entry.node.coordinates)) ||
    Boolean(exit && isAbsurdHubDetour(lastMileSeg, exit.node.coordinates, to.coordinates));

  let hubBridgeRoute: ComputedRoute | null = null;

  if (shouldBuildHubBridge && entry && exit && !hubDetourBlocked) {
    let cursorMin = startMin;
    const legs: RouteLeg[] = [];
    const warnings: string[] = [];
    const countries = new Set<CountryCode>([from.country, to.country]);

    if (firstMileSeg) {
      const dep = formatMinutes(cursorMin);
      cursorMin += firstMileSeg.durationMin;
      const arr = formatMinutes(cursorMin);
      legs.push({
        edgeId: `first-mile-${from.id}-${entry.node.id}`,
        fromNodeId: from.id,
        toNodeId: entry.node.id,
        fromLabelOverride: from.name,
        toLabelOverride: entry.node.name,
        mode: activeMode,
        lineName:
          activeMode === 'bike'
            ? `Anfahrt per Rad zum Hub ${entry.node.short_name}`
            : `Fußweg zum Hub ${entry.node.short_name}`,
        operator: firstMileSeg.osmEnriched ? 'OpenStreetMap (BRouter)' : 'Direkte Schätzung',
        durationMin: firstMileSeg.durationMin,
        distanceKm: firstMileSeg.distanceKm,
        elevationGainM: firstMileSeg.elevationGainM,
        departTime: dep,
        arriveTime: arr,
        bikeCarriage: {
          allowed: true,
          rating: 'excellent',
          cost: 'Frei befahrbar',
          notes: `Individuelle First-Mile bis ${entry.node.name}.`,
        },
        accessibility: 'Offenes Straßen- und Radwegenetz.',
        bookingProvider: 'none',
        geometry: firstMileSeg.coordinates,
        osmEnriched: firstMileSeg.osmEnriched,
      });
    }

    const transferAtEntry = firstMileSeg
      ? entry.node.recommended_transfer_min[profile] ?? 8
      : 0;
    cursorMin += transferAtEntry;

    const backboneRoutes = findIntermodalRoutes(graph, {
      fromId: entry.node.id,
      toId: exit.node.id,
      departureTime: formatMinutes(cursorMin),
      profile,
      preference,
    });

    const backbone = backboneRoutes[0];
    if (backbone) {
      backbone.countries.forEach((c) => countries.add(c));
      warnings.push(...backbone.warnings);

      backbone.legs.forEach((leg, idx) => {
        if (idx === 0 && firstMileSeg) {
          legs.push({
            ...leg,
            transferBefore: {
              hubId: entry.node.id,
              hubName: entry.node.name,
              bufferMin: transferAtEntry,
              elevatorStatus: entry.node.elevator_status,
              elevatorNotes: entry.node.elevator_notes,
              bikeRating: entry.node.bike_transfer_rating,
            },
          });
        } else {
          legs.push(leg);
        }
      });

      cursorMin = parseMinutes(backbone.arriveTime);

      if (lastMileSeg) {
        const transferAtExit = exit.node.recommended_transfer_min[profile] ?? 6;
        cursorMin += transferAtExit;
        const dep = formatMinutes(cursorMin);
        cursorMin += lastMileSeg.durationMin;
        const arr = formatMinutes(cursorMin);

        legs.push({
          edgeId: `last-mile-${exit.node.id}-${to.id}`,
          fromNodeId: exit.node.id,
          toNodeId: to.id,
          fromLabelOverride: exit.node.name,
          toLabelOverride: to.name,
          mode: activeMode,
          lineName:
            activeMode === 'bike'
              ? `Weiterfahrt per Rad ab ${exit.node.short_name}`
              : `Wander-/Fußweg ab ${exit.node.short_name}`,
          operator: lastMileSeg.osmEnriched ? 'OpenStreetMap (BRouter)' : 'Direkte Schätzung',
          durationMin: lastMileSeg.durationMin,
          distanceKm: lastMileSeg.distanceKm,
          elevationGainM: lastMileSeg.elevationGainM,
          departTime: dep,
          arriveTime: arr,
          bikeCarriage: {
            allowed: true,
            rating: 'excellent',
            cost: 'Frei befahrbar',
            notes: `Individuelle Last-Mile ab ${exit.node.name} bis ${to.name}.`,
          },
          accessibility: 'Offenes Rad- und Wegenetz.',
          bookingProvider: 'none',
          geometry: lastMileSeg.coordinates,
          osmEnriched: lastMileSeg.osmEnriched,
          transferBefore: {
            hubId: exit.node.id,
            hubName: exit.node.name,
            bufferMin: transferAtExit,
            elevatorStatus: exit.node.elevator_status,
            elevatorNotes: exit.node.elevator_notes,
            bikeRating: exit.node.bike_transfer_rating,
          },
        });
      }

      const totalDistanceKm = Number(legs.reduce((s, l) => s + l.distanceKm, 0).toFixed(1));
      const bikeDistanceKm = Number(
        legs.filter((l) => l.mode === 'bike').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
      );
      const railDistanceKm = Number(
        legs
          .filter((l) => l.mode === 'rail' || l.mode === 'sbahn')
          .reduce((s, l) => s + l.distanceKm, 0)
          .toFixed(1)
      );
      const busDistanceKm = Number(
        legs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
      );
      const walkDistanceKm = Number(
        legs.filter((l) => l.mode === 'walk').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
      );
      const totalElevationGainM = legs.reduce((s, l) => s + l.elevationGainM, 0);
      const totalDurationMin = Math.max(10, (cursorMin - startMin + 1440) % 1440);
      const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
      const co2TripKg = Number(((railDistanceKm * 28 + busDistanceKm * 75) / 1000).toFixed(2));
      const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));
      const transferCount = legs.filter((l) => Boolean(l.transferBefore)).length;

      const isLongLastMile = (lastMileSeg?.distanceKm || 0) > 28;
      hubBridgeRoute = {
        id: `free-intermodal-${from.id}-${to.id}`,
        label: isLongLastMile
          ? `Sportlich · Bahn bis ${exit.node.short_name} + ${lastMileSeg?.distanceKm} km Rad`
          : `Empfohlen · Bahn + ${activeMode === 'bike' ? 'Rad' : 'Fuß'} (via Hubs)`,
        subtitle: `Kombiniert lokale An-/Abfahrt mit geprüften Hubs (${entry.node.short_name} → ${exit.node.short_name})`,
        legs,
        totalDurationMin,
        totalDistanceKm,
        totalElevationGainM,
        transferCount,
        bikeDistanceKm,
        railDistanceKm,
        busDistanceKm,
        walkDistanceKm,
        departTime: legs[0].departTime,
        arriveTime: legs[legs.length - 1].arriveTime,
        co2TripKg,
        co2CarKg,
        co2SavedKg,
        crossBorder: countries.size > 1,
        countries: Array.from(countries),
        bikeFriendlyScore: backbone.bikeFriendlyScore,
        warnings: Array.from(new Set(warnings)),
        isFreeRoute: true,
      };
    }
  }

  // Drop hubBridgeRoute if native live Rail+Bike already reaches destination dramatically closer & faster
  if (
    hubBridgeRoute &&
    liveRailBikeRoute &&
    liveRailBikeRoute.bikeDistanceKm + 25 < hubBridgeRoute.bikeDistanceKm &&
    liveRailBikeRoute.totalDurationMin + 45 < hubBridgeRoute.totalDurationMin
  ) {
    hubBridgeRoute = null;
  }

  const hubBikeKm = hubBridgeRoute?.bikeDistanceKm ?? Infinity;
  const liveRailBikeKm = liveRailBikeRoute?.bikeDistanceKm ?? Infinity;

  if (liveRailBikeRoute && liveRailBikeKm + 6 < hubBikeKm) {
    results.push(liveRailBikeRoute);
    if (hubBridgeRoute) results.push(hubBridgeRoute);
  } else {
    if (hubBridgeRoute) results.push(hubBridgeRoute);
    if (liveRailBikeRoute) results.push(liveRailBikeRoute);
  }

  // 2. Live Door-to-Door ÖV option (DE / CH / FR / AT / IT) — avoid duplicate if identical to liveRailBikeRoute
  if (
    liveTransitWalkRoute &&
    (!liveRailBikeRoute || liveTransitWalkRoute.id !== liveRailBikeRoute.id)
  ) {
    results.push(liveTransitWalkRoute);
  } else if (
    !liveTransitWalkRoute &&
    liveIntermodalRoute &&
    (!liveRailBikeRoute || liveIntermodalRoute.id !== liveRailBikeRoute.id)
  ) {
    results.push(liveIntermodalRoute);
  }

  // 3. Direct OSM Bike / Walk route
  if (directBikeSeg) {
    const arriveTime = formatMinutes(startMin + directBikeSeg.durationMin);
    const co2CarKg = Number(((directBikeSeg.distanceKm * 165) / 1000).toFixed(2));
    const countries = Array.from(new Set([from.country, to.country])) as Array<CountryCode>;

    results.push({
      id: `free-direct-${activeMode}-${from.id}-${to.id}`,
      label: activeMode === 'bike' ? 'Aktiv · Direkt per Rad (OSM)' : 'Aktiv · Direkt zu Fuß',
      subtitle: directBikeSeg.osmEnriched
        ? 'Metergenaue OpenStreetMap-Radroute inkl. Höhenprofil'
        : 'Direkte Streckenschätzung ohne Umstieg',
      legs: [
        {
          edgeId: `direct-${activeMode}-${from.id}-${to.id}`,
          fromNodeId: from.id,
          toNodeId: to.id,
          fromLabelOverride: from.name,
          toLabelOverride: to.name,
          mode: activeMode,
          lineName:
            activeMode === 'bike'
              ? 'Direkte Radroute (OpenStreetMap)'
              : 'Direkter Fußweg',
          operator: directBikeSeg.osmEnriched ? 'BRouter OSM Trekking' : 'Direktroute',
          durationMin: directBikeSeg.durationMin,
          distanceKm: directBikeSeg.distanceKm,
          elevationGainM: directBikeSeg.elevationGainM,
          departTime: departureTime,
          arriveTime,
          bikeCarriage: {
            allowed: true,
            rating: 'excellent',
            cost: '0 € · 100 % emissionsfrei',
            notes: 'Direkt ohne Umstieg auf verkehrsarmen Wegen.',
          },
          accessibility: 'Öffentliche Rad- und Wirtschaftswege.',
          bookingProvider: 'none',
          geometry: directBikeSeg.coordinates,
          osmEnriched: directBikeSeg.osmEnriched,
        },
      ],
      totalDurationMin: directBikeSeg.durationMin,
      totalDistanceKm: directBikeSeg.distanceKm,
      totalElevationGainM: directBikeSeg.elevationGainM,
      transferCount: 0,
      bikeDistanceKm: activeMode === 'bike' ? directBikeSeg.distanceKm : 0,
      railDistanceKm: 0,
      busDistanceKm: 0,
      walkDistanceKm: activeMode === 'walk' ? directBikeSeg.distanceKm : 0,
      departTime: departureTime,
      arriveTime,
      co2TripKg: 0,
      co2CarKg,
      co2SavedKg: co2CarKg,
      crossBorder: countries.length > 1,
      countries,
      bikeFriendlyScore: 'hoch',
      warnings: [],
      isFreeRoute: true,
    });
  }

  if (curatedDirectFallback.length > 0) {
    results.push(...curatedDirectFallback);
  }

  // Never propose bus-combo routes for bike trips unless the bus explicitly allows bikes
  // (or no bus-free alternative exists at all).
  if (profile === 'bike') {
    const busFree = results.filter(
      (r) => !r.legs.some((l) => l.mode === 'bus' && !l.bikeCarriage?.allowed)
    );
    if (busFree.length > 0) return busFree;
  }

  return results;
}

function isPureActiveRoute(route: ComputedRoute): boolean {
  return route.legs.every((l) => l.mode === 'bike' || l.mode === 'walk');
}

function isTransitHeavyRoute(route: ComputedRoute): boolean {
  return route.railDistanceKm > 0 || route.busDistanceKm > 0;
}

function pickSegmentCandidate(
  candidates: ComputedRoute[],
  desiredMode: ViaSegmentMode,
  isLastSegment: boolean,
  prevUsedTransit: boolean,
  profile: TravelProfile,
  crowKm: number
): ComputedRoute | null {
  if (candidates.length === 0) return null;

  const bikeRoute = candidates.find(isPureActiveRoute) || null;
  const railPreferred =
    candidates.find((r) => r.railDistanceKm > 0 && r.busDistanceKm === 0) ||
    candidates.find((r) => r.railDistanceKm > 0) ||
    candidates.find(isTransitHeavyRoute) ||
    null;

  if (desiredMode === 'bike') {
    return bikeRoute || candidates[0];
  }

  if (desiredMode === 'transit') {
    return railPreferred || candidates[0];
  }

  // Auto mode: intelligent intermodal split!
  // Example: Freiburg → Achern (rail) → Tonbach (bike)
  if (!isLastSegment) {
    if (railPreferred && (crowKm >= 12 || !bikeRoute || railPreferred.totalDurationMin <= bikeRoute.totalDurationMin)) {
      return railPreferred;
    }
    return candidates[0];
  }

  // Last segment from final via stop to destination:
  // If user is cycling and arrived at the via hub by train, and destination has no direct bus-free train
  // (e.g. Achern → Tonbach), prefer the direct OSM bike leg!
  if (profile === 'bike' && prevUsedTransit && bikeRoute && crowKm <= 65) {
    const directBusFreeRail = candidates.find(
      (r) => r.railDistanceKm > 0 && r.busDistanceKm === 0 && r.bikeDistanceKm === 0
    );
    if (!directBusFreeRail) {
      return bikeRoute;
    }
  }

  return candidates[0];
}

function stitchSegmentRoutes(
  segments: ComputedRoute[],
  viaEndpoints: RouteEndpoint[],
  graph: KnowledgeGraph,
  profile: TravelProfile,
  idSuffix: string,
  label: string,
  subtitle: string
): ComputedRoute | null {
  if (segments.length === 0) return null;

  const legs: RouteLeg[] = [];
  const countries = new Set<CountryCode>();
  const warnings = new Set<string>();
  let totalTransferBufferMin = 0;

  segments.forEach((seg, segIdx) => {
    seg.countries.forEach((c) => countries.add(c));
    seg.warnings.forEach((w) => warnings.add(w));

    const viaBefore = segIdx > 0 ? viaEndpoints[segIdx - 1] : null;
    const prevSeg = segIdx > 0 ? segments[segIdx - 1] : null;
    const prevLastLeg = prevSeg ? prevSeg.legs[prevSeg.legs.length - 1] : null;
    const firstCurrLeg = seg.legs[0];

    const viaNode = viaBefore?.nodeId
      ? graph.nodes.find((n) => n.id === viaBefore.nodeId)
      : viaBefore
        ? graph.nodes.find((n) => haversineKm(n.coordinates, viaBefore.coordinates) < 0.6)
        : undefined;

    const needsTransfer =
      Boolean(viaBefore) &&
      !(prevLastLeg?.mode === 'bike' && firstCurrLeg?.mode === 'bike') &&
      !(prevLastLeg?.mode === 'walk' && firstCurrLeg?.mode === 'walk');

    const bufferMin = needsTransfer
      ? viaNode?.recommended_transfer_min[profile] ?? 8
      : 0;
    totalTransferBufferMin += bufferMin;

    seg.legs.forEach((leg, legIdx) => {
      if (legIdx === 0 && viaBefore && needsTransfer) {
        legs.push({
          ...leg,
          edgeId: `via-${segIdx}-${leg.edgeId}`,
          transferBefore: {
            hubId: viaNode?.id || viaBefore.id,
            hubName: viaNode?.name || viaBefore.name,
            bufferMin,
            elevatorStatus: viaNode?.elevator_status || 'operational',
            elevatorNotes:
              viaNode?.elevator_notes ||
              `Gewählte Zwischenstation ${viaBefore.name} – lokale Bahnsteig- und Aufzughinweise beachten.`,
            bikeRating: viaNode?.bike_transfer_rating ?? 4.0,
          },
        });
      } else {
        legs.push({
          ...leg,
          edgeId: `via-${segIdx}-${leg.edgeId}`,
        });
      }
    });
  });

  if (legs.length === 0) return null;

  const totalDistanceKm = Number(legs.reduce((s, l) => s + l.distanceKm, 0).toFixed(1));
  const bikeDistanceKm = Number(
    legs.filter((l) => l.mode === 'bike').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const railDistanceKm = Number(
    legs
      .filter((l) => l.mode === 'rail' || l.mode === 'sbahn')
      .reduce((s, l) => s + l.distanceKm, 0)
      .toFixed(1)
  );
  const busDistanceKm = Number(
    legs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const walkDistanceKm = Number(
    legs.filter((l) => l.mode === 'walk').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const totalElevationGainM = legs.reduce((s, l) => s + l.elevationGainM, 0);
  const totalDurationMin = Math.max(
    5,
    segments.reduce((s, seg) => s + seg.totalDurationMin, 0) + totalTransferBufferMin
  );
  const transferCount = legs.filter((l) => Boolean(l.transferBefore)).length;
  const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
  const co2TripKg = Number(((railDistanceKm * 28 + busDistanceKm * 75) / 1000).toFixed(2));
  const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));

  return {
    id: `via-route-${idSuffix}`,
    label,
    subtitle,
    legs,
    totalDurationMin,
    totalDistanceKm,
    totalElevationGainM,
    transferCount,
    bikeDistanceKm,
    railDistanceKm,
    busDistanceKm,
    walkDistanceKm,
    departTime: legs[0].departTime,
    arriveTime: legs[legs.length - 1].arriveTime,
    co2TripKg,
    co2CarKg,
    co2SavedKg,
    crossBorder: countries.size > 1,
    countries: Array.from(countries),
    bikeFriendlyScore:
      busDistanceKm > 0 && profile === 'bike'
        ? 'eingeschränkt'
        : bikeDistanceKm > 0 || railDistanceKm > 0
          ? 'hoch'
          : 'mittel',
    warnings: Array.from(warnings),
    isFreeRoute: true,
  };
}

async function computeRoutesWithVias(
  graph: KnowledgeGraph,
  from: RouteEndpoint,
  to: RouteEndpoint,
  viaStops: ViaStop[],
  finalSegmentMode: ViaSegmentMode,
  departureTime: string,
  travelDate: string,
  profile: TravelProfile,
  preference: RoutePreference,
  bikeSurfaceProfile: BikeSurfaceProfile,
  regionalOnly = false
): Promise<ComputedRoute[]> {
  const waypoints = [from, ...viaStops.map((v) => v.endpoint), to];
  const segmentModes: ViaSegmentMode[] = [
    ...viaStops.map((v) => v.incomingMode),
    finalSegmentMode,
  ];
  const viaEndpoints = viaStops.map((v) => v.endpoint);
  const viaNames = viaEndpoints.map((v) => v.shortName || v.name).join(' · ');
  const hasExplicitMode = segmentModes.some((m) => m !== 'auto');

  const chosenPrimary: ComputedRoute[] = [];
  const allSegmentCandidates: ComputedRoute[][] = [];
  let cursorTime = departureTime;
  let prevUsedTransit = false;

  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const segFrom = waypoints[i];
    const segTo = waypoints[i + 1];
    const desiredMode = segmentModes[i];
    const isLast = i === waypoints.length - 2;
    const crowKm = haversineKm(segFrom.coordinates, segTo.coordinates);

    let candidates: ComputedRoute[];
    if (desiredMode === 'bike') {
      const activeMode: 'bike' | 'walk' = profile === 'walk' ? 'walk' : 'bike';
      const seg = await fetchBikeOrWalkSegment(
        segFrom.coordinates,
        segTo.coordinates,
        activeMode,
        bikeSurfaceProfile
      );
      const startM = parseMinutes(cursorTime);
      const arrTime = formatMinutes(startM + seg.durationMin);
      const co2CarKg = Number(((seg.distanceKm * 165) / 1000).toFixed(2));
      const countries = Array.from(new Set([segFrom.country, segTo.country])) as CountryCode[];
      candidates = [
        {
          id: `via-seg-bike-${i}-${segFrom.id}-${segTo.id}`,
          label: activeMode === 'bike' ? 'Per Rad (OSM)' : 'Zu Fuß',
          subtitle: `${segFrom.shortName} → ${segTo.shortName}`,
          legs: [
            {
              edgeId: `via-bike-${i}-${segFrom.id}-${segTo.id}`,
              fromNodeId: segFrom.id,
              toNodeId: segTo.id,
              fromLabelOverride: segFrom.name,
              toLabelOverride: segTo.name,
              mode: activeMode,
              lineName:
                activeMode === 'bike'
                  ? `Rad-Etappe ${segFrom.shortName} → ${segTo.shortName}`
                  : `Fußweg ${segFrom.shortName} → ${segTo.shortName}`,
              operator: seg.osmEnriched ? 'OpenStreetMap (BRouter)' : 'Direkte Schätzung',
              durationMin: seg.durationMin,
              distanceKm: seg.distanceKm,
              elevationGainM: seg.elevationGainM,
              departTime: cursorTime,
              arriveTime: arrTime,
              bikeCarriage: {
                allowed: true,
                rating: 'excellent',
                cost: '0 € · selbst gefahren',
                notes: `Gewählte Rad-Etappe von ${segFrom.name} bis ${segTo.name}.`,
              },
              accessibility: 'Öffentliche Rad- und Wirtschaftswege.',
              bookingProvider: 'none',
              geometry: seg.coordinates,
              osmEnriched: seg.osmEnriched,
            },
          ],
          totalDurationMin: seg.durationMin,
          totalDistanceKm: seg.distanceKm,
          totalElevationGainM: seg.elevationGainM,
          transferCount: 0,
          bikeDistanceKm: activeMode === 'bike' ? seg.distanceKm : 0,
          railDistanceKm: 0,
          busDistanceKm: 0,
          walkDistanceKm: activeMode === 'walk' ? seg.distanceKm : 0,
          departTime: cursorTime,
          arriveTime: arrTime,
          co2TripKg: 0,
          co2CarKg,
          co2SavedKg: co2CarKg,
          crossBorder: countries.length > 1,
          countries,
          bikeFriendlyScore: 'hoch',
          warnings: [],
          isFreeRoute: true,
        },
      ];
    } else {
      candidates = await computeSinglePairRoutes(
        graph,
        segFrom,
        segTo,
        cursorTime,
        travelDate,
        profile,
        preference,
        bikeSurfaceProfile,
        regionalOnly
      );
    }

    allSegmentCandidates.push(candidates);
    const picked = pickSegmentCandidate(
      candidates,
      desiredMode,
      isLast,
      prevUsedTransit,
      profile,
      crowKm
    );
    if (!picked) return [];

    chosenPrimary.push(picked);
    prevUsedTransit = isTransitHeavyRoute(picked);

    if (!isLast) {
      const viaEp = viaEndpoints[i];
      const viaNode = viaEp.nodeId ? graph.nodes.find((n) => n.id === viaEp.nodeId) : undefined;
      const bufferMin = viaNode?.recommended_transfer_min[profile] ?? 8;
      cursorTime = formatMinutes(parseMinutes(picked.arriveTime) + bufferMin);
    }
  }

  const results: ComputedRoute[] = [];

  const primaryHasRail = chosenPrimary.some((s) => s.railDistanceKm > 0);
  const primaryHasBike = chosenPrimary.some((s) => s.bikeDistanceKm > 0);
  const primaryModeSummary =
    primaryHasRail && primaryHasBike
      ? 'Bahn + Rad'
      : primaryHasRail
        ? 'Bahn / ÖV'
        : 'Per Rad';

  const primaryRoute = stitchSegmentRoutes(
    chosenPrimary,
    viaEndpoints,
    graph,
    profile,
    `primary-${viaStops.map((v) => v.endpoint.id).join('-')}`,
    `${hasExplicitMode ? 'Deine Wahl' : 'Empfohlen'} · ${primaryModeSummary} via ${viaNames}`,
    `Route über Zwischenstation ${viaNames} (${waypoints.map((w) => w.shortName || w.name).join(' → ')})`
  );
  if (primaryRoute) results.push(primaryRoute);

  // Alternative 2: If last segment was auto-bike, also offer Transit alternative on last segment (zero extra API calls)
  const lastIdx = chosenPrimary.length - 1;
  if (segmentModes[lastIdx] === 'auto' && isPureActiveRoute(chosenPrimary[lastIdx])) {
    const lastTransitAlt = allSegmentCandidates[lastIdx]?.find(isTransitHeavyRoute) || null;
    if (lastTransitAlt) {
      const altSegments = [...chosenPrimary.slice(0, lastIdx), lastTransitAlt];
      const transitAltRoute = stitchSegmentRoutes(
        altSegments,
        viaEndpoints,
        graph,
        profile,
        `transit-${viaStops.map((v) => v.endpoint.id).join('-')}`,
        `ÖV-Alternative · via ${viaNames}`,
        `ÖV-Weiterfahrt ab ${viaEndpoints[viaEndpoints.length - 1].shortName} bis ${to.shortName}`
      );
      if (transitAltRoute) results.push(transitAltRoute);
    }
  }

  // Alternative 3: Pure Bike route through all via stops (if already fetched or <= 160 km total)
  const allBikeCandidates = allSegmentCandidates.map((cands) => cands.find(isPureActiveRoute) || null);
  const primaryIsAlreadyPureBike = chosenPrimary.every(isPureActiveRoute);
  if (!primaryIsAlreadyPureBike && allBikeCandidates.every(Boolean)) {
    const bikeOnlyRoute = stitchSegmentRoutes(
      allBikeCandidates as ComputedRoute[],
      viaEndpoints,
      graph,
      profile,
      `bike-${viaStops.map((v) => v.endpoint.id).join('-')}`,
      `Aktiv · Direkt per Rad via ${viaNames}`,
      `Komplette Radstrecke über ${viaNames}`
    );
    if (bikeOnlyRoute && bikeOnlyRoute.totalDistanceKm <= 180) {
      results.push(bikeOnlyRoute);
    }
  }

  return results;
}

export async function computeFreeIntermodalRoutes(
  graph: KnowledgeGraph,
  from: RouteEndpoint,
  to: RouteEndpoint,
  departureTime: string,
  travelDate: string,
  profile: TravelProfile,
  preference: RoutePreference,
  bikeSurfaceProfile: BikeSurfaceProfile = 'trekking',
  viaStops: ViaStop[] = [],
  finalSegmentMode: ViaSegmentMode = 'auto',
  regionalOnly = false
): Promise<ComputedRoute[]> {
  if (from.id === to.id) return [];
  clearLastRoutingFailure();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    recordRoutingFailure('offline', 'Keine Internetverbindung (Offline-Modus).');
  }

  const validVias = viaStops.filter(
    (v) => v.endpoint.id !== from.id && v.endpoint.id !== to.id
  );
  if (validVias.length > 0) {
    return computeRoutesWithVias(
      graph,
      from,
      to,
      validVias,
      finalSegmentMode,
      departureTime,
      travelDate,
      profile,
      preference,
      bikeSurfaceProfile,
      regionalOnly
    );
  }

  return computeSinglePairRoutes(
    graph,
    from,
    to,
    departureTime,
    travelDate,
    profile,
    preference,
    bikeSurfaceProfile,
    regionalOnly
  );
}
