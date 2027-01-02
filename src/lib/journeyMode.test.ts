import { describe, expect, it } from 'vitest';
import type { ComputedRoute, KnowledgeNode, PersonalProfile, RouteLeg } from '../types/graph';
import { getDefaultPersonalProfile } from './personalProfile';
import {
  buildTransferAccessChips,
  evaluateHubProximity,
  evaluateLocalTravelPace,
  evaluateTransferBuffer,
  getLiveStepPhaseMeta,
  getMobileSheetHandleLabel,
  resolveMobileSheetSnap,
  selectTransferPlanB,
} from './journeyMode';
import { evaluateFeedbackContext, parseLocalDateTimeMs } from './transferContext';

function makeNode(overrides: Partial<KnowledgeNode> = {}): KnowledgeNode {
  return {
    id: overrides.id ?? 'hub-basel',
    type: overrides.type ?? 'hub',
    is_core_hub: true,
    name: overrides.name ?? 'Basel SBB',
    short_name: overrides.short_name ?? 'Basel SBB',
    region_label: 'Basel (CH)',
    country: overrides.country ?? 'CH',
    coordinates: overrides.coordinates ?? [7.5895, 47.5474],
    elevation_m: 277,
    sbb_id: overrides.sbb_id ?? '8500010',
    db_ibnr: overrides.db_ibnr ?? '8500010',
    available_modes: ['rail', 'bike'],
    accessibility_notes: overrides.accessibility_notes ?? 'Große Aufzüge an allen Bahnsteigen.',
    elevator_status: overrides.elevator_status ?? 'operational',
    elevator_notes: overrides.elevator_notes ?? 'Aufzug über Passerelle erreichbar.',
    bike_transfer_rating: overrides.bike_transfer_rating ?? 4.2,
    recommended_transfer_min: { walk: 6, bike: 10, accessible: 12 },
    bike_infrastructure: ['Velostation'],
    community_notes: [],
    last_verified_at: '2026-12-01',
    placeholders: {
      community_feedback_count: 0,
      linked_accommodations: [],
      linked_events: [],
    },
  };
}

function makeLeg(overrides: Partial<RouteLeg> = {}): RouteLeg {
  return {
    edgeId: overrides.edgeId ?? 'leg-1',
    fromNodeId: overrides.fromNodeId ?? 'freiburg-hbf',
    toNodeId: overrides.toNodeId ?? 'hub-basel',
    mode: overrides.mode ?? 'rail',
    lineName: overrides.lineName ?? 'RE7',
    operator: overrides.operator ?? 'DB Regio',
    durationMin: overrides.durationMin ?? 45,
    distanceKm: overrides.distanceKm ?? 62,
    elevationGainM: overrides.elevationGainM ?? 0,
    departTime: overrides.departTime ?? '10:00',
    arriveTime: overrides.arriveTime ?? '10:45',
    bikeCarriage: overrides.bikeCarriage ?? {
      allowed: true,
      rating: 'good',
      cost: 'Kostenlos ab 9 Uhr',
      notes: 'Mehrzweckabteil',
    },
    accessibility: 'Niederflur',
    bookingProvider: overrides.bookingProvider ?? 'db',
    geometry: overrides.geometry ?? [
      [7.8414, 47.9977],
      [7.5895, 47.5474],
    ],
    transferBefore: overrides.transferBefore,
  };
}

function makeRoute(legs: RouteLeg[], overrides: Partial<ComputedRoute> = {}): ComputedRoute {
  return {
    id: overrides.id ?? 'r-test',
    label: overrides.label ?? 'Freiburg → Basel → Liestal',
    subtitle: 'Test',
    legs,
    totalDurationMin: 95,
    totalDistanceKm: 80,
    totalElevationGainM: 0,
    transferCount: legs.filter((l) => Boolean(l.transferBefore)).length,
    bikeDistanceKm: 0,
    railDistanceKm: 80,
    busDistanceKm: 0,
    walkDistanceKm: 0,
    departTime: legs[0]?.departTime ?? '10:00',
    arriveTime: legs[legs.length - 1]?.arriveTime ?? '11:35',
    co2TripKg: 2.5,
    co2CarKg: 13.2,
    co2SavedKg: 10.7,
    crossBorder: true,
    countries: ['DE', 'CH'],
    bikeFriendlyScore: 'hoch',
    warnings: [],
    ...overrides,
  };
}

describe('evaluateTransferBuffer (traffic light)', () => {
  it('classifies tight, ok, and relaxed differently for folding vs cargo + elevator risk', () => {
    const folding: PersonalProfile = {
      ...getDefaultPersonalProfile(),
      vehicleType: 'folding_handluggage',
      luggageWeightKg: 4,
    };
    const cargoHeavy: PersonalProfile = {
      ...getDefaultPersonalProfile(),
      vehicleType: 'compact_cargo_185',
      luggageWeightKg: 18,
    };

    expect(evaluateTransferBuffer(6, folding, 'operational').level).toBe('ok');
    expect(evaluateTransferBuffer(11, folding, 'operational').level).toBe('relaxed');
    expect(evaluateTransferBuffer(4, folding, 'operational').level).toBe('tight');

    // Cargo (+5) + heavy luggage (+2) + caution elevator (+3) -> recommendedMin = 18, relaxedMin = 24
    const tightCargo = evaluateTransferBuffer(12, cargoHeavy, 'caution');
    expect(tightCargo.level).toBe('tight');
    expect(tightCargo.label).toBe('Knapp');
    expect(tightCargo.tone).toBe('danger');
    expect(tightCargo.recommendedMin).toBe(18);
    expect(tightCargo.reason).toContain('Aufzug-Risiko');

    expect(evaluateTransferBuffer(20, cargoHeavy, 'caution').level).toBe('ok');
    expect(evaluateTransferBuffer(25, cargoHeavy, 'caution').level).toBe('relaxed');
  });
});

describe('selectTransferPlanB', () => {
  const basel = makeNode({ id: 'hub-basel', name: 'Basel SBB', coordinates: [7.5895, 47.5474] });
  const liestal = makeNode({
    id: 'hub-liestal',
    name: 'Liestal',
    short_name: 'Liestal',
    coordinates: [7.7347, 47.4841], // ~13 km from Basel SBB
  });
  const zurich = makeNode({
    id: 'hub-zurich',
    name: 'Zürich HB',
    short_name: 'Zürich HB',
    coordinates: [8.5402, 47.3779], // ~74 km from Basel SBB
  });
  const nodeMap = new Map<string, KnowledgeNode>([
    [basel.id, basel],
    [liestal.id, liestal],
    [zurich.id, zurich],
  ]);

  it('selects earlier_exit when buffer is tight, next leg is rail, bike profile, and destination <= 45 km', () => {
    const route = makeRoute([
      makeLeg({ fromNodeId: 'freiburg-hbf', toNodeId: 'hub-basel', departTime: '10:00', arriveTime: '10:45' }),
      makeLeg({
        edgeId: 'leg-2',
        fromNodeId: 'hub-basel',
        toNodeId: 'hub-liestal',
        mode: 'sbahn',
        departTime: '10:51',
        arriveTime: '11:08',
        geometry: [basel.coordinates, liestal.coordinates],
        transferBefore: {
          hubId: basel.id,
          hubName: 'Basel SBB',
          bufferMin: 6,
          elevatorStatus: 'caution',
          elevatorNotes: 'Aufzug Gleis 10 prüfen',
          bikeRating: 3.4,
        },
      }),
    ]);

    const planB = selectTransferPlanB({
      route,
      legIndex: 1,
      nodeMap,
      personalProfile: { ...getDefaultPersonalProfile(), vehicleType: 'ebike' },
      travelProfile: 'bike',
      travelDate: '2027-05-01',
    });

    expect(planB).not.toBeNull();
    expect(planB!.kind).toBe('earlier_exit');
    expect(planB!.hubName).toBe('Basel SBB');
    expect(planB!.remainingBikeKm).toBeGreaterThan(10);
    expect(planB!.remainingBikeKm).toBeLessThan(20);
  });

  it('selects next_connection (+30 min) when remaining distance > 45 km or travelProfile is walk', () => {
    const longRoute = makeRoute([
      makeLeg({ fromNodeId: 'freiburg-hbf', toNodeId: 'hub-basel', departTime: '10:00', arriveTime: '10:45' }),
      makeLeg({
        edgeId: 'leg-2',
        fromNodeId: 'hub-basel',
        toNodeId: 'hub-zurich',
        mode: 'rail',
        departTime: '10:51',
        arriveTime: '11:45',
        geometry: [basel.coordinates, zurich.coordinates],
        transferBefore: {
          hubId: basel.id,
          hubName: 'Basel SBB',
          bufferMin: 6,
          elevatorStatus: 'operational',
          elevatorNotes: 'Passerelle',
          bikeRating: 4.0,
        },
      }),
    ]);

    const planB = selectTransferPlanB({
      route: longRoute,
      legIndex: 1,
      nodeMap,
      personalProfile: getDefaultPersonalProfile(),
      travelProfile: 'bike',
      travelDate: '2027-05-01',
    });
    expect(planB?.kind).toBe('next_connection');
    expect(planB?.suggestedDepartureTime).toBe('11:21');
    expect(planB?.bookingUrl).toContain('bahn.de');

    const walkPlanB = selectTransferPlanB({
      route: makeRoute([
        makeLeg({ toNodeId: 'hub-basel' }),
        makeLeg({
          edgeId: 'leg-2',
          fromNodeId: 'hub-basel',
          toNodeId: 'hub-liestal',
          departTime: '10:51',
          geometry: [basel.coordinates, liestal.coordinates],
          transferBefore: {
            hubId: basel.id,
            hubName: 'Basel SBB',
            bufferMin: 5,
            elevatorStatus: 'caution',
            elevatorNotes: 'Störung',
            bikeRating: 3.0,
          },
        }),
      ]),
      legIndex: 1,
      nodeMap,
      personalProfile: getDefaultPersonalProfile(),
      travelProfile: 'walk',
      travelDate: '2027-05-01',
    });
    expect(walkPlanB?.kind).toBe('next_connection');
  });
});

describe('buildTransferAccessChips', () => {
  it('returns exactly 3 separate copyable chips for steps, elevator risk, and bike carriage', () => {
    const hub = makeNode({ elevator_status: 'caution', accessibility_notes: 'Nur Treppe an Gleis 3' });
    const nextLeg = makeLeg({
      bikeCarriage: {
        allowed: true,
        rating: 'caution',
        cost: 'Reservierung nötig',
        notes: 'Hängehaken im IC',
      },
    });
    const chips = buildTransferAccessChips(
      {
        hubId: hub.id,
        hubName: 'Offenburg',
        bufferMin: 9,
        elevatorStatus: 'caution',
        elevatorNotes: 'Aufzug Nord in Wartung',
        bikeRating: 3.2,
      },
      nextLeg,
      hub,
      { ...getDefaultPersonalProfile(), vehicleType: 'compact_cargo_185' }
    );

    expect(chips).toHaveLength(3);
    expect(chips.map((c) => c.id)).toEqual(['steps', 'elevator', 'bike']);
    expect(chips[0].categoryLabel).toBe('Stufen');
    expect(chips[0].copyText).toContain('Offenburg');
    expect(chips[1].categoryLabel).toBe('Aufzug-Risiko');
    expect(chips[1].tone).toBe('danger');
    expect(chips[1].copyText).toContain('Aufzug-Kabinenlänge');
    expect(chips[2].categoryLabel).toBe('Fahrradmitnahme');
    expect(chips[2].copyText).toContain('Reservierung nötig');
  });
});

describe('evaluateFeedbackContext strict phase gating', () => {
  const dateIso = '2027-05-10';
  const nodeMap = new Map<string, KnowledgeNode>([['hub-basel', makeNode()]]);
  const route = makeRoute([
    makeLeg({ departTime: '10:00', arriveTime: '10:45', durationMin: 45, mode: 'rail' }),
    makeLeg({
      edgeId: 'leg-2',
      fromNodeId: 'hub-basel',
      toNodeId: 'hub-zurich',
      departTime: '11:00',
      arriveTime: '12:00',
      durationMin: 60,
      mode: 'rail',
      transferBefore: {
        hubId: 'hub-basel',
        hubName: 'Basel SBB',
        bufferMin: 15,
        elevatorStatus: 'operational',
        elevatorNotes: 'Aufzug frei',
        bikeRating: 4.5,
      },
    }),
  ]);

  it('stays strictly silent before departure, during transfer window, and allows feedback only in_transit or post_trip', () => {
    const preTripMs = parseLocalDateTimeMs(dateIso, '09:00')!;
    const preTrip = evaluateFeedbackContext(route, dateIso, nodeMap, preTripMs);
    expect(preTrip?.silent).toBe(true);
    expect(preTrip?.phase).toBe('pre_trip_calm');

    const transferMs = parseLocalDateTimeMs(dateIso, '10:52')!;
    const transfer = evaluateFeedbackContext(route, dateIso, nodeMap, transferMs);
    expect(transfer?.silent).toBe(true);
    expect(transfer?.phase).toBe('transfer_window');

    const inTrainMs = parseLocalDateTimeMs(dateIso, '11:30')!;
    const inTrain = evaluateFeedbackContext(route, dateIso, nodeMap, inTrainMs);
    expect(inTrain?.silent).toBe(false);
    expect(inTrain?.phase).toBe('in_transit');

    const postTripMs = parseLocalDateTimeMs(dateIso, '12:30')!;
    const postTrip = evaluateFeedbackContext(route, dateIso, nodeMap, postTripMs);
    expect(postTrip?.silent).toBe(false);
    expect(postTrip?.phase).toBe('post_trip');
  });
});

describe('evaluateLocalTravelPace & evaluateHubProximity', () => {
  const dateIso = '2027-05-10';
  const nodeMap = new Map<string, KnowledgeNode>([['hub-basel', makeNode()]]);
  const route = makeRoute([
    makeLeg({ departTime: '10:00', arriveTime: '10:45', durationMin: 45 }),
    makeLeg({
      edgeId: 'leg-2',
      fromNodeId: 'hub-basel',
      toNodeId: 'hub-zurich',
      departTime: '10:52',
      arriveTime: '11:50',
      durationMin: 58,
      transferBefore: {
        hubId: 'hub-basel',
        hubName: 'Basel SBB',
        bufferMin: 7,
        elevatorStatus: 'operational',
        elevatorNotes: 'Aufzug aktiv',
        bikeRating: 4.0,
      },
    }),
  ]);

  it('tracks pre_departure, tight_now transfer window, and completed states locally', () => {
    const profile = { ...getDefaultPersonalProfile(), vehicleType: 'ebike' as const };
    const pre = evaluateLocalTravelPace(route, dateIso, parseLocalDateTimeMs(dateIso, '09:30')!, profile, nodeMap);
    expect(pre.status).toBe('pre_departure');
    expect(pre.headline).toContain('30 Min.');

    const midTransfer = evaluateLocalTravelPace(route, dateIso, parseLocalDateTimeMs(dateIso, '10:47')!, profile, nodeMap);
    expect(midTransfer.status).toBe('tight_now');
    expect(midTransfer.nextTransfer?.hubName).toBe('Basel SBB');

    const done = evaluateLocalTravelPace(route, dateIso, parseLocalDateTimeMs(dateIso, '12:10')!, profile, nodeMap);
    expect(done.status).toBe('completed');
  });

  it('classifies hub proximity zones accurately', () => {
    const hub: [number, number] = [7.5895, 47.5474];
    expect(evaluateHubProximity([7.5895, 47.5474], hub, 'Basel SBB').zone).toBe('at_hub');
    expect(evaluateHubProximity([7.599, 47.555], hub, 'Basel SBB').zone).toBe('approaching');
    expect(evaluateHubProximity([7.8414, 47.9977], hub, 'Basel SBB').zone).toBe('en_route');
  });
});

describe('Mobile sheet snap & Live phase metadata', () => {
  it('resolveMobileSheetSnap always minimizes half/full to peek on toggle_map and cycles handle cleanly', () => {
    expect(resolveMobileSheetSnap('peek', 'toggle_map')).toBe('half');
    expect(resolveMobileSheetSnap('half', 'toggle_map')).toBe('peek');
    expect(resolveMobileSheetSnap('full', 'toggle_map')).toBe('peek');

    expect(resolveMobileSheetSnap('peek', 'cycle_handle')).toBe('half');
    expect(resolveMobileSheetSnap('half', 'cycle_handle')).toBe('full');
    expect(resolveMobileSheetSnap('full', 'cycle_handle')).toBe('half');

    expect(resolveMobileSheetSnap('peek', 'drag_up')).toBe('half');
    expect(resolveMobileSheetSnap('half', 'drag_up')).toBe('full');
    expect(resolveMobileSheetSnap('full', 'drag_down')).toBe('half');
    expect(resolveMobileSheetSnap('half', 'drag_down')).toBe('peek');
  });

  it('getMobileSheetHandleLabel never duplicates the Karte button text', () => {
    const labels = [
      getMobileSheetHandleLabel('peek'),
      getMobileSheetHandleLabel('half'),
      getMobileSheetHandleLabel('full'),
    ];
    for (const label of labels) {
      expect(label.toLowerCase()).not.toContain('karte');
    }
    expect(labels).toEqual(['Hochziehen', 'Vollansicht', 'Halbe Ansicht']);
  });

  it('getLiveStepPhaseMeta maps Fahrt, Umstieg, Rad-Etappe, Im Zug, and Abschluss consistently', () => {
    expect(getLiveStepPhaseMeta('leg', makeLeg({ mode: 'rail' }))).toEqual({
      phase: 'ride',
      label: 'Fahrt',
    });
    expect(getLiveStepPhaseMeta('transfer')).toEqual({
      phase: 'transfer',
      label: 'Umstieg',
    });
    expect(getLiveStepPhaseMeta('leg', makeLeg({ mode: 'bike' }))).toEqual({
      phase: 'bike_stage',
      label: 'Rad-Etappe',
    });
    expect(getLiveStepPhaseMeta('post_transfer_feedback', undefined, false)).toEqual({
      phase: 'feedback',
      label: 'Im Zug',
    });
    expect(getLiveStepPhaseMeta('post_transfer_feedback', undefined, true)).toEqual({
      phase: 'feedback',
      label: 'Abschluss',
    });
  });
});

