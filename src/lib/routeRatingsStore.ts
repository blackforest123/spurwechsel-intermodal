import type { ComputedRoute } from '../types/graph';

export type RouteRatingValue = 'up' | 'down';

const STORAGE_KEY = 'spurwechsel_route_ratings_v1';

/**
 * Builds a stable corridor signature for a route that survives live departure-time changes
 * (strips platform suffixes like "(Gleis 7)" and groups by start, end, and transit line codes).
 */
export function getRouteSignature(route: ComputedRoute): string {
  const first = route.legs[0];
  const last = route.legs[route.legs.length - 1];
  const from = (first?.fromNodeId || first?.fromLabelOverride || 'start').toLowerCase().trim();
  const to = (last?.toNodeId || last?.toLabelOverride || 'end').toLowerCase().trim();

  const lineParts = route.legs
    .filter((l) => l.mode !== 'walk')
    .map((l) => {
      if (l.mode === 'bike') return 'bike';
      const cleaned = (l.lineName || '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      return `${l.mode}:${cleaned.split(' ').slice(0, 2).join(' ')}`;
    });

  return `${from}→${to}|${lineParts.join('>')}`;
}

export function loadRouteRatings(): Record<string, RouteRatingValue> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, RouteRatingValue>) : {};
  } catch {
    return {};
  }
}

export function saveRouteRatings(ratings: Record<string, RouteRatingValue>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ratings));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getRouteRating(
  ratings: Record<string, RouteRatingValue>,
  route: ComputedRoute
): RouteRatingValue | undefined {
  return ratings[getRouteSignature(route)];
}

export function toggleRouteRating(
  current: Record<string, RouteRatingValue>,
  route: ComputedRoute,
  value: RouteRatingValue
): Record<string, RouteRatingValue> {
  const sig = getRouteSignature(route);
  const next = { ...current };
  if (next[sig] === value) {
    delete next[sig];
  } else {
    next[sig] = value;
  }
  saveRouteRatings(next);
  return next;
}

/**
 * Score adjustment for `rankRoutesByBikeShare` (lower score = ranked higher).
 * - 'up' (gut funktionierende Route): strong boost (-55)
 * - 'down' (vermeiden): strong penalty (+120)
 */
export function getRouteRatingScoreOffset(
  ratings: Record<string, RouteRatingValue>,
  route: ComputedRoute
): number {
  const r = getRouteRating(ratings, route);
  if (r === 'up') return -55;
  if (r === 'down') return 120;
  return 0;
}
