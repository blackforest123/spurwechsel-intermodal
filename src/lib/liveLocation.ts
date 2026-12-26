import type { KnowledgeNode, RouteEndpoint } from '../types/graph';
import {
  haversineKm,
  isWithinPilotRegion,
  nodeToEndpoint,
  reverseGeocodeRegionalPoint,
} from './freeRouting';

/**
 * Requests the user's current position via the browser Geolocation API
 * and resolves a readable RouteEndpoint if within our DE/CH/FR/AT/North-IT region.
 * Returns null silently if permission is denied, unavailable, timed out, or outside the region.
 */
export async function getBrowserLiveLocation(timeoutMs = 7000): Promise<RouteEndpoint | null> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return null;
  }

  return new Promise<RouteEndpoint | null>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lon = pos.coords.longitude;
        const lat = pos.coords.latitude;
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || !isWithinPilotRegion(lon, lat)) {
          resolve(null);
          return;
        }
        try {
          const ep = await reverseGeocodeRegionalPoint(lon, lat);
          resolve({
            ...ep,
            id: `live-gps:${lon.toFixed(4)},${lat.toFixed(4)}`,
            shortName: ep.shortName || 'Standort',
            subtitle: `Dein Live-Standort · ${ep.country}`,
          });
        } catch {
          resolve({
            kind: 'custom',
            id: `live-gps:${lon.toFixed(4)},${lat.toFixed(4)}`,
            name: 'Mein Live-Standort',
            shortName: 'Live-Standort',
            subtitle: 'Dein Live-Standort (GPS)',
            country: 'DE',
            coordinates: [lon, lat],
          });
        }
      },
      () => resolve(null),
      {
        enableHighAccuracy: false,
        timeout: timeoutMs,
        maximumAge: 180_000,
      }
    );
  });
}

const SCENIC_HUB_IDS = new Set([
  'titisee',
  'konstanz',
  'basel-sbb',
  'bregenz',
  'lugano',
  'annecy',
  'chur',
  'innsbruck-hbf',
  'salzburg-hbf',
  'bozen-bolzano',
  'strasbourg',
]);

/**
 * Picks an inspiring destination roughly reachable by train + bike in under ~3 hours
 * from the given origin (20–165 km crow-flies), prioritizing nature regions, POIs,
 * bike-friendly huts/camps, and scenic hubs instead of a hardcoded Colmar default.
 */
export function pickInspiringDestination(
  origin: RouteEndpoint,
  nodes: KnowledgeNode[],
  cycleIndex = 0
): RouteEndpoint | null {
  const candidates = nodes
    .filter((n) => {
      if (n.id === origin.id || n.id === origin.nodeId) return false;
      const dist = haversineKm(origin.coordinates, n.coordinates);
      if (dist < 20 || dist > 165) return false;
      if (n.type === 'region' || n.type === 'poi' || n.type === 'accommodation') return true;
      if (n.type === 'hub' && SCENIC_HUB_IDS.has(n.id)) return true;
      return false;
    })
    .map((node) => {
      const dist = haversineKm(origin.coordinates, node.coordinates);
      // Prefer sweet spot ~45–125 km (exciting daytrip, typically 1h–2h45 by rail+bike)
      const sweetSpotScore =
        (node.type === 'region' ? 30 : node.type === 'poi' ? 25 : node.type === 'accommodation' ? 20 : 12) -
        Math.abs(dist - 82) * 0.25;
      return { node, dist, score: sweetSpotScore };
    })
    .sort((a, b) => b.score - a.score);

  const pool =
    candidates.length > 0
      ? candidates
      : nodes
          .filter((n) => n.id !== origin.id && n.id !== origin.nodeId && (n.type === 'region' || n.type === 'poi' || n.type === 'hub'))
          .map((node) => ({
            node,
            dist: haversineKm(origin.coordinates, node.coordinates),
            score: 0,
          }))
          .filter((x) => x.dist >= 10)
          .sort((a, b) => a.dist - b.dist);

  if (pool.length === 0) return null;

  // Deterministic day-of-year rotation so the suggestion feels fresh without flickering on reload
  const now = new Date();
  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86_400_000);
  const topPool = pool.slice(0, Math.min(8, pool.length));
  const picked = topPool[(dayOfYear + cycleIndex) % topPool.length].node;
  return nodeToEndpoint(picked);
}
