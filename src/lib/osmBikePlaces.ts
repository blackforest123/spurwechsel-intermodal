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

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const placesCache = new Map<string, OsmBikePlace[]>();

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

  const res = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(13000),
  });
  if (!res.ok) {
    throw new Error(`Overpass HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    elements?: Array<{
      type: string;
      id: number;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>;
  };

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
