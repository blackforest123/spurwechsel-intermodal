import { describe, expect, it, vi } from 'vitest';
import type { ComputedRoute, KnowledgeNode, RouteLeg } from '../types/graph';
import {
  buildBikeLegsGpxString,
  buildFilteredGpxString,
  buildGpxFile,
  buildGpxSharePayload,
  buildModumTripJson,
  buildShareableTripUrl,
  decodeTripFromHash,
  encodeTripToHash,
  getOsmAndDirectUrl,
  getOsmAndLegDirectUrl,
  getPerLegBookingHandoffs,
  parseGpxImport,
  parseIcsImport,
  parseModumTripJson,
  sanitizeGpxFilename,
  shareOrDownloadGpx,
  validateGpxForOsmAnd,
} from './exporters';
import { getDefaultPersonalProfile } from './personalProfile';

function makeNode(overrides: Partial<KnowledgeNode> = {}): KnowledgeNode {
  return {
    id: overrides.id ?? 'freiburg-hbf',
    type: overrides.type ?? 'hub',
    is_core_hub: true,
    name: overrides.name ?? 'Freiburg (Breisgau) Hbf',
    short_name: overrides.short_name ?? 'Freiburg Hbf',
    region_label: 'Südbaden',
    country: overrides.country ?? 'DE',
    coordinates: overrides.coordinates ?? [7.8414, 47.9977],
    elevation_m: 268,
    db_ibnr: overrides.db_ibnr,
    db_name: overrides.db_name,
    sbb_id: overrides.sbb_id,
    available_modes: ['rail', 'bike'],
    accessibility_notes: 'Aufzug vorhanden',
    elevator_status: 'operational',
    elevator_notes: 'Aufzug aktiv',
    bike_transfer_rating: 4.4,
    recommended_transfer_min: { walk: 5, bike: 8, accessible: 10 },
    bike_infrastructure: ['Radstation'],
    community_notes: [],
    last_verified_at: '2026-12-01',
    placeholders: {
      community_feedback_count: 0,
      linked_accommodations: [],
      linked_events: [],
    },
  };
}

function makeIntermodalRoute(): ComputedRoute {
  const legs: RouteLeg[] = [
    {
      edgeId: 'leg-rail-de-ch',
      fromNodeId: 'freiburg-hbf',
      toNodeId: 'basel-sbb',
      fromLabelOverride: 'Freiburg Hbf',
      toLabelOverride: 'Basel SBB',
      mode: 'rail',
      lineName: 'RE7',
      operator: 'DB Regio / bwegt',
      durationMin: 48,
      distanceKm: 62,
      elevationGainM: 0,
      departTime: '09:10',
      arriveTime: '09:58',
      bikeCarriage: {
        allowed: true,
        rating: 'good',
        cost: 'bwegt ab 9 Uhr frei',
        notes: 'Mehrzweckabteil',
      },
      accessibility: 'Niederflur',
      bookingProvider: 'db',
      geometry: [
        [7.8414, 47.9977],
        [7.5895, 47.5474],
      ],
    },
    {
      edgeId: 'leg-rail-fr',
      fromNodeId: 'basel-sbb',
      toNodeId: 'colmar',
      fromLabelOverride: 'Basel SBB',
      toLabelOverride: 'Colmar',
      mode: 'rail',
      lineName: 'TER 200',
      operator: 'SNCF Voyageurs',
      durationMin: 42,
      distanceKm: 66,
      elevationGainM: 0,
      departTime: '10:12',
      arriveTime: '10:54',
      bikeCarriage: {
        allowed: true,
        rating: 'excellent',
        cost: 'Velo kostenlos',
        notes: 'Großes Fahrradabteil',
      },
      accessibility: 'Rampen',
      bookingProvider: 'sncf',
      geometry: [
        [7.5895, 47.5474],
        [7.3585, 48.0794],
      ],
      transferBefore: {
        hubId: 'basel-sbb',
        hubName: 'Basel SBB',
        bufferMin: 14,
        elevatorStatus: 'operational',
        elevatorNotes: 'Aufzug Passerelle',
        bikeRating: 4.5,
      },
    },
    {
      edgeId: 'leg-bike-last',
      fromNodeId: 'colmar',
      toNodeId: 'eguisheim',
      fromLabelOverride: 'Colmar',
      toLabelOverride: 'Eguisheim',
      mode: 'bike',
      lineName: 'Rad-Etappe Colmar → Eguisheim',
      operator: 'BRouter OSM',
      durationMin: 24,
      distanceKm: 6.4,
      elevationGainM: 45,
      departTime: '11:02',
      arriveTime: '11:26',
      bikeCarriage: {
        allowed: true,
        rating: 'excellent',
        cost: '0 €',
        notes: 'Radweg',
      },
      accessibility: 'Radweg',
      bookingProvider: 'none',
      geometry: [
        [7.3585, 48.0794],
        [7.33, 48.06],
        [7.3055, 48.0428],
      ],
      osmEnriched: true,
    },
  ];

  return {
    id: 'fr-bs-co-eg',
    label: 'Freiburg → Colmar → Eguisheim',
    subtitle: 'Intermodal',
    legs,
    totalDurationMin: 136,
    totalDistanceKm: 134.4,
    totalElevationGainM: 45,
    transferCount: 1,
    bikeDistanceKm: 6.4,
    railDistanceKm: 128,
    busDistanceKm: 0,
    walkDistanceKm: 0,
    departTime: '09:10',
    arriveTime: '11:26',
    co2TripKg: 4.1,
    co2CarKg: 22.2,
    co2SavedKg: 18.1,
    crossBorder: true,
    countries: ['DE', 'CH', 'FR'],
    bikeFriendlyScore: 'hoch',
    warnings: [],
  };
}

describe('modum-trip.json & hash link roundtrip', () => {
  const nodeMap = new Map<string, KnowledgeNode>([
    [
      'freiburg-hbf',
      makeNode({
        id: 'freiburg-hbf',
        name: 'Freiburg (Breisgau) Hbf',
        short_name: 'Freiburg Hbf',
        db_ibnr: '8000107',
        db_name: 'Freiburg(Breisgau) Hbf',
        country: 'DE',
      }),
    ],
    [
      'basel-sbb',
      makeNode({
        id: 'basel-sbb',
        name: 'Basel SBB',
        short_name: 'Basel SBB',
        coordinates: [7.5895, 47.5474],
        sbb_id: '8500010',
        db_ibnr: '8500010',
        country: 'CH',
      }),
    ],
    [
      'colmar',
      makeNode({
        id: 'colmar',
        name: 'Colmar',
        short_name: 'Colmar',
        coordinates: [7.3585, 48.0794],
        country: 'FR',
      }),
    ],
  ]);

  it('exports and re-imports modum-trip.json with schemaVersion, legs, bikePolicy, bufferMin, gpxRef', () => {
    const route = makeIntermodalRoute();
    const profile = { ...getDefaultPersonalProfile(), vehicleType: 'compact_cargo_185' as const };
    const exported = buildModumTripJson(route, nodeMap, '2027-06-12', profile);

    expect(exported.schemaVersion).toBe(1);
    expect(exported.format).toBe('modum-trip');
    expect(exported.legs).toHaveLength(3);
    expect(exported.bikePolicy.vehicleType).toBe('compact_cargo_185');
    expect(exported.bufferMin).toBe(14);
    expect(exported.gpxRef.scope).toBe('bike_only');
    expect(exported.gpxRef.filename).toContain('.gpx');

    const parsed = parseModumTripJson(JSON.stringify(exported));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.travelDate).toBe('2027-06-12');
    expect(parsed.route.legs).toHaveLength(3);
    expect(parsed.route.bikeDistanceKm).toBe(6.4);
    expect(parsed.route.transferCount).toBe(1);
  });

  it('rejects invalid modum-trip.json payloads cleanly', () => {
    expect(parseModumTripJson('{bad json').ok).toBe(false);
    expect(parseModumTripJson(JSON.stringify({ schemaVersion: 99, format: 'modum-trip', legs: [] })).ok).toBe(false);
  });

  it('roundtrips UTF-8 umlauts and arrows through shareable #hash link', () => {
    const route = makeIntermodalRoute();
    const trip = buildModumTripJson(route, nodeMap, '2027-06-12');
    const hash = encodeTripToHash(trip);
    expect(hash.startsWith('#modum-trip=v1.')).toBe(true);

    const url = buildShareableTripUrl(route, nodeMap, '2027-06-12', undefined, 'https://example.org/modum/');
    const decoded = decodeTripFromHash(new URL(url).hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.ok).toBe(true);
    if (!decoded || !decoded.ok) return;
    expect(decoded.trip.label).toBe('Freiburg → Colmar → Eguisheim');
    expect(decoded.route.legs).toHaveLength(3);

    expect(decodeTripFromHash('#other-hash')).toBeNull();
  });
});

describe('GPX segment filter, iOS Share Sheet & OsmAnd links', () => {
  const nodeMap = new Map<string, KnowledgeNode>();
  const route = makeIntermodalRoute();

  it('filters GPX by all, bike_only, and single leg index', () => {
    const allXml = buildFilteredGpxString(route, nodeMap, 'all');
    expect(allXml).not.toBeNull();
    expect((allXml!.match(/<trk>/g) || []).length).toBe(3);

    const bikeXml = buildFilteredGpxString(route, nodeMap, 'bike_only');
    expect(bikeXml).not.toBeNull();
    expect((bikeXml!.match(/<trk>/g) || []).length).toBe(1);
    expect(bikeXml!).toContain('Eguisheim');
    expect(bikeXml!).not.toContain('RE7');

    const singleLegXml = buildFilteredGpxString(route, nodeMap, { legIndex: 2 });
    expect(singleLegXml).not.toBeNull();
    expect((singleLegXml!.match(/<trk>/g) || []).length).toBe(1);
    expect(singleLegXml!).toContain('<type>cycling</type>');

    expect(buildFilteredGpxString(route, nodeMap, { legIndex: 99 })).toBeNull();
  });

  it('sanitizes GPX filenames to OsmAnd-safe ASCII ending in .gpx', () => {
    expect(sanitizeGpxFilename('spurwechsel-rad-colmar-munster-vogesen-tal')).toBe(
      'spurwechsel-rad-colmar-munster-vogesen-tal.gpx'
    );
    expect(sanitizeGpxFilename('Rad: Münster → Éguisheim / Süd!')).toBe(
      'rad-muenster-eguisheim-sued.gpx'
    );
    expect(sanitizeGpxFilename('track.GPX')).toBe('track.gpx');
    expect(sanitizeGpxFilename('   ')).toBe('modum-route.gpx');
    const longName = sanitizeGpxFilename('a'.repeat(120));
    expect(longName.endsWith('.gpx')).toBe(true);
    expect(longName.length).toBeLessThanOrEqual(60);
  });

  it('builds valid XML-escaped GPX 1.1 for OsmAnd and filters NaN / out-of-range coordinates', () => {
    const dirtyLeg: RouteLeg = {
      ...route.legs[2],
      fromLabelOverride: 'Colmar & <Bahnhof> "Nord"',
      toLabelOverride: "Eguisheim 'Tal'\u0007",
      geometry: [
        [Number.NaN, 48.07],
        [7.3585, 48.0794],
        [200, 48.06],
        [7.3055, 48.0428],
      ],
    };
    const xml = buildBikeLegsGpxString([dirtyLeg], nodeMap, 'Test & <Route>');
    expect(xml).toContain('<gpx version="1.1" creator="MODUM"');
    expect(xml).toContain('&amp;');
    expect(xml).toContain('&lt;Bahnhof&gt;');
    expect(xml).toContain('&quot;Nord&quot;');
    expect(xml).toContain('&apos;Tal&apos;');
    expect(xml).not.toContain('\u0007');
    expect(xml).not.toContain('NaN');
    expect(xml).not.toContain('lon="200');

    const validation = validateGpxForOsmAnd(xml);
    expect(validation.valid).toBe(true);
    expect(validation.trackPointCount).toBe(2);

    expect(validateGpxForOsmAnd('<gpx/>').valid).toBe(false);
    expect(
      validateGpxForOsmAnd(
        '<gpx version="1.1" creator="MODUM"><trk><trkseg><trkpt lat="" lon="7.3"></trkpt></trkseg></trk></gpx>'
      ).valid
    ).toBe(false);
  });

  it('builds strict file-only Share Sheet payload with application/gpx+xml and .gpx extension', () => {
    const xml = buildBikeLegsGpxString([route.legs[2]], nodeMap, 'Colmar → Eguisheim');
    const file = buildGpxFile('spurwechsel-rad-colmar-munster-vogesen-tal', xml);
    expect(file.name).toBe('spurwechsel-rad-colmar-munster-vogesen-tal.gpx');
    expect(file.type).toBe('application/gpx+xml');

    const payload = buildGpxSharePayload('spurwechsel-rad-colmar-munster-vogesen-tal', xml);
    expect(Object.keys(payload)).toEqual(['files']);
    expect(payload).not.toHaveProperty('text');
    expect(payload).not.toHaveProperty('url');
    expect(payload).not.toHaveProperty('title');
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0].name).toBe('spurwechsel-rad-colmar-munster-vogesen-tal.gpx');
    expect(payload.files[0].type).toBe('application/gpx+xml');
  });

  it('shares GPX via navigator.share with ONLY { files: [File] } (no text/url conflict for OsmAnd)', async () => {
    const shareMock = vi.fn(async () => undefined);
    const canShareMock = vi.fn(() => true);
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { share: shareMock, canShare: canShareMock },
    });

    try {
      const validXml = buildBikeLegsGpxString([route.legs[2]], nodeMap, 'Test Track');
      const result = await shareOrDownloadGpx('test-track', validXml, 'Test Track', 'share');
      expect(result).toBe('shared');
      expect(shareMock).toHaveBeenCalledTimes(1);
      const firstArg = (shareMock.mock.calls as unknown as Array<[Record<string, unknown>]>)[0][0];
      expect(Object.keys(firstArg)).toEqual(['files']);
      expect(firstArg).not.toHaveProperty('text');
      expect(firstArg).not.toHaveProperty('url');
      const sharedFile = (firstArg.files as File[])[0];
      expect(sharedFile.name).toBe('test-track.gpx');
      expect(sharedFile.type).toBe('application/gpx+xml');

      expect(await shareOrDownloadGpx('bad.gpx', '<gpx/>', 'Bad', 'share')).toBe('cancelled');
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }
  });

  it('falls back to application/xml MIME if canShare rejects application/gpx+xml, and returns cancelled on AbortError', async () => {
    const validXml = buildBikeLegsGpxString([route.legs[2]], nodeMap, 'Fallback Track');
    const seenMimes: string[] = [];
    const shareMock = vi.fn(async (payload: { files: File[] }) => {
      seenMimes.push(payload.files[0].type);
    });
    const canShareMock = vi.fn((payload: { files: File[] }) => {
      return payload.files[0].type !== 'application/gpx+xml';
    });
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { share: shareMock, canShare: canShareMock },
    });

    try {
      const res = await shareOrDownloadGpx('fallback.gpx', validXml, 'Fallback', 'share');
      expect(res).toBe('shared');
      expect(seenMimes).toEqual(['application/xml']);

      const abortErr = new Error('User cancelled');
      abortErr.name = 'AbortError';
      shareMock.mockRejectedValueOnce(abortErr);
      const cancelRes = await shareOrDownloadGpx('fallback.gpx', validXml, 'Fallback', 'share');
      expect(cancelRes).toBe('cancelled');
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }
  });

  it('generates valid osmandmaps:// URLs for coordinates and legs', () => {
    const direct = getOsmAndDirectUrl(48.0428, 7.3055, 'Eguisheim', 'navigate');
    expect(direct).toBe('osmandmaps://navigate?lat=48.042800&lon=7.305500&z=14&title=Eguisheim');

    const legUrl = getOsmAndLegDirectUrl(route.legs[2], nodeMap, 'end', 'show');
    expect(legUrl).toContain('osmandmaps://?lat=48.042800&lon=7.305500');
  });
});

describe('Per-leg booking handoffs (DE, CH, FR, AT, IT)', () => {
  const nodeMap = new Map<string, KnowledgeNode>([
    [
      'freiburg-hbf',
      makeNode({ id: 'freiburg-hbf', db_ibnr: '8000107', db_name: 'Freiburg(Breisgau) Hbf', country: 'DE' }),
    ],
    [
      'basel-sbb',
      makeNode({
        id: 'basel-sbb',
        name: 'Basel SBB',
        short_name: 'Basel SBB',
        coordinates: [7.5895, 47.5474],
        sbb_id: '8500010',
        db_ibnr: '8500010',
        country: 'CH',
      }),
    ],
    [
      'colmar',
      makeNode({ id: 'colmar', name: 'Colmar', short_name: 'Colmar', coordinates: [7.3585, 48.0794], country: 'FR' }),
    ],
    [
      'bozen',
      makeNode({ id: 'bozen', name: 'Bozen', short_name: 'Bozen', coordinates: [11.358, 46.496], country: 'IT' }),
    ],
    [
      'innsbruck',
      makeNode({ id: 'innsbruck', name: 'Innsbruck Hbf', short_name: 'Innsbruck', coordinates: [11.401, 47.263], country: 'AT' }),
    ],
  ]);

  it('builds bahn.de, sbb.ch, search.ch links and 1-tap SNCF/bwegt/Trenitalia/ÖBB copy texts per leg', () => {
    const route = makeIntermodalRoute();
    route.legs.push({
      edgeId: 'leg-it',
      fromNodeId: 'innsbruck',
      toNodeId: 'bozen',
      mode: 'rail',
      lineName: 'EC 81',
      operator: 'Trenitalia / ÖBB',
      durationMin: 120,
      distanceKm: 120,
      elevationGainM: 0,
      departTime: '14:00',
      arriveTime: '16:00',
      bikeCarriage: { allowed: true, rating: 'caution', cost: 'Bici', notes: 'Reservieren' },
      accessibility: 'Prüfen',
      bookingProvider: 'trenitalia',
      geometry: [
        [11.401, 47.263],
        [11.358, 46.496],
      ],
    });

    const handoffs = getPerLegBookingHandoffs(route, nodeMap, '2027-06-12', true);
    expect(handoffs).toHaveLength(3);

    // Leg 0: DE -> CH (bahn.de, sbb.ch, search.ch)
    expect(handoffs[0].links.map((l) => l.label)).toEqual(['bahn.de', 'sbb.ch', 'search.ch']);
    expect(handoffs[0].links[0].prefilled).toBe(true);
    expect(handoffs[0].copyTargetLabel).toBe('bwegt kopieren');

    // Leg 1: SNCF (1-tap copy preferred with Vélo)
    expect(handoffs[1].preferCopyOverDeepLink).toBe(true);
    expect(handoffs[1].copyTargetLabel).toBe('SNCF kopieren');
    expect(handoffs[1].copyText).toContain('Vélo');

    // Leg 3: Trenitalia / ÖBB (AT -> IT)
    expect(handoffs[2].preferCopyOverDeepLink).toBe(true);
    expect(handoffs[2].copyTargetLabel).toBe('Trenitalia kopieren');
    expect(handoffs[2].copyText).toContain('Bici');
    expect(handoffs[2].links.some((l) => l.label === 'ÖBB')).toBe(true);
  });
});

describe('GPX and ICS importers', () => {
  const hubs: KnowledgeNode[] = [
    makeNode({ id: 'freiburg-hbf', short_name: 'Freiburg Hbf', name: 'Freiburg (Breisgau) Hbf', coordinates: [7.8414, 47.9977] }),
    makeNode({ id: 'titisee', short_name: 'Titisee', name: 'Titisee Bahnhof', coordinates: [8.1518, 47.9016] }),
  ];

  it('parses a GPX track and links nearest start/end rail hubs', () => {
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <metadata><name>Dreisamtal Tour</name></metadata>
  <trk><name>Dreisamtal</name><trkseg>
    <trkpt lat="47.9970" lon="7.8450"><ele>270</ele></trkpt>
    <trkpt lat="47.9500" lon="8.0100"><ele>420</ele></trkpt>
    <trkpt lat="47.9020" lon="8.1500"><ele>850</ele></trkpt>
  </trkseg></trk>
</gpx>`;

    const res = parseGpxImport(gpx, hubs);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.track.name).toBe('Dreisamtal Tour');
    expect(res.track.distanceKm).toBeGreaterThan(20);
    expect(res.track.elevationGainM).toBe(580);
    expect(res.track.nearestStartHub?.id).toBe('freiburg-hbf');
    expect(res.track.nearestEndHub?.id).toBe('titisee');
  });

  it('parses an ICS calendar event with folded lines and matches hubs', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'SUMMARY:MODUM: Freiburg Hbf → Titisee (Radtour)',
      'LOCATION:Freiburg Hbf',
      'DTSTART:20270615T083000',
      'DTEND:20270615T091500',
      'DESCRIPTION:Anreise per S1',
      ' mit Fahrrad',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const res = parseIcsImport(ics, hubs);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.primaryEvent.dateIso).toBe('2027-06-15');
    expect(res.primaryEvent.departTime).toBe('08:30');
    expect(res.primaryEvent.durationMin).toBe(45);
    expect(res.primaryEvent.description).toBe('Anreise per S1mit Fahrrad');
    expect(res.matchedFrom?.id).toBe('freiburg-hbf');
    expect(res.matchedTo?.id).toBe('titisee');
  });
});
