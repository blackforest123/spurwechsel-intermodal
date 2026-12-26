import { describe, expect, it, vi } from 'vitest';
import type { ComputedRoute, KnowledgeNode, RouteEndpoint, RouteLeg } from '../types/graph';
import { getBookingLinks } from './exporters';
import {
  buildEarlyExitScenicBikeRoute,
  type EarlyExitStopCandidate,
} from './freeRouting';
import { VEHICLE_SPECS, rankRoutesByBikeShare } from './personalProfile';

// Mock OSM/BRouter network calls so buildEarlyExitScenicBikeRoute is deterministic and offline-safe
vi.mock('./osmBikeRouting', () => ({
  mapBikeProfileToBrouter: vi.fn((p: string = 'trekking') => p),
  fetchResilientOsmRoute: vi.fn(
    async (
      from: [number, number],
      to: [number, number],
      mode: 'bike' | 'walk'
    ) => ({
      coordinates: [from, to] as [number, number][],
      distanceKm: mode === 'bike' ? 41.8 : 1.2,
      durationMin: mode === 'bike' ? 165 : 15,
      elevationGainM: mode === 'bike' ? 620 : 10,
      provider: 'brouter' as const,
    })
  ),
}));

function makeLeg(overrides: Partial<RouteLeg> = {}): RouteLeg {
  return {
    edgeId: overrides.edgeId ?? 'leg-1',
    fromNodeId: overrides.fromNodeId ?? 'node-a',
    toNodeId: overrides.toNodeId ?? 'node-b',
    mode: overrides.mode ?? 'rail',
    lineName: overrides.lineName ?? 'RE7',
    operator: overrides.operator ?? 'DB Regio',
    durationMin: overrides.durationMin ?? 60,
    distanceKm: overrides.distanceKm ?? 80,
    elevationGainM: overrides.elevationGainM ?? 0,
    geometry: overrides.geometry ?? [
      [7.8414, 47.9977],
      [8.0752, 48.6311],
    ],
    departTime: overrides.departTime ?? '10:00',
    arriveTime: overrides.arriveTime ?? '11:00',
    bookingProvider: overrides.bookingProvider ?? 'db',
    accessibility: overrides.accessibility ?? 'Niederflur',
    bikeCarriage: overrides.bikeCarriage ?? {
      allowed: true,
      rating: 'good',
      cost: 'Kostenlos ab 9 Uhr',
      notes: 'Mehrzweckabteil',
    },
    ...overrides,
  };
}

function makeRoute(overrides: Partial<ComputedRoute> = {}): ComputedRoute {
  return {
    id: overrides.id ?? 'route-1',
    label: overrides.label ?? 'Testroute',
    subtitle: overrides.subtitle ?? 'Zusammenfassung',
    legs: overrides.legs ?? [makeLeg()],
    totalDurationMin: overrides.totalDurationMin ?? 120,
    totalDistanceKm: overrides.totalDistanceKm ?? 100,
    bikeDistanceKm: overrides.bikeDistanceKm ?? 0,
    walkDistanceKm: overrides.walkDistanceKm ?? 0,
    railDistanceKm: overrides.railDistanceKm ?? 100,
    busDistanceKm: overrides.busDistanceKm ?? 0,
    totalElevationGainM: overrides.totalElevationGainM ?? 0,
    transferCount: overrides.transferCount ?? 0,
    departTime: overrides.departTime ?? '10:00',
    arriveTime: overrides.arriveTime ?? '12:00',
    co2TripKg: overrides.co2TripKg ?? 3.2,
    co2CarKg: overrides.co2CarKg ?? 16.5,
    co2SavedKg: overrides.co2SavedKg ?? 13.3,
    crossBorder: overrides.crossBorder ?? false,
    countries: overrides.countries ?? ['DE'],
    bikeFriendlyScore: overrides.bikeFriendlyScore ?? 'hoch',
    warnings: overrides.warnings ?? [],
    ...overrides,
  };
}

describe('buildEarlyExitScenicBikeRoute', () => {
  it('Freiburg -> Tonbach: picks Achern Bahnhof on RE7 over Forbach after Rastatt loop', async () => {
    const toTonbach: RouteEndpoint = {
      kind: 'custom',
      id: 'tonbach',
      name: 'Tonbach',
      shortName: 'Tonbach',
      subtitle: 'Baiersbronn (DE)',
      coordinates: [8.3568, 48.5326],
      country: 'DE',
    };
    const liveBase = makeRoute({
      id: 'live-freiburg-tonbach',
      legs: [
        makeLeg({
          edgeId: 're7',
          mode: 'rail',
          lineName: 'RE7',
          departTime: '10:04',
          arriveTime: '11:28',
          geometry: [
            [7.8414, 47.9977], // Freiburg Hbf
            [7.9436, 48.4765], // Offenburg
            [8.0752, 48.6311], // Achern
            [8.2219, 48.8567], // Rastatt
          ],
        }),
        makeLeg({
          edgeId: 're40',
          mode: 'rail',
          lineName: 'RE40',
          departTime: '11:36',
          arriveTime: '12:25',
          geometry: [
            [8.2219, 48.8567], // Rastatt
            [8.3586, 48.6819], // Forbach
            [8.3742, 48.5067], // Baiersbronn
          ],
        }),
      ],
    });
    const earlyStops: EarlyExitStopCandidate[] = [
      {
        legIndex: 0,
        name: 'Achern Bahnhof',
        lat: 48.6311,
        lon: 8.0752,
        arrivalIso: '2026-12-27T10:11:00Z',
      },
      {
        legIndex: 1,
        name: 'Forbach (Schwarzwald)',
        lat: 48.6819,
        lon: 8.3586,
        arrivalIso: '2026-12-27T10:55:00Z',
      },
    ];

    const route = await buildEarlyExitScenicBikeRoute(liveBase, earlyStops, toTonbach, 'trekking');
    expect(route).not.toBeNull();
    expect(route!.legs[0].toLabelOverride).toBe('Achern Bahnhof');
    expect(route!.legs[1].mode).toBe('bike');
    expect(route!.bikeDistanceKm).toBeCloseTo(41.8, 1);
  });

  it('Tonbach -> Schluchsee: prefers Freiburg Hauptbahnhof over nearby suburban Denzlingen', async () => {
    const toSchluchsee: RouteEndpoint = {
      kind: 'custom',
      id: 'schluchsee-aha',
      name: 'Schluchsee Aha',
      shortName: 'Schluchsee',
      subtitle: 'Hochschwarzwald (DE)',
      coordinates: [8.1445, 47.8266],
      country: 'DE',
    };
    const liveBase = makeRoute({
      id: 'live-tonbach-schluchsee',
      legs: [
        makeLeg({
          edgeId: 're7-south',
          mode: 'rail',
          lineName: 'RE7',
          departTime: '10:00',
          arriveTime: '11:30',
          geometry: [
            [8.0752, 48.6311], // Achern
            [7.9436, 48.4765], // Offenburg
            [7.8819, 48.0679], // Denzlingen
            [7.8414, 47.9977], // Freiburg Hauptbahnhof
          ],
        }),
        makeLeg({
          edgeId: 's1-east',
          mode: 'sbahn',
          lineName: 'S1',
          departTime: '11:40',
          arriveTime: '12:35',
          geometry: [
            [7.8414, 47.9977],
            [8.1518, 47.9016], // Titisee
          ],
        }),
      ],
    });
    const earlyStops: EarlyExitStopCandidate[] = [
      {
        legIndex: 0,
        name: 'Denzlingen',
        lat: 48.0679,
        lon: 7.8819,
        arrivalIso: '2026-12-27T10:20:00Z',
      },
      {
        legIndex: 0,
        name: 'Freiburg Hauptbahnhof',
        lat: 47.9977,
        lon: 7.8414,
        arrivalIso: '2026-12-27T10:28:00Z',
      },
    ];

    const route = await buildEarlyExitScenicBikeRoute(liveBase, earlyStops, toSchluchsee, 'trekking');
    expect(route).not.toBeNull();
    expect(route!.legs[0].toLabelOverride).toBe('Freiburg Hauptbahnhof');
    expect(route!.legs[1].mode).toBe('bike');
  });

  it('returns null when no intermediate stop lies within 12–65 km crow-flies', async () => {
    const toTarget: RouteEndpoint = {
      kind: 'custom',
      id: 'target',
      name: 'Zielort',
      shortName: 'Zielort',
      subtitle: 'Test (DE)',
      coordinates: [8.0752, 48.6311],
      country: 'DE',
    };
    const liveBase = makeRoute({
      legs: [makeLeg({ geometry: [[7.8414, 47.9977], [8.0752, 48.6311]] })],
    });
    const earlyStops: EarlyExitStopCandidate[] = [
      // Too close (< 12 km)
      { legIndex: 0, name: 'Nahhalt', lat: 48.635, lon: 8.08 },
      // Too far (> 65 km)
      { legIndex: 0, name: 'Fernhalt', lat: 47.55, lon: 7.59 },
    ];

    const route = await buildEarlyExitScenicBikeRoute(liveBase, earlyStops, toTarget, 'trekking');
    expect(route).toBeNull();
  });
});

describe('rankRoutesByBikeShare', () => {
  it('balanced: ranks fast direct rail ahead of extreme detour via Colmar/Basel/Zürich', () => {
    const directRail = makeRoute({
      id: 'direct-rail',
      totalDurationMin: 159,
      totalDistanceKm: 156,
      railDistanceKm: 156,
      bikeDistanceKm: 0,
      transferCount: 1,
    });
    const detour = makeRoute({
      id: 'zurich-detour',
      totalDurationMin: 300,
      totalDistanceKm: 275,
      railDistanceKm: 253,
      bikeDistanceKm: 22,
      transferCount: 4,
    });

    const ranked = rankRoutesByBikeShare([detour, directRail], 'balanced');
    expect(ranked[0].id).toBe('direct-rail');
  });

  it('last_mile: favors rail + short bike leg (<= 16 km) over direct bike-only route', () => {
    const directBike = makeRoute({
      id: 'direct-bike',
      totalDurationMin: 190,
      totalDistanceKm: 48,
      railDistanceKm: 0,
      bikeDistanceKm: 48,
      transferCount: 0,
    });
    const lastMile = makeRoute({
      id: 'rail-last-mile',
      totalDurationMin: 115,
      totalDistanceKm: 52,
      railDistanceKm: 44,
      bikeDistanceKm: 8,
      transferCount: 1,
    });

    const ranked = rankRoutesByBikeShare([directBike, lastMile], 'last_mile');
    expect(ranked[0].id).toBe('rail-last-mile');
  });

  it('high: favors intermodal rail + ~45 km bike leg over pure rail when duration is reasonable', () => {
    const railOnly = makeRoute({
      id: 'rail-only',
      totalDurationMin: 150,
      totalDistanceKm: 140,
      railDistanceKm: 140,
      bikeDistanceKm: 0,
      transferCount: 2,
    });
    const scenicBike = makeRoute({
      id: 'rail-plus-bike',
      totalDurationMin: 195,
      totalDistanceKm: 120,
      railDistanceKm: 75,
      bikeDistanceKm: 45,
      transferCount: 1,
    });

    const ranked = rankRoutesByBikeShare([railOnly, scenicBike], 'high');
    expect(ranked[0].id).toBe('rail-plus-bike');
  });

  it('extraScoreOffset: user favorite bonus (-55) lifts an alternative to #1', () => {
    const faster = makeRoute({
      id: 'faster',
      totalDurationMin: 100,
      totalDistanceKm: 90,
      railDistanceKm: 90,
      bikeDistanceKm: 0,
    });
    const favorite = makeRoute({
      id: 'favorite',
      totalDurationMin: 115,
      totalDistanceKm: 95,
      railDistanceKm: 85,
      bikeDistanceKm: 10,
    });

    const ranked = rankRoutesByBikeShare(
      [faster, favorite],
      'balanced',
      (r) => (r.id === 'favorite' ? -55 : 0)
    );
    expect(ranked[0].id).toBe('favorite');
  });
});

describe('Bus filter for Cargo / E-Bike / non-folding bikes', () => {
  const applyBusFilter = (
    routes: ComputedRoute[],
    vehicleType: keyof typeof VEHICLE_SPECS
  ): ComputedRoute[] => {
    if (VEHICLE_SPECS[vehicleType].handLuggageFree) return routes;
    const busFree = routes.filter(
      (r) => !r.legs.some((l) => l.mode === 'bus' && !l.bikeCarriage?.allowed)
    );
    return busFree.length > 0 ? busFree : routes;
  };

  it('VEHICLE_SPECS marks only folding_handluggage as handLuggageFree', () => {
    expect(VEHICLE_SPECS.folding_handluggage.handLuggageFree).toBe(true);
    expect(VEHICLE_SPECS.compact_cargo_185.handLuggageFree).toBe(false);
    expect(VEHICLE_SPECS.ebike.handLuggageFree).toBe(false);
    expect(VEHICLE_SPECS.standard_bike.handLuggageFree).toBe(false);
    expect(VEHICLE_SPECS.long_bike_199.handLuggageFree).toBe(false);
  });

  it('filters out unverified bus leg for compact_cargo_185 and standard_bike when bus-free route exists', () => {
    const withUnverifiedBus = makeRoute({
      id: 'bus-route',
      busDistanceKm: 20,
      legs: [
        makeLeg({
          mode: 'bus',
          bikeCarriage: { allowed: false, rating: 'restricted', cost: 'Nein', notes: 'Kein Rad' },
        }),
      ],
    });
    const railOnly = makeRoute({ id: 'rail-route', legs: [makeLeg({ mode: 'rail' })] });

    expect(applyBusFilter([withUnverifiedBus, railOnly], 'compact_cargo_185').map((r) => r.id)).toEqual([
      'rail-route',
    ]);
    expect(applyBusFilter([withUnverifiedBus, railOnly], 'standard_bike').map((r) => r.id)).toEqual([
      'rail-route',
    ]);
    // Folding bike keeps both routes
    expect(applyBusFilter([withUnverifiedBus, railOnly], 'folding_handluggage')).toHaveLength(2);
  });

  it('keeps bus route when bikeCarriage.allowed is true or when no bus-free alternative exists', () => {
    const verifiedBus = makeRoute({
      id: 'verified-bus',
      busDistanceKm: 25,
      legs: [
        makeLeg({
          mode: 'bus',
          bikeCarriage: { allowed: true, rating: 'good', cost: 'Radträger', notes: 'Mit Reservierung' },
        }),
      ],
    });
    const unverifiedOnly = makeRoute({
      id: 'unverified-only',
      busDistanceKm: 18,
      legs: [
        makeLeg({
          mode: 'bus',
          bikeCarriage: { allowed: false, rating: 'restricted', cost: 'Nein', notes: 'Kein Rad' },
        }),
      ],
    });

    expect(applyBusFilter([verifiedBus], 'ebike').map((r) => r.id)).toEqual(['verified-bus']);
    expect(applyBusFilter([unverifiedOnly], 'compact_cargo_185').map((r) => r.id)).toEqual([
      'unverified-only',
    ]);
  });
});

describe('DB and SBB deep-link generation (exporters.ts)', () => {
  const emptyNodeMap = new Map<string, KnowledgeNode>();

  it('DB / bahn.de link includes soid, zoid, hd and fm=true when includeBike=true', () => {
    const route = makeRoute({
      countries: ['DE', 'AT'],
      legs: [makeLeg({ bookingProvider: 'db', departTime: '09:15' })],
    });
    const links = getBookingLinks(route, emptyNodeMap, '2026-12-27', '09:00', true, {
      from: { name: 'Freiburg (Breisgau) Hbf', dbId: '8000107', source: 'index' },
      to: { name: 'Bludenz', dbId: '8100067', source: 'index' },
      transitDepartTime: '09:15',
    });

    const db = links.find((l) => l.provider === 'Deutsche Bahn');
    expect(db).toBeDefined();
    expect(db!.prefilled).toBe(true);
    expect(db!.url).toContain('https://www.bahn.de/buchung/fahrplan/suche#');
    expect(db!.url).toContain('L%3D8000107%40');
    expect(db!.url).toContain('L%3D8100067%40');
    expect(db!.url).toContain('hd=2026-12-27T09%3A15%3A00');
    expect(db!.url).toContain('fm=true');
  });

  it('DB / bahn.de sets fm=false when includeBike=false and falls back without station IDs', () => {
    const route = makeRoute({
      countries: ['DE'],
      legs: [makeLeg({ bookingProvider: 'db', departTime: '08:30' })],
    });
    const linksNoBike = getBookingLinks(route, emptyNodeMap, '2026-12-27', '08:00', false, {
      from: { name: 'Freiburg Hbf', dbId: '8000107', source: 'index' },
      to: { name: 'Offenburg', dbId: '8000290', source: 'index' },
      transitDepartTime: '08:30',
    });
    expect(linksNoBike.find((l) => l.provider === 'Deutsche Bahn')?.url).toContain('fm=false');

    const linksNoIds = getBookingLinks(route, emptyNodeMap, '2026-12-27', '08:00', true, {
      from: { name: 'Unbekannt A', source: 'index' },
      to: { name: 'Unbekannt B', source: 'index' },
    });
    const fallbackDb = linksNoIds.find((l) => l.provider === 'Deutsche Bahn');
    expect(fallbackDb?.url).toBe('https://www.bahn.de/');
    expect(fallbackDb?.prefilled).toBe(false);
  });

  it('SBB.ch link uses verified 2026 stops=<From>_I<id>~<To>_I<id>&day=&time=&moment=dep format', () => {
    const route = makeRoute({
      countries: ['DE', 'CH'],
      legs: [makeLeg({ bookingProvider: 'sbb', departTime: '14:22' })],
    });
    const links = getBookingLinks(route, emptyNodeMap, '2026-12-27', '14:00', true, {
      from: { name: 'Basel SBB', sbbId: '8500010', source: 'index' },
      to: { name: 'Grindelwald', sbbId: '8507380', source: 'index' },
      transitDepartTime: '14:22',
    });

    const sbb = links.find((l) => l.provider === 'SBB CFF FFS');
    expect(sbb).toBeDefined();
    expect(sbb!.prefilled).toBe(true);
    const parsed = new URL(sbb!.url);
    expect(parsed.origin + parsed.pathname).toBe('https://www.sbb.ch/de');
    expect(parsed.searchParams.get('stops')).toBe('Basel SBB_I8500010~Grindelwald_I8507380');
    expect(parsed.searchParams.get('day')).toBe('2026-12-27');
    expect(parsed.searchParams.get('time')).toBe('14_22');
    expect(parsed.searchParams.get('moment')).toBe('dep');
  });

  it('ÖBB Scotty link uses modern webapp URL (prefilled: false)', () => {
    const route = makeRoute({
      countries: ['AT'],
      legs: [makeLeg({ bookingProvider: 'oebb', departTime: '11:05' })],
    });
    const links = getBookingLinks(route, emptyNodeMap, '2026-12-27', '11:00', true, {
      from: { name: 'Bludenz', dbId: '8100067', source: 'index' },
      to: { name: 'Innsbruck Hbf', dbId: '8100108', source: 'index' },
    });

    const oebb = links.find((l) => l.provider === 'ÖBB (AT)');
    expect(oebb).toBeDefined();
    expect(oebb!.prefilled).toBe(false);
    expect(oebb!.url).toBe('https://fahrplan.oebb.at/webapp/?language=de_DE#!P|TP!');
  });
});
