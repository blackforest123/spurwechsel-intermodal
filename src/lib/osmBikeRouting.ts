/**
 * Resilient OSM cycling & walking router for GitHub Pages and Cloud Run:
 * 1. Tries BRouter (https://brouter.de/brouter) with native SRTM elevation gain.
 * 2. Falls back automatically to OSRM Cycling/Foot (routing.openstreetmap.de)
 *    + Open-Meteo Elevation API for realistic elevation gain if BRouter times out or fails.
 */

import type { BikeSurfaceProfile } from '../types/graph';

export const BIKE_ROUTING_PROFILES: Record<
  BikeSurfaceProfile,
  { id: BikeSurfaceProfile; label: string; shortLabel: string; brouter: string }
> = {
  trekking: { id: 'trekking', label: 'Trekking / Allround', shortLabel: 'Trekking', brouter: 'trekking' },
  gravel: { id: 'gravel', label: 'Gravel / Forstweg', shortLabel: 'Gravel', brouter: 'mtb' },
  fastbike: { id: 'fastbike', label: 'Rennrad / Asphalt', shortLabel: 'Rennrad', brouter: 'fastbike' },
  safety: { id: 'safety', label: 'Ruhige Radwege', shortLabel: 'Ruhig', brouter: 'safety' },
};

export function mapBikeProfileToBrouter(profile: BikeSurfaceProfile = 'trekking'): string {
  return BIKE_ROUTING_PROFILES[profile]?.brouter || 'trekking';
}

export interface AlpineWalkTailSplit {
  bikeCoordinates: [number, number][];
  bikeDistanceKm: number;
  bikeElevationGainM: number;
  bikeDurationMin: number;
  walkCoordinates: [number, number][];
  walkDistanceKm: number;
  walkElevationGainM: number;
  walkDurationMin: number;
}

export interface OsmRouteSegmentResult {
  coordinates: [number, number][];
  distanceKm: number;
  elevationGainM: number;
  durationMin: number;
  provider: 'brouter' | 'osrm-openmeteo';
  /** Present when the final approach is too steep (>=15% sustained) or off-road for cycling */
  walkTail?: AlpineWalkTailSplit;
}

function approxDistKm(a: [number, number], b: [number, number]): number {
  const dLat = (b[1] - a[1]) * 111.32;
  const dLng = (b[0] - a[0]) * 111.32 * Math.cos(((a[1] + b[1]) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

function detectAlpineWalkTail(
  rawCoords: number[][],
  target: [number, number],
  totalDistKm: number,
  totalGainM: number,
  totalDurMin: number
): AlpineWalkTailSplit | undefined {
  if (rawCoords.length < 6 || totalDistKm < 0.8) return undefined;

  const lastPt: [number, number] = [Number(rawCoords[rawCoords.length - 1][0]), Number(rawCoords[rawCoords.length - 1][1])];
  const offRoadGapKm = approxDistKm(lastPt, target);

  // Scan backwards from the end to find a sustained steep alpine climb (>= 15% average grade)
  let splitIdx = rawCoords.length - 1;
  let steepDistKm = 0;
  let steepGainM = 0;
  let windowDistKm = 0;
  let windowGainM = 0;

  for (let i = rawCoords.length - 1; i >= 1; i -= 1) {
    const p1 = rawCoords[i - 1];
    const p2 = rawCoords[i];
    const segKm = approxDistKm([Number(p1[0]), Number(p1[1])], [Number(p2[0]), Number(p2[1])]);
    const e1 = Number(p1[2]);
    const e2 = Number(p2[2]);
    const segGain = Number.isFinite(e1) && Number.isFinite(e2) ? e2 - e1 : 0;

    windowDistKm += segKm;
    windowGainM += segGain;

    if (windowDistKm >= 0.25) {
      const grade = windowGainM / (windowDistKm * 1000);
      if (grade >= 0.15) {
        splitIdx = i - 1;
        steepDistKm += windowDistKm;
        steepGainM += Math.max(0, windowGainM);
        windowDistKm = 0;
        windowGainM = 0;
      } else {
        break;
      }
    }
  }

  const hasSteepTail = steepDistKm >= 0.35 && splitIdx >= 2 && splitIdx < rawCoords.length - 2;
  const hasOffRoadTail = offRoadGapKm >= 0.18;

  if (!hasSteepTail && !hasOffRoadTail) return undefined;

  const cutIdx = hasSteepTail ? splitIdx : rawCoords.length - 1;
  const bikeRaw = rawCoords.slice(0, cutIdx + 1);
  if (bikeRaw.length < 2) return undefined;

  const bikeCoordinates: [number, number][] = bikeRaw.map((pt) => [Number(pt[0]), Number(pt[1])]);
  const walkRaw = rawCoords.slice(cutIdx);
  const walkCoordinates: [number, number][] = walkRaw.map((pt) => [Number(pt[0]), Number(pt[1])]);
  if (hasOffRoadTail) {
    walkCoordinates.push(target);
  }

  const walkDistanceKm = Number(
    Math.max(0.2, (hasSteepTail ? steepDistKm : 0) + (hasOffRoadTail ? offRoadGapKm * 1.25 : 0)).toFixed(1)
  );
  const bikeDistanceKm = Number(Math.max(0.3, totalDistKm - (hasSteepTail ? steepDistKm : 0)).toFixed(1));
  const walkElevationGainM = Math.max(0, Math.round(steepGainM));
  const bikeElevationGainM = Math.max(0, totalGainM - walkElevationGainM);

  // Alpine hiking speed (~3.8 km/h + 1 min per 8m climb)
  const walkDurationMin = Math.max(
    4,
    Math.round((walkDistanceKm / 3.8) * 60 + walkElevationGainM / 8)
  );
  const proportionalBikeMin = Math.round(totalDurMin * (bikeDistanceKm / Math.max(0.5, totalDistKm)));
  const realisticClimbMin = Math.round((bikeDistanceKm / 13.5) * 60 + bikeElevationGainM / 11);
  const bikeDurationMin = Math.max(4, Math.min(proportionalBikeMin, realisticClimbMin));

  return {
    bikeCoordinates,
    bikeDistanceKm,
    bikeElevationGainM,
    bikeDurationMin,
    walkCoordinates,
    walkDistanceKm,
    walkElevationGainM,
    walkDurationMin,
  };
}

function sampleIndices(length: number, maxPoints: number): number[] {
  if (length <= maxPoints) {
    return Array.from({ length }, (_, i) => i);
  }
  const indices: number[] = [];
  for (let i = 0; i < maxPoints; i++) {
    indices.push(Math.round((i * (length - 1)) / (maxPoints - 1)));
  }
  return Array.from(new Set(indices));
}

async function estimateElevationGainOpenMeteo(
  coords: [number, number][]
): Promise<number> {
  if (coords.length < 2) return 0;
  try {
    // Open-Meteo supports up to 100 coordinates per GET call
    const idx = sampleIndices(coords.length, 60);
    const sampled = idx.map((i) => coords[i]);
    const lats = sampled.map((c) => c[1].toFixed(5)).join(',');
    const lngs = sampled.map((c) => c[0].toFixed(5)).join(',');
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return 0;
    const data = await res.json();
    const elevs: number[] = Array.isArray(data?.elevation) ? data.elevation : [];
    if (elevs.length < 2) return 0;

    // Slight smoothing & 3m threshold to filter DEM micro-jitter
    let gain = 0;
    let prev = Number(elevs[0]) || 0;
    for (let i = 1; i < elevs.length; i++) {
      const curr = Number(elevs[i]) || prev;
      const diff = curr - prev;
      if (diff >= 3) {
        gain += diff;
        prev = curr;
      } else if (diff <= -3) {
        prev = curr;
      }
    }
    return Math.round(gain);
  } catch {
    return 0;
  }
}

async function queryBrouter(
  from: [number, number],
  to: [number, number],
  brouterProfile: string
): Promise<OsmRouteSegmentResult | null> {
  const url = `https://brouter.de/brouter?lonlats=${from[0]},${from[1]}|${to[0]},${to[1]}&profile=${encodeURIComponent(brouterProfile)}&alternativeidx=0&format=geojson`;
  const res = await fetch(url, { signal: AbortSignal.timeout(16000) });
  if (!res.ok) return null;

  const geojson = await res.json();
  const feature = geojson?.features?.[0];
  const rawCoords = feature?.geometry?.coordinates;
  const props = feature?.properties || {};
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) return null;

  const coordinates: [number, number][] = rawCoords.map((pt: number[]) => [
    Number(pt[0]),
    Number(pt[1]),
  ]);
  const distanceKm = Number(((Number(props['track-length']) || 0) / 1000).toFixed(1));
  const elevationGainM = Math.max(0, Math.round(Number(props['filtered ascend']) || 0));
  const totalSec = Number(props['total-time']) || 0;
  const durationMin = Math.max(
    4,
    totalSec > 0 ? Math.round(totalSec / 60) : Math.round((distanceKm / 16) * 60)
  );

  const walkTail =
    brouterProfile !== 'shortest'
      ? detectAlpineWalkTail(rawCoords, to, distanceKm, elevationGainM, durationMin)
      : undefined;

  return {
    coordinates,
    distanceKm,
    elevationGainM,
    durationMin,
    provider: 'brouter',
    walkTail,
  };
}

async function queryOsrmFallback(
  from: [number, number],
  to: [number, number],
  mode: 'bike' | 'walk'
): Promise<OsmRouteSegmentResult | null> {
  const service = mode === 'walk' ? 'routed-foot' : 'routed-bike';
  const url = `https://routing.openstreetmap.de/${service}/route/v1/driving/${from[0]},${from[1]};${to[0]},${to[1]}?overview=full&geometries=geojson`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) return null;

  const data = await res.json();
  const route = data?.routes?.[0];
  const rawCoords = route?.geometry?.coordinates;
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) return null;

  const coordinates: [number, number][] = rawCoords.map((pt: number[]) => [
    Number(pt[0]),
    Number(pt[1]),
  ]);
  const distanceKm = Number(((Number(route.distance) || 0) / 1000).toFixed(1));
  const elevationGainM = await estimateElevationGainOpenMeteo(coordinates);
  const baseSpeedKmh = mode === 'walk' ? 4.6 : 16.5;
  const climbPenaltyMin = Math.round((elevationGainM / 100) * (mode === 'walk' ? 12 : 5));
  const durationMin = Math.max(
    4,
    Math.round((distanceKm / baseSpeedKmh) * 60 + climbPenaltyMin)
  );

  return {
    coordinates,
    distanceKm,
    elevationGainM,
    durationMin,
    provider: 'osrm-openmeteo',
  };
}

export async function fetchResilientOsmRoute(
  from: [number, number],
  to: [number, number],
  mode: 'bike' | 'walk' = 'bike',
  brouterProfileOverride?: string
): Promise<OsmRouteSegmentResult | null> {
  const brouterProfile =
    brouterProfileOverride || (mode === 'walk' ? 'shortest' : 'trekking');

  try {
    const brouter = await queryBrouter(from, to, brouterProfile);
    if (brouter) return brouter;
  } catch {
    // Fall through to OSRM + Open-Meteo
  }

  try {
    const osrm = await queryOsrmFallback(from, to, mode);
    if (osrm) return osrm;
  } catch {
    // Both failed
  }

  return null;
}
