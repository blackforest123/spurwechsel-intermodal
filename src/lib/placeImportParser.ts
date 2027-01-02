import type {
  CatalogCategory,
  CatalogCategoryDef,
  CatalogEntry,
  CatalogKind,
  CatalogSource,
} from '../types/catalog';
import type { CountryCode } from '../types/graph';
import { PILOT_CORRIDOR_BOUNDS } from './catalogStore';
import { inferCountryFromCoords } from './freeRouting';

export type ParsedPlaceProvider =
  | 'google_maps'
  | 'apple_maps'
  | 'osm'
  | 'geo'
  | 'coords';

export interface ParsedPlaceSnippet {
  name: string;
  lat: number;
  lon: number;
  country: CountryCode;
  sourceUrl?: string;
  provider: ParsedPlaceProvider;
}

export interface PlacePasteParseResult {
  places: ParsedPlaceSnippet[];
  shortLinksDetected: string[];
  outOfCorridorCount: number;
  errors: string[];
}

const SHORT_MAPS_LINK_RE = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/[^\s)>\]"'»]+/gi;
const URL_RE = /https?:\/\/[^\s)>\]"'»]+/gi;
const GEO_URI_RE = /geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:\?([^\s>\]"'»]*))?/i;

const DMS_PAIR_RE =
  /(\d{1,2})°\s*(\d{1,2})['′’]\s*(\d{1,2}(?:[.,]\d+)?)["″”]\s*([NS])[\s,;]+(\d{1,3})°\s*(\d{1,2})['′’]\s*(\d{1,2}(?:[.,]\d+)?)["″”]\s*([EWO])/i;

// Matches either dot-decimal pairs ("47.9977, 7.8414" / "47.9977 7.8414" / "47.9977;7.8414")
// or German comma-decimal pairs separated by semicolon or whitespace ("47,9977; 7,8414").
const DECIMAL_DOT_PAIR_RE =
  /(^|[^0-9A-Za-z])(-?\d{1,2}\.\d{3,8})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,8})(?=$|[^0-9A-Za-z.])/;
const DECIMAL_COMMA_PAIR_RE =
  /(^|[^0-9A-Za-z])(-?\d{1,2},\d{3,8})\s*(?:;|\s)\s*(-?\d{1,3},\d{3,8})(?=$|[^0-9A-Za-z.])/;

const COORD_ONLY_RE =
  /^\s*(?:@?\s*-?\d{1,2}[.,]\d+\s*[,;\s]\s*-?\d{1,3}[.,]\d+|\d{1,2}°\s*\d{1,2}['′’].+[EWO])\s*$/i;

function isInCorridor(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= PILOT_CORRIDOR_BOUNDS.minLat &&
    lat <= PILOT_CORRIDOR_BOUNDS.maxLat &&
    lon >= PILOT_CORRIDOR_BOUNDS.minLon &&
    lon <= PILOT_CORRIDOR_BOUNDS.maxLon
  );
}

function roundCoord(n: number): number {
  return Number(n.toFixed(5));
}

function decodeNameCandidate(raw: string): string {
  let text = raw;
  try {
    text = decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    text = text.replace(/\+/g, ' ');
  }
  return text
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:|·•,;]+|[\s\-–—:|·•,;]+$/g, '')
    .trim();
}

function cleanLabelText(raw: string): string {
  return raw
    .replace(SHORT_MAPS_LINK_RE, ' ')
    .replace(URL_RE, ' ')
    .replace(GEO_URI_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:|·•,;()]+|[\s\-–—:|·•,;()]+$/g, '')
    .trim();
}

function isUsableName(name: string): boolean {
  if (!name || name.length < 2) return false;
  if (COORD_ONLY_RE.test(name)) return false;
  if (/^https?:\/\//i.test(name)) return false;
  return true;
}

function parseCoordPairString(val: string | null): [number, number] | null {
  if (!val) return null;
  const cleaned = val.trim();
  const match = /^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(cleaned);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return [lat, lon];
}

function parseGoogleMapsUrl(
  urlStr: string
): { name?: string; lat: number; lon: number; provider: 'google_maps' } | { outOfRange: true } | null {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const isGoogle =
    host === 'maps.google.com' ||
    host.startsWith('maps.google.') ||
    ((host === 'google.com' || host.endsWith('.google.com') || /^www\.google\.[a-z.]+$/.test(host) || /^google\.[a-z.]+$/.test(host)) &&
      parsed.pathname.includes('/maps'));
  if (!isGoogle) return null;

  const full = urlStr;
  let lat: number | null = null;
  let lon: number | null = null;

  // Priority 1: !8m2!3d<lat>!4d<lon> (exact selected pin) — use last match
  const m8Matches = Array.from(
    full.matchAll(/!8m2!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)
  );
  if (m8Matches.length > 0) {
    const last = m8Matches[m8Matches.length - 1];
    lat = Number(last[1]);
    lon = Number(last[2]);
  }

  // Priority 2: !3d<lat>!4d<lon> (place pin) — use last match
  if (lat === null || lon === null) {
    const dMatches = Array.from(full.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g));
    if (dMatches.length > 0) {
      const last = dMatches[dMatches.length - 1];
      lat = Number(last[1]);
      lon = Number(last[2]);
    }
  }

  // Priority 3: query params (q, query, ll, destination, daddr, center)
  const qParamKeys = ['q', 'query', 'll', 'destination', 'daddr', 'center'];
  if (lat === null || lon === null) {
    for (const key of qParamKeys) {
      const pair = parseCoordPairString(parsed.searchParams.get(key));
      if (pair) {
        [lat, lon] = pair;
        break;
      }
    }
  }

  // Priority 4: viewport center /@lat,lon
  if (lat === null || lon === null) {
    const atMatch = /\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(full);
    if (atMatch) {
      lat = Number(atMatch[1]);
      lon = Number(atMatch[2]);
    }
  }

  if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  if (!isInCorridor(lat, lon)) {
    return { outOfRange: true };
  }

  let name: string | undefined;
  const placeMatch = /\/maps\/place\/([^/?#]+)/i.exec(parsed.pathname);
  if (placeMatch?.[1]) {
    const decoded = decodeNameCandidate(placeMatch[1]);
    if (isUsableName(decoded)) {
      name = decoded;
    }
  }
  if (!name) {
    for (const key of ['q', 'query']) {
      const val = parsed.searchParams.get(key);
      if (!val) continue;
      const decoded = decodeNameCandidate(val);
      if (isUsableName(decoded)) {
        name = decoded;
        break;
      }
    }
  }

  return { name, lat, lon, provider: 'google_maps' };
}

function parseAppleMapsUrl(
  urlStr: string
): { name?: string; lat: number; lon: number; provider: 'apple_maps' } | { outOfRange: true } | null {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return null;
  }
  if (!parsed.hostname.toLowerCase().includes('maps.apple.com')) return null;

  let pair: [number, number] | null = null;
  for (const key of ['ll', 'sll', 'coordinate']) {
    pair = parseCoordPairString(parsed.searchParams.get(key));
    if (pair) break;
  }
  if (!pair) return null;
  const [lat, lon] = pair;
  if (!isInCorridor(lat, lon)) return { outOfRange: true };

  const rawName = parsed.searchParams.get('q') || parsed.searchParams.get('name');
  const name = rawName ? decodeNameCandidate(rawName) : undefined;
  return {
    name: name && isUsableName(name) ? name : undefined,
    lat,
    lon,
    provider: 'apple_maps',
  };
}

function parseOsmUrl(
  urlStr: string
): { name?: string; lat: number; lon: number; provider: 'osm' } | { outOfRange: true } | null {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return null;
  }
  if (!parsed.hostname.toLowerCase().includes('openstreetmap.org')) return null;

  const mlat = parsed.searchParams.get('mlat');
  const mlon = parsed.searchParams.get('mlon');
  let lat: number | null = null;
  let lon: number | null = null;

  if (mlat && mlon) {
    lat = Number(mlat);
    lon = Number(mlon);
  } else {
    const hashMatch = /map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(parsed.hash);
    if (hashMatch) {
      lat = Number(hashMatch[1]);
      lon = Number(hashMatch[2]);
    }
  }
  if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (!isInCorridor(lat, lon)) return { outOfRange: true };
  return { lat, lon, provider: 'osm' };
}

function parseGeoUri(
  raw: string
): { name?: string; lat: number; lon: number; provider: 'geo' } | { outOfRange: true } | null {
  const m = GEO_URI_RE.exec(raw);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!isInCorridor(lat, lon)) return { outOfRange: true };

  let name: string | undefined;
  if (m[3]) {
    const params = new URLSearchParams(m[3]);
    const q = params.get('q');
    if (q) {
      const parenMatch = /\(([^)]+)\)\s*$/.exec(q);
      const candidate = decodeNameCandidate(parenMatch ? parenMatch[1] : q);
      if (isUsableName(candidate)) name = candidate;
    }
  }
  return { name, lat, lon, provider: 'geo' };
}

function parseDmsMatch(
  line: string
): { lat: number; lon: number; label: string } | { outOfRange: true } | null {
  const m = DMS_PAIR_RE.exec(line);
  if (!m) return null;
  const latDeg = Number(m[1]);
  const latMin = Number(m[2]);
  const latSec = Number(m[3].replace(',', '.'));
  const latHem = m[4].toUpperCase();
  const lonDeg = Number(m[5]);
  const lonMin = Number(m[6]);
  const lonSec = Number(m[7].replace(',', '.'));
  const lonHem = m[8].toUpperCase();

  let lat = latDeg + latMin / 60 + latSec / 3600;
  let lon = lonDeg + lonMin / 60 + lonSec / 3600;
  if (latHem === 'S') lat = -lat;
  if (lonHem === 'W') lon = -lon;
  if (!isInCorridor(lat, lon)) return { outOfRange: true };

  const withoutDms = line.replace(m[0], ' ');
  return { lat, lon, label: cleanLabelText(withoutDms) };
}

function parseDecimalMatch(
  line: string
): { lat: number; lon: number; label: string } | { outOfRange: true } | null {
  const dotMatch = DECIMAL_DOT_PAIR_RE.exec(line);
  if (dotMatch) {
    const lat = Number(dotMatch[2]);
    const lon = Number(dotMatch[3]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      if (!isInCorridor(lat, lon)) return { outOfRange: true };
      const fullCoord = dotMatch[0].slice(dotMatch[1].length);
      return { lat, lon, label: cleanLabelText(line.replace(fullCoord, ' ')) };
    }
  }

  const commaMatch = DECIMAL_COMMA_PAIR_RE.exec(line);
  if (commaMatch) {
    const lat = Number(commaMatch[2].replace(',', '.'));
    const lon = Number(commaMatch[3].replace(',', '.'));
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      if (!isInCorridor(lat, lon)) return { outOfRange: true };
      const fullCoord = commaMatch[0].slice(commaMatch[1].length);
      return { lat, lon, label: cleanLabelText(line.replace(fullCoord, ' ')) };
    }
  }

  return null;
}

function isLikelyTitleLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 120) return false;
  if (SHORT_MAPS_LINK_RE.test(trimmed)) {
    SHORT_MAPS_LINK_RE.lastIndex = 0;
    return false;
  }
  SHORT_MAPS_LINK_RE.lastIndex = 0;
  if (URL_RE.test(trimmed)) {
    URL_RE.lastIndex = 0;
    return false;
  }
  URL_RE.lastIndex = 0;
  if (GEO_URI_RE.test(trimmed)) return false;
  if (DMS_PAIR_RE.test(trimmed)) return false;
  if (DECIMAL_DOT_PAIR_RE.test(trimmed) || DECIMAL_COMMA_PAIR_RE.test(trimmed)) return false;
  if (COORD_ONLY_RE.test(trimmed)) return false;
  return true;
}

/**
 * Parses pasted Google Maps / Apple Maps / OpenStreetMap links, `geo:` URIs,
 * DMS coordinates, or decimal `[lat, lon]` pairs (single or multi-line share text).
 *
 * Short links (`maps.app.goo.gl`, `goo.gl/maps`) are explicitly reported in
 * `shortLinksDetected` because browser CORS rules prevent resolving them client-side.
 */
export function parsePastedPlaces(rawText: string): PlacePasteParseResult {
  const places: ParsedPlaceSnippet[] = [];
  const shortLinksSet = new Set<string>();
  const errors: string[] = [];
  const seenCoords = new Set<string>();
  let outOfCorridorCount = 0;

  const trimmedAll = rawText.trim();
  if (!trimmedAll) {
    return {
      places: [],
      shortLinksDetected: [],
      outOfCorridorCount: 0,
      errors: ['Bitte zuerst einen Kartenlink oder Koordinaten einfügen.'],
    };
  }

  const pushPlace = (place: Omit<ParsedPlaceSnippet, 'country' | 'lat' | 'lon'> & { lat: number; lon: number }) => {
    const lat = roundCoord(place.lat);
    const lon = roundCoord(place.lon);
    const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    if (seenCoords.has(key)) return;
    seenCoords.add(key);
    places.push({
      name: (place.name || '').trim().slice(0, 200) || `Ort ${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      lat,
      lon,
      // FreeRouting convention: (lon, lat)!
      country: inferCountryFromCoords(lon, lat),
      sourceUrl: place.sourceUrl,
      provider: place.provider,
    });
  };

  const lines = trimmedAll.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let pendingTitle: string | undefined;

  for (const line of lines) {
    let matchedInLine = false;

    const shortMatches = line.match(SHORT_MAPS_LINK_RE);
    if (shortMatches) {
      for (const sm of shortMatches) shortLinksSet.add(sm);
      matchedInLine = true;
    }

    const urlMatches = line.match(URL_RE);
    if (urlMatches) {
      for (const rawUrl of urlMatches) {
        if (/^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(rawUrl)) {
          continue;
        }
        const g = parseGoogleMapsUrl(rawUrl);
        if (g) {
          matchedInLine = true;
          if ('outOfRange' in g) {
            outOfCorridorCount += 1;
            continue;
          }
          const lineLabel = cleanLabelText(line);
          const name = g.name || (isUsableName(lineLabel) ? lineLabel : undefined) || pendingTitle;
          pushPlace({
            name: name || '',
            lat: g.lat,
            lon: g.lon,
            sourceUrl: rawUrl,
            provider: g.provider,
          });
          pendingTitle = undefined;
          continue;
        }
        const a = parseAppleMapsUrl(rawUrl);
        if (a) {
          matchedInLine = true;
          if ('outOfRange' in a) {
            outOfCorridorCount += 1;
            continue;
          }
          const lineLabel = cleanLabelText(line);
          const name = a.name || (isUsableName(lineLabel) ? lineLabel : undefined) || pendingTitle;
          pushPlace({
            name: name || '',
            lat: a.lat,
            lon: a.lon,
            sourceUrl: rawUrl,
            provider: a.provider,
          });
          pendingTitle = undefined;
          continue;
        }
        const o = parseOsmUrl(rawUrl);
        if (o) {
          matchedInLine = true;
          if ('outOfRange' in o) {
            outOfCorridorCount += 1;
            continue;
          }
          const lineLabel = cleanLabelText(line);
          const name = (isUsableName(lineLabel) ? lineLabel : undefined) || pendingTitle;
          pushPlace({
            name: name || '',
            lat: o.lat,
            lon: o.lon,
            sourceUrl: rawUrl,
            provider: o.provider,
          });
          pendingTitle = undefined;
          continue;
        }
      }
    }

    const geo = parseGeoUri(line);
    if (geo) {
      matchedInLine = true;
      if ('outOfRange' in geo) {
        outOfCorridorCount += 1;
      } else {
        const lineLabel = cleanLabelText(line);
        const name = geo.name || (isUsableName(lineLabel) ? lineLabel : undefined) || pendingTitle;
        pushPlace({
          name: name || '',
          lat: geo.lat,
          lon: geo.lon,
          provider: geo.provider,
        });
        pendingTitle = undefined;
      }
      continue;
    }

    if (!matchedInLine) {
      const dms = parseDmsMatch(line);
      if (dms) {
        matchedInLine = true;
        if ('outOfRange' in dms) {
          outOfCorridorCount += 1;
        } else {
          const name = isUsableName(dms.label) ? dms.label : pendingTitle;
          pushPlace({
            name: name || '',
            lat: dms.lat,
            lon: dms.lon,
            provider: 'coords',
          });
          pendingTitle = undefined;
        }
        continue;
      }

      const dec = parseDecimalMatch(line);
      if (dec) {
        matchedInLine = true;
        if ('outOfRange' in dec) {
          outOfCorridorCount += 1;
        } else {
          const name = isUsableName(dec.label) ? dec.label : pendingTitle;
          pushPlace({
            name: name || '',
            lat: dec.lat,
            lon: dec.lon,
            provider: 'coords',
          });
          pendingTitle = undefined;
        }
        continue;
      }
    }

    if (!matchedInLine && isLikelyTitleLine(line)) {
      // Keep the first meaningful title line of a multi-line share block
      // (e.g. "Camping Hirzberg\nKartäuserstraße 99\nhttps://www.google.com/maps/...").
      if (!pendingTitle) {
        pendingTitle = line;
      }
    }
  }

  const shortLinksDetected = Array.from(shortLinksSet);

  if (outOfCorridorCount > 0) {
    errors.push(
      `${outOfCorridorCount} Koordinate(n) liegen außerhalb des Korridors ` +
        `(lat ${PILOT_CORRIDOR_BOUNDS.minLat}..${PILOT_CORRIDOR_BOUNDS.maxLat}, ` +
        `lon ${PILOT_CORRIDOR_BOUNDS.minLon}..${PILOT_CORRIDOR_BOUNDS.maxLon}).`
    );
  }
  if (places.length === 0 && shortLinksDetected.length === 0 && errors.length === 0) {
    errors.push(
      'Keine gültigen Koordinaten oder unterstützten Kartenlinks erkannt (Google Maps, Apple Maps, OSM, geo: oder Dezimal/DMS).'
    );
  }

  return {
    places,
    shortLinksDetected,
    outOfCorridorCount,
    errors,
  };
}

function slugifyPlaceId(name: string, prefix?: string): string {
  const base = name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const stamp = Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  const joined = [prefix, base || 'ort', stamp].filter(Boolean).join('-');
  return joined.slice(0, 90);
}

export function parsedPlaceToCatalogEntry(
  place: ParsedPlaceSnippet,
  defaults: {
    idPrefix?: string;
    kind: CatalogKind;
    category: CatalogCategory;
    source: CatalogSource;
    fallbackOrigin?: string;
  }
): CatalogEntry {
  const today = new Date().toISOString().slice(0, 10);
  const fallbackUrl =
    defaults.fallbackOrigin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://example.org');
  const sourceUrl =
    place.sourceUrl && /^https?:\/\//i.test(place.sourceUrl) ? place.sourceUrl : fallbackUrl;

  return {
    id: slugifyPlaceId(place.name, defaults.idPrefix),
    kind: defaults.kind,
    category: defaults.category,
    country: place.country,
    name: place.name.trim().slice(0, 200),
    coords: [place.lat, place.lon],
    railAccess: 'Bahnanreise noch ergänzen.',
    bikeNotes:
      defaults.source === 'user'
        ? `Per Copy & Paste importiert (${place.provider}).`
        : `Per Copy & Paste importiert (${place.provider}).`,
    sourceUrl: sourceUrl.slice(0, 2048),
    verifiedAt: today,
    source: defaults.source,
    needsCoordCheck: false,
  };
}

export function buildGeminiCatalogPrompt(
  categories: readonly CatalogCategoryDef[],
  scope: 'public' | 'private'
): string {
  const today = new Date().toISOString().slice(0, 10);
  const categoryIds = categories.map((c) => `"${c.id}"`).join(' | ');
  const categoryLegend = categories.map((c) => `${c.id} = ${c.label}`).join(', ');
  const intro =
    scope === 'private'
      ? 'Suche für meine persönliche, private Sammlung nach neuen Rad-Events, Campingplätzen, Pausen-Spots oder Übernachtungsorten im Korridor Oberrhein / Schwarzwald / Elsass / Basel / Schweiz / Vorarlberg / Südtirol.'
      : 'Suche nach neuen Rad-Events, Gravel/MTB-Terminen, Brevets oder radfreundlichen Camping-/Übernachtungsplätzen im Korridor Oberrhein / Schwarzwald / Elsass / Basel / Schweiz / Vorarlberg / Südtirol.';

  return [
    intro,
    'Gib das Ergebnis AUSSCHLIESSLICH als gültiges JSON-Array im folgenden MODUM-Schema zurück (kein zusätzlicher Text):',
    '[',
    '  {',
    `    "id": "${scope === 'private' ? 'priv-ort-name-2027' : 'kleinbuchstaben-mit-bindestrich-2027'}",`,
    '    "kind": "event" | "camp" | "shelter" | "hub",',
    `    "category": ${categoryIds}, // (${categoryLegend})`,
    '    "country": "DE" | "FR" | "CH" | "AT" | "IT",',
    '    "name": "Klarer Name",',
    '    "coords": [47.9977, 7.8414], // WICHTIG: [lat, lon]!',
    '    "startDate": "2027-06-15", // optional YYYY-MM-DD',
    '    "endDate": "2027-06-16", // optional >= startDate',
    '    "seasonality": "year_round" | "seasonal" | "unconfirmed",',
    '    "railAccess": "Kurzer Hinweis zur Bahnanreise",',
    '    "bikeNotes": "Rad-Hinweise (bei unsicheren Koordinaten: needsCoordCheck: true ergänzen)",',
    '    "sourceUrl": "https://offizielle-quelle.example",',
    `    "verifiedAt": "${today}",`,
    '    "needsCoordCheck": true',
    '  }',
    ']',
    'Meine Suchkriterien: [HIER DEINE KRITERIEN EINFÜGEN]',
  ].join('\n');
}
