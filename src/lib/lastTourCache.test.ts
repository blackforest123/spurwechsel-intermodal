import { describe, expect, it } from 'vitest';
import type { ComputedRoute, KnowledgeNode, RouteEndpoint } from '../types/graph';
import {
  LAST_TOUR_CACHE_KEY,
  LAST_TOUR_TTL_MS,
  clearLastTourSnapshot,
  formatSnapshotTimestampDe,
  loadLastTourSnapshot,
  saveLastTourSnapshot,
  type StorageLike,
} from './lastTourCache';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

const fromEp: RouteEndpoint = {
  kind: 'node',
  id: 'freiburg-hbf',
  name: 'Freiburg (Breisgau) Hbf',
  shortName: 'Freiburg Hbf',
  subtitle: 'DE',
  country: 'DE',
  coordinates: [7.8414, 47.9977],
  nodeId: 'freiburg-hbf',
};

const toEp: RouteEndpoint = {
  kind: 'node',
  id: 'basel-sbb',
  name: 'Basel SBB',
  shortName: 'Basel SBB',
  subtitle: 'CH',
  country: 'CH',
  coordinates: [7.5895, 47.5474],
  nodeId: 'basel-sbb',
};

const sampleNodeMap = new Map<string, KnowledgeNode>([
  [
    'basel-sbb',
    {
      id: 'basel-sbb',
      type: 'hub',
      is_core_hub: true,
      name: 'Basel SBB',
      short_name: 'Basel SBB',
      region_label: 'CH',
      country: 'CH',
      coordinates: [7.5895, 47.5474],
      elevation_m: 277,
      available_modes: ['rail', 'bike'],
      accessibility_notes: 'Passerelle mit Aufzügen',
      elevator_status: 'operational',
      elevator_notes: 'Aufzug aktiv',
      bike_transfer_rating: 4.5,
      recommended_transfer_min: { walk: 6, bike: 10, accessible: 12 },
      bike_infrastructure: ['Velostation'],
      community_notes: [],
      last_verified_at: '2026-12-01',
      placeholders: { community_feedback_count: 0, linked_accommodations: [], linked_events: [] },
    },
  ],
]);

const sampleRoute: ComputedRoute = {
  id: 'snap-route-1',
  label: 'Freiburg → Basel SBB',
  subtitle: 'RE7',
  legs: [
    {
      edgeId: 're7-1',
      fromNodeId: 'freiburg-hbf',
      toNodeId: 'basel-sbb',
      mode: 'rail',
      lineName: 'RE7',
      operator: 'DB Regio',
      durationMin: 48,
      distanceKm: 62,
      elevationGainM: 0,
      departTime: '09:10',
      arriveTime: '09:58',
      bikeCarriage: { allowed: true, rating: 'good', cost: 'Kostenlos', notes: 'Mehrzweck' },
      accessibility: 'Niederflur',
      bookingProvider: 'db',
      geometry: [
        [7.8414, 47.9977],
        [7.5895, 47.5474],
      ],
      transferBefore: {
        hubId: 'basel-sbb',
        hubName: 'Basel SBB',
        bufferMin: 12,
        elevatorStatus: 'operational',
        elevatorNotes: 'Aufzug frei',
        bikeRating: 4.5,
      },
    },
  ],
  totalDurationMin: 48,
  totalDistanceKm: 62,
  totalElevationGainM: 0,
  transferCount: 1,
  bikeDistanceKm: 0,
  railDistanceKm: 62,
  busDistanceKm: 0,
  walkDistanceKm: 0,
  departTime: '09:10',
  arriveTime: '09:58',
  co2TripKg: 1.9,
  co2CarKg: 10.2,
  co2SavedKg: 8.3,
  crossBorder: true,
  countries: ['DE', 'CH'],
  bikeFriendlyScore: 'hoch',
  warnings: [],
};

describe('lastTourCache (modum:last-tour:v1)', () => {
  it('saves and loads snapshot with GPX XML and hub hints under modum:last-tour:v1', () => {
    const storage = createMemoryStorage();
    const now = new Date('2027-01-02T08:15:00').getTime();

    const saveRes = saveLastTourSnapshot(
      {
        route: sampleRoute,
        nodeMap: sampleNodeMap,
        from: fromEp,
        to: toEp,
        travelDate: '2027-01-02',
        departureTime: '09:10',
      },
      now,
      storage
    );

    expect(saveRes).toEqual({ ok: true, compacted: false });
    expect(storage.store.has(LAST_TOUR_CACHE_KEY)).toBe(true);

    const loaded = loadLastTourSnapshot(now + 1000, storage);
    expect(loaded).not.toBeNull();
    expect(loaded!.route.id).toBe('snap-route-1');
    expect(loaded!.gpxXml).toContain('<gpx');
    expect(loaded!.hubHints).toHaveLength(1);
    expect(loaded!.hubHints[0].hubName).toBe('Basel SBB');
    expect(loaded!.hubHints[0].accessibilityNotes).toBe('Passerelle mit Aufzügen');
    expect(formatSnapshotTimestampDe(now)).toContain('02.01.2027');
  });

  it('expires and clears snapshot after 14-day TTL', () => {
    const storage = createMemoryStorage();
    const t0 = 1_800_000_000_000;

    saveLastTourSnapshot(
      { route: sampleRoute, nodeMap: sampleNodeMap, from: fromEp, to: toEp, travelDate: '2027-01-02', departureTime: '09:10' },
      t0,
      storage
    );

    expect(loadLastTourSnapshot(t0 + LAST_TOUR_TTL_MS - 1000, storage)).not.toBeNull();
    expect(loadLastTourSnapshot(t0 + LAST_TOUR_TTL_MS + 1000, storage)).toBeNull();
    expect(storage.store.has(LAST_TOUR_CACHE_KEY)).toBe(false);
  });

  it('handles QuotaExceededError gracefully without throwing or deleting the prior valid snapshot', () => {
    const storage = createMemoryStorage();
    const t0 = 1_800_000_000_000;

    saveLastTourSnapshot(
      { route: sampleRoute, nodeMap: sampleNodeMap, from: fromEp, to: toEp, travelDate: '2027-01-02', departureTime: '09:10' },
      t0,
      storage
    );
    const priorRaw = storage.store.get(LAST_TOUR_CACHE_KEY);

    const quotaStorage: StorageLike = {
      getItem: (k) => storage.getItem(k),
      removeItem: (k) => storage.removeItem(k),
      setItem: () => {
        const err = new Error('Storage full');
        err.name = 'QuotaExceededError';
        throw err;
      },
    };

    const res = saveLastTourSnapshot(
      {
        route: { ...sampleRoute, id: 'new-huge-route' },
        nodeMap: sampleNodeMap,
        from: fromEp,
        to: toEp,
        travelDate: '2027-01-03',
        departureTime: '10:00',
      },
      t0 + 60_000,
      quotaStorage
    );

    expect(res).toEqual({ ok: false, quotaExceeded: true });
    expect(storage.store.get(LAST_TOUR_CACHE_KEY)).toBe(priorRaw);
  });

  it('does not overwrite an existing valid snapshot when saving an empty/invalid route', () => {
    const storage = createMemoryStorage();
    const t0 = 1_800_000_000_000;

    saveLastTourSnapshot(
      { route: sampleRoute, nodeMap: sampleNodeMap, from: fromEp, to: toEp, travelDate: '2027-01-02', departureTime: '09:10' },
      t0,
      storage
    );

    const badSave = saveLastTourSnapshot(
      {
        route: { ...sampleRoute, legs: [] },
        nodeMap: sampleNodeMap,
        from: fromEp,
        to: toEp,
        travelDate: '2027-01-02',
        departureTime: '09:10',
      },
      t0 + 5000,
      storage
    );

    expect(badSave.ok).toBe(false);
    expect(loadLastTourSnapshot(t0 + 5000, storage)?.route.id).toBe('snap-route-1');

    clearLastTourSnapshot(storage);
    expect(loadLastTourSnapshot(t0 + 5000, storage)).toBeNull();
  });
});
