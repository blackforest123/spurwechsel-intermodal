import type { ComputedRoute, ElevatorStatus, KnowledgeNode, RouteEndpoint } from '../types/graph';
import { buildGpxString } from './exporters';

export const LAST_TOUR_CACHE_KEY = 'modum:last-tour:v1';
export const LAST_TOUR_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface LastTourHubHint {
  hubId: string;
  hubName: string;
  bufferMin: number;
  elevatorStatus: ElevatorStatus;
  elevatorNotes: string;
  bikeRating: number;
  accessibilityNotes?: string;
}

export interface LastTourSnapshot {
  schemaVersion: 1;
  savedAt: number;
  savedAtIso: string;
  travelDate: string;
  departureTime: string;
  from: RouteEndpoint;
  to: RouteEndpoint;
  route: ComputedRoute;
  gpxXml: string;
  hubHints: LastTourHubHint[];
}

export interface SaveLastTourResult {
  ok: boolean;
  quotaExceeded?: boolean;
  compacted?: boolean;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

function downsampleGeometry(
  coords: [number, number][],
  maxPoints: number
): [number, number][] {
  if (coords.length <= maxPoints) return coords;
  const result: [number, number][] = [coords[0]];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i += 1) {
    result.push(coords[Math.round(i * step)]);
  }
  result.push(coords[coords.length - 1]);
  return result;
}

function compactRouteForStorage(route: ComputedRoute, maxPointsPerLeg = 40): ComputedRoute {
  return {
    ...route,
    legs: route.legs.map((leg) => ({
      ...leg,
      geometry: downsampleGeometry(leg.geometry, maxPointsPerLeg),
    })),
  };
}

export function extractHubHints(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>
): LastTourHubHint[] {
  const hints: LastTourHubHint[] = [];
  const seen = new Set<string>();
  for (const leg of route.legs) {
    const t = leg.transferBefore;
    if (!t || seen.has(t.hubId)) continue;
    seen.add(t.hubId);
    const node = nodeMap.get(t.hubId);
    hints.push({
      hubId: t.hubId,
      hubName: t.hubName,
      bufferMin: t.bufferMin,
      elevatorStatus: t.elevatorStatus,
      elevatorNotes: t.elevatorNotes,
      bikeRating: t.bikeRating,
      accessibilityNotes: node?.accessibility_notes,
    });
  }
  return hints;
}

/**
 * Persists the last successful route including GPX string and transfer hub hints.
 * Never deletes or overwrites the previous valid snapshot on invalid input or QuotaExceededError.
 */
export function saveLastTourSnapshot(
  params: {
    route: ComputedRoute;
    nodeMap: Map<string, KnowledgeNode>;
    from: RouteEndpoint;
    to: RouteEndpoint;
    travelDate: string;
    departureTime: string;
    gpxXml?: string;
  },
  nowMs: number = Date.now(),
  storage: StorageLike | null = getDefaultStorage()
): SaveLastTourResult {
  const { route, nodeMap, from, to, travelDate, departureTime } = params;
  if (!storage || !route || !Array.isArray(route.legs) || route.legs.length === 0) {
    return { ok: false };
  }

  const hubHints = extractHubHints(route, nodeMap);
  const fullGpx = params.gpxXml ?? buildGpxString(route, nodeMap);
  const snapshot: LastTourSnapshot = {
    schemaVersion: 1,
    savedAt: nowMs,
    savedAtIso: new Date(nowMs).toISOString(),
    travelDate,
    departureTime,
    from,
    to,
    route,
    gpxXml: fullGpx,
    hubHints,
  };

  try {
    storage.setItem(LAST_TOUR_CACHE_KEY, JSON.stringify(snapshot));
    return { ok: true, compacted: false };
  } catch (err) {
    if (!isQuotaError(err)) {
      return { ok: false };
    }
    // Retry once with compacted geometry & GPX without ever removing the prior valid snapshot
    try {
      const compactedRoute = compactRouteForStorage(route, 40);
      const compactedSnapshot: LastTourSnapshot = {
        ...snapshot,
        route: compactedRoute,
        gpxXml: buildGpxString(compactedRoute, nodeMap),
      };
      storage.setItem(LAST_TOUR_CACHE_KEY, JSON.stringify(compactedSnapshot));
      return { ok: true, compacted: true };
    } catch {
      return { ok: false, quotaExceeded: true };
    }
  }
}

/**
 * Loads the cached tour snapshot if structurally valid and within the 14-day TTL.
 */
export function loadLastTourSnapshot(
  nowMs: number = Date.now(),
  storage: StorageLike | null = getDefaultStorage()
): LastTourSnapshot | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LAST_TOUR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastTourSnapshot>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      !parsed.from ||
      !parsed.to ||
      !parsed.route ||
      !Array.isArray(parsed.route.legs) ||
      parsed.route.legs.length === 0 ||
      typeof parsed.gpxXml !== 'string' ||
      !Array.isArray(parsed.hubHints)
    ) {
      return null;
    }

    if (nowMs - parsed.savedAt > LAST_TOUR_TTL_MS) {
      try {
        storage.removeItem(LAST_TOUR_CACHE_KEY);
      } catch {
        // ignore storage errors on cleanup
      }
      return null;
    }

    return parsed as LastTourSnapshot;
  } catch {
    return null;
  }
}

export function clearLastTourSnapshot(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(LAST_TOUR_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function formatSnapshotTimestampDe(savedAtMs: number): string {
  const d = new Date(savedAtMs);
  if (Number.isNaN(d.getTime())) return 'unbekannt';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy}, ${hh}:${min} Uhr`;
}
