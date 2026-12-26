import { haversineKm } from './freeRouting';

export type OsmBikePlaceKind = 'repair' | 'shop' | 'camp' | 'hut' | 'hotel';

export interface OsmBikePlace {
  id: string;
  name: string;
  kind: OsmBikePlaceKind;
  kindLabel: string;
  lat: number;
  lon: number;
  distanceKm: number;
  website?: string;
  osmUrl: string;
}

const OVERPASS_ENDPOINTS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const placesCache = new Map<string, OsmBikePlace[]>();

async function postOverpassQuery<T>(query: string, timeoutMs = 13000): Promise<T> {
  let lastErr: unknown = new Error('Overpass nicht erreichbar');
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        lastErr = new Error(`Overpass HTTP ${res.status} (${endpoint})`);
        continue;
      }
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

const KIND_LABELS: Record<OsmBikePlaceKind, string> = {
  repair: 'Werkstatt / Pumpe',
  shop: 'Radladen',
  camp: 'Camping',
  hut: 'Hütte / Refuge',
  hotel: 'Rad-Unterkunft',
};

/**
 * Fetches live bike-specific POIs and bike-friendly accommodations around a coordinate
 * using the free, CORS-enabled OpenStreetMap Overpass API (results cached in memory).
 */
export async function fetchNearbyOsmBikePlaces(
  coords: [number, number],
  radiusM = 5000
): Promise<OsmBikePlace[]> {
  const [lon, lat] = coords;
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)},${radiusM}`;
  if (placesCache.has(cacheKey)) {
    return placesCache.get(cacheKey)!;
  }

  const query = `[out:json][timeout:12];
(
  node["amenity"="bicycle_repair_station"](around:${radiusM},${lat},${lon});
  node["shop"="bicycle"](around:${radiusM},${lat},${lon});
  node["tourism"="camp_site"](around:${radiusM},${lat},${lon});
  way["tourism"="camp_site"](around:${radiusM},${lat},${lon});
  node["tourism"="alpine_hut"](around:${radiusM},${lat},${lon});
  node["tourism"~"hotel|guest_house"]["bicycle"="yes"](around:${radiusM},${lat},${lon});
);
out center 25;`;

  const data = await postOverpassQuery<{
    elements?: Array<{
      type: string;
      id: number;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>;
  }>(query, 13000);

  const results: OsmBikePlace[] = [];
  for (const el of data.elements || []) {
    const elLat = el.lat ?? el.center?.lat;
    const elLon = el.lon ?? el.center?.lon;
    if (typeof elLat !== 'number' || typeof elLon !== 'number') continue;
    const tags = el.tags || {};

    let kind: OsmBikePlaceKind = 'repair';
    if (tags.amenity === 'bicycle_repair_station') kind = 'repair';
    else if (tags.shop === 'bicycle') kind = 'shop';
    else if (tags.tourism === 'camp_site') kind = 'camp';
    else if (tags.tourism === 'alpine_hut') kind = 'hut';
    else kind = 'hotel';

    const name = tags.name?.trim() || KIND_LABELS[kind];
    const dist = haversineKm([lon, lat], [elLon, elLat]);

    results.push({
      id: `${el.type}/${el.id}`,
      name,
      kind,
      kindLabel: KIND_LABELS[kind],
      lat: elLat,
      lon: elLon,
      distanceKm: Number(dist.toFixed(1)),
      website:
        tags.website && /^https?:\/\//i.test(tags.website) ? tags.website : undefined,
      osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    });
  }

  results.sort((a, b) => a.distanceKm - b.distanceKm);
  const trimmed = results.slice(0, 12);
  placesCache.set(cacheKey, trimmed);
  return trimmed;
}

export type OsmBikeInfraKind = 'charging' | 'repair' | 'water';

export interface OsmBikeInfraPoint {
  id: string;
  name: string;
  kind: OsmBikeInfraKind;
  kindLabel: string;
  lat: number;
  lon: number;
  distanceToRouteM: number;
  details?: string;
  osmUrl: string;
}

const INFRA_LABELS: Record<OsmBikeInfraKind, string> = {
  charging: 'E-Bike-Ladepunkt',
  repair: 'Reparaturstation',
  water: 'Trinkwasserbrunnen',
};

const routeInfraCache = new Map<string, OsmBikeInfraPoint[]>();

function samplePolyline(
  legs: Array<{ geometry: [number, number][] }>,
  maxPoints = 95
): [number, number][] {
  const all: [number, number][] = [];
  for (const leg of legs) {
    for (const pt of leg.geometry) {
      if (Number.isFinite(pt[0]) && Number.isFinite(pt[1])) all.push(pt);
    }
  }
  if (all.length <= maxPoints) return all;
  const step = (all.length - 1) / (maxPoints - 1);
  const sampled: [number, number][] = [];
  for (let i = 0; i < maxPoints; i++) {
    sampled.push(all[Math.round(i * step)]);
  }
  return sampled;
}

/**
 * Fetches live OpenStreetMap Overpass POIs (E-Bike charging stations, bicycle repair
 * stations, and drinking water fountains) located along the calculated bike legs.
 * Filters client-side to within `bufferM` meters of the route geometry and caches results.
 */
export async function fetchBikeInfraAlongRoute(
  bikeLegs: Array<{ geometry: [number, number][] }>,
  bufferM = 650
): Promise<OsmBikeInfraPoint[]> {
  const sampled = samplePolyline(bikeLegs, 95);
  if (sampled.length < 2) return [];

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const [lon, lat] of sampled) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }

  // Pad bbox by ~0.009 deg (~1 km) so route-edge POIs are captured
  const pad = 0.009;
  const s = (minLat - pad).toFixed(4);
  const w = (minLon - pad).toFixed(4);
  const n = (maxLat + pad).toFixed(4);
  const e = (maxLon + pad).toFixed(4);

  // Guard against gigantic cross-Europe bike bboxes timing out Overpass
  if (maxLat - minLat > 1.8 || maxLon - minLon > 2.2) {
    return [];
  }

  const cacheKey = `${s},${w},${n},${e}|${sampled.length}|${bufferM}`;
  if (routeInfraCache.has(cacheKey)) {
    return routeInfraCache.get(cacheKey)!;
  }

  const bbox = `${s},${w},${n},${e}`;
  const query = `[out:json][timeout:14];
(
  node["amenity"="charging_station"]["bicycle"="yes"](${bbox});
  node["amenity"="charging_station"]["ebike"="yes"](${bbox});
  node["amenity"="charging_station"]["socket:schuko"](${bbox});
  node["amenity"="bicycle_repair_station"](${bbox});
  node["amenity"="drinking_water"](${bbox});
);
out 180;`;

  const data = await postOverpassQuery<{
    elements?: Array<{
      type: string;
      id: number;
      lat?: number;
      lon?: number;
      tags?: Record<string, string>;
    }>;
  }>(query, 15000);

  const bufferKm = bufferM / 1000;
  const seen = new Set<string>();
  const candidates: OsmBikeInfraPoint[] = [];

  for (const el of data.elements || []) {
    if (typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
    const key = `${el.type}/${el.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let minDistKm = Infinity;
    for (const pt of sampled) {
      const d = haversineKm(pt, [el.lon, el.lat]);
      if (d < minDistKm) minDistKm = d;
    }
    if (minDistKm > bufferKm) continue;

    const tags = el.tags || {};
    let kind: OsmBikeInfraKind;
    if (tags.amenity === 'charging_station') kind = 'charging';
    else if (tags.amenity === 'bicycle_repair_station') kind = 'repair';
    else kind = 'water';

    const detailParts: string[] = [];
    if (kind === 'charging' && tags.fee === 'no') detailParts.push('kostenlos');
    if (kind === 'charging' && tags.operator) detailParts.push(tags.operator);
    if (kind === 'repair' && tags['service:bicycle:pump'] === 'yes') detailParts.push('Luftpumpe');
    if (kind === 'repair' && tags['service:bicycle:tools'] === 'yes') detailParts.push('Werkzeug');
    if (tags.access === 'private') continue;

    candidates.push({
      id: key,
      name: tags.name?.trim() || INFRA_LABELS[kind],
      kind,
      kindLabel: INFRA_LABELS[kind],
      lat: el.lat,
      lon: el.lon,
      distanceToRouteM: Math.round(minDistKm * 1000),
      details: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
      osmUrl: `https://www.openstreetmap.org/${key}`,
    });
  }

  // Sort closest first and keep calm per-category caps so map stays clean
  candidates.sort((a, b) => a.distanceToRouteM - b.distanceToRouteM);
  const caps: Record<OsmBikeInfraKind, number> = { charging: 18, repair: 18, water: 20 };
  const counts: Record<OsmBikeInfraKind, number> = { charging: 0, repair: 0, water: 0 };
  const filtered: OsmBikeInfraPoint[] = [];
  for (const item of candidates) {
    if (counts[item.kind] >= caps[item.kind]) continue;
    counts[item.kind] += 1;
    filtered.push(item);
  }

  routeInfraCache.set(cacheKey, filtered);
  return filtered;
}
