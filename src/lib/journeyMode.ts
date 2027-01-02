import type {
  ComputedRoute,
  ElevatorStatus,
  KnowledgeNode,
  PersonalProfile,
  RouteLeg,
  TravelProfile,
} from '../types/graph';
import { VEHICLE_SPECS } from './personalProfile';
import { formatElevatorShort, parseLocalDateTimeMs } from './transferContext';

export type TransferBufferLevel = 'tight' | 'ok' | 'relaxed';

export interface TransferBufferAssessment {
  level: TransferBufferLevel;
  label: 'Knapp' | 'OK' | 'Entspannt';
  tone: 'danger' | 'warn' | 'ok';
  bufferMin: number;
  recommendedMin: number;
  relaxedMin: number;
  profileLabel: string;
  reason: string;
}

export interface TransferPlanB {
  kind: 'next_connection' | 'earlier_exit';
  label: string;
  description: string;
  hubId: string;
  hubName: string;
  hubCoordinates: [number, number];
  suggestedDepartureTime?: string;
  remainingBikeKm?: number;
  bookingUrl?: string;
}

export interface TransferAccessChip {
  id: 'steps' | 'elevator' | 'bike';
  categoryLabel: 'Stufen' | 'Aufzug-Risiko' | 'Fahrradmitnahme';
  shortValue: string;
  detail: string;
  copyText: string;
  tone: 'ok' | 'warn' | 'danger' | 'neutral';
}

export type LocalTravelPaceStatus =
  | 'pre_departure'
  | 'on_track'
  | 'transfer_now'
  | 'tight_now'
  | 'completed';

export interface LocalTravelPace {
  status: LocalTravelPaceStatus;
  headline: string;
  subline: string;
  minutesToNextEvent: number | null;
  nextTransfer?: {
    hubId: string;
    hubName: string;
    hubCoords: [number, number];
    plannedArrival: string;
    plannedDeparture: string;
    plannedBufferMin: number;
    remainingMinutesToDeparture: number;
    bufferLevel: TransferBufferLevel;
  };
}

export interface HubProximityResult {
  distanceKm: number;
  zone: 'at_hub' | 'approaching' | 'en_route';
  label: string;
}

function haversineDistanceKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function addMinutesToHHMM(hhmm: string, deltaMin: number): string {
  const parts = hhmm.split(':').map(Number);
  if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
    return hhmm;
  }
  const total = ((parts[0] * 60 + parts[1] + deltaMin) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Evaluates transfer buffer minutes against the active bike / trailer / cargo profile
 * and optional hub elevator risk.
 */
export function evaluateTransferBuffer(
  bufferMin: number,
  personalProfile: PersonalProfile,
  elevatorStatus?: ElevatorStatus
): TransferBufferAssessment {
  const vehicleSpec = VEHICLE_SPECS[personalProfile.vehicleType];
  const hasHeavyLuggage = personalProfile.luggageWeightKg >= 15;
  const luggagePenalty = hasHeavyLuggage ? 2 : 0;
  const elevatorRisk = elevatorStatus === 'caution';
  const elevatorPenalty = elevatorRisk ? 3 : 0;

  const recommendedMin = Math.max(
    5,
    8 + vehicleSpec.extraTransferBufferMin + luggagePenalty + elevatorPenalty
  );
  const relaxedMin = Math.max(
    10,
    14 + vehicleSpec.extraTransferBufferMin + luggagePenalty + elevatorPenalty
  );

  const qualifiers: string[] = [];
  if (hasHeavyLuggage) qualifiers.push('Schwergepäck/Anhänger');
  if (elevatorRisk) qualifiers.push('Aufzug-Risiko');
  const qualifierText = qualifiers.length > 0 ? ` (${qualifiers.join(', ')})` : '';
  const profileLabel = `${vehicleSpec.shortLabel}${qualifierText}`;

  const safeBuffer = Math.max(0, Math.round(bufferMin));
  if (safeBuffer < recommendedMin) {
    return {
      level: 'tight',
      label: 'Knapp',
      tone: 'danger',
      bufferMin: safeBuffer,
      recommendedMin,
      relaxedMin,
      profileLabel,
      reason: `Für ${profileLabel} empfohlen: ≥ ${recommendedMin} Min. (aktuell ${safeBuffer} Min.).`,
    };
  }

  if (safeBuffer < relaxedMin) {
    return {
      level: 'ok',
      label: 'OK',
      tone: 'warn',
      bufferMin: safeBuffer,
      recommendedMin,
      relaxedMin,
      profileLabel,
      reason: `Für ${profileLabel} machbar: ≥ ${recommendedMin} Min. erreicht (entspannt ab ${relaxedMin} Min.).`,
    };
  }

  return {
    level: 'relaxed',
    label: 'Entspannt',
    tone: 'ok',
    bufferMin: safeBuffer,
    recommendedMin,
    relaxedMin,
    profileLabel,
    reason: `Für ${profileLabel} entspannt (≥ ${relaxedMin} Min. Puffer).`,
  };
}

function resolveHubCoords(
  hubId: string,
  leg: RouteLeg,
  nodeMap: Map<string, KnowledgeNode>
): [number, number] {
  return (
    nodeMap.get(hubId)?.coordinates ||
    leg.geometry[0] ||
    [7.8414, 47.9977]
  );
}

/**
 * Deterministically selects EXACTLY ONE Plan B action for a transfer step:
 * - 'earlier_exit' when buffer is tight or elevator is risky, next leg is still transit,
 *   travel profile is bike, and the remaining crow-flies distance to final destination is 1.5–45 km.
 * - 'next_connection' otherwise (+30 Min. fallback departure from the hub).
 */
export function selectTransferPlanB(params: {
  route: ComputedRoute;
  legIndex: number;
  nodeMap: Map<string, KnowledgeNode>;
  personalProfile: PersonalProfile;
  travelProfile?: TravelProfile;
  travelDate: string;
  includeBike?: boolean;
}): TransferPlanB | null {
  const {
    route,
    legIndex,
    nodeMap,
    personalProfile,
    travelProfile = 'bike',
    travelDate,
    includeBike = true,
  } = params;

  const leg = route.legs[legIndex];
  const transfer = leg?.transferBefore;
  if (!leg || !transfer) return null;

  const hubCoords = resolveHubCoords(transfer.hubId, leg, nodeMap);
  const assessment = evaluateTransferBuffer(
    transfer.bufferMin,
    personalProfile,
    transfer.elevatorStatus
  );

  const nextLegIsTransit = leg.mode !== 'bike' && leg.mode !== 'walk';
  const isRiskyTransfer =
    assessment.level === 'tight' || transfer.elevatorStatus === 'caution';

  const lastLeg = route.legs[route.legs.length - 1];
  const destNode = lastLeg ? nodeMap.get(lastLeg.toNodeId) : undefined;
  const destCoords: [number, number] | undefined =
    lastLeg?.geometry[lastLeg.geometry.length - 1] || destNode?.coordinates;

  const crowDistKm = destCoords ? haversineDistanceKm(hubCoords, destCoords) : Infinity;
  const canExitByBike =
    travelProfile === 'bike' &&
    nextLegIsTransit &&
    isRiskyTransfer &&
    Number.isFinite(crowDistKm) &&
    crowDistKm >= 1.5 &&
    crowDistKm <= 45;

  if (canExitByBike) {
    const remainingBikeKm = Number(crowDistKm.toFixed(1));
    return {
      kind: 'earlier_exit',
      label: `Plan B: Früherer Ausstieg in ${transfer.hubName} → Rad`,
      description: `Umstieg überspringen & die restlichen ca. ${remainingBikeKm} km direkt per Rad fahren.`,
      hubId: transfer.hubId,
      hubName: transfer.hubName,
      hubCoordinates: hubCoords,
      remainingBikeKm,
    };
  }

  const suggestedDepartureTime = addMinutesToHHMM(leg.departTime, 30);
  const hubNode = nodeMap.get(transfer.hubId);
  const toNode = nodeMap.get(lastLeg?.toNodeId || '');
  let bookingUrl: string | undefined;

  if (hubNode?.db_ibnr && toNode?.db_ibnr) {
    const soName = hubNode.db_name || hubNode.name;
    const zoName = toNode.db_name || toNode.name;
    const sp = new URLSearchParams({
      sts: 'true',
      so: soName,
      zo: zoName,
      soid: `A=1@O=${soName}@L=${hubNode.db_ibnr}@`,
      zoid: `A=1@O=${zoName}@L=${toNode.db_ibnr}@`,
      hd: `${travelDate}T${suggestedDepartureTime}:00`,
      hza: 'D',
      ar: 'false',
      s: 'true',
      d: 'false',
      fm: includeBike ? 'true' : 'false',
      bp: 'false',
    });
    bookingUrl = `https://www.bahn.de/buchung/fahrplan/suche#${sp.toString().replace(/\+/g, '%20')}`;
  } else if (hubNode?.sbb_id && toNode?.sbb_id) {
    const sp = new URLSearchParams({
      stops: `${hubNode.db_name || hubNode.name}_I${hubNode.sbb_id}~${toNode.db_name || toNode.name}_I${toNode.sbb_id}`,
      day: travelDate,
      time: suggestedDepartureTime.replace(':', '_'),
      moment: 'dep',
    });
    bookingUrl = `https://www.sbb.ch/de?${sp.toString()}`;
  }

  return {
    kind: 'next_connection',
    label: `Plan B: Nächste Verbindung (${suggestedDepartureTime})`,
    description: `Abfahrt ab ${transfer.hubName} auf ${suggestedDepartureTime} Uhr (+30 Min.) verschieben und Anschluss entspannt prüfen.`,
    hubId: transfer.hubId,
    hubName: transfer.hubName,
    hubCoordinates: hubCoords,
    suggestedDepartureTime,
    bookingUrl,
  };
}

/**
 * Separates hub/transfer hints into exactly 3 compact, 1-tap-copyable chips:
 * steps (Stufen), elevator risk (Aufzug-Risiko), and bike carriage (Fahrradmitnahme).
 */
export function buildTransferAccessChips(
  transfer: NonNullable<RouteLeg['transferBefore']>,
  nextLeg: RouteLeg | undefined,
  hubNode: KnowledgeNode | undefined,
  personalProfile: PersonalProfile
): [TransferAccessChip, TransferAccessChip, TransferAccessChip] {
  const statusShort = formatElevatorShort(transfer.elevatorStatus);
  const accessNotes = (hubNode?.accessibility_notes || transfer.elevatorNotes || '').trim();

  const stepsShort =
    transfer.elevatorStatus === 'step_free'
      ? 'Stufenfrei'
      : transfer.elevatorStatus === 'ramp_only'
        ? 'Rampen'
        : transfer.elevatorStatus === 'operational'
          ? 'Aufzug nötig'
          : 'Stufen prüfen';

  const stepsTone: TransferAccessChip['tone'] =
    transfer.elevatorStatus === 'step_free' || transfer.elevatorStatus === 'ramp_only'
      ? 'ok'
      : transfer.elevatorStatus === 'caution'
        ? 'danger'
        : 'neutral';

  const stepsDetail = accessNotes || statusShort.value;

  const elevatorShort =
    transfer.elevatorStatus === 'caution'
      ? 'Risiko / prüfen'
      : transfer.elevatorStatus === 'step_free'
        ? 'Kein Risiko'
        : statusShort.value;

  const elevatorTone: TransferAccessChip['tone'] =
    transfer.elevatorStatus === 'caution'
      ? 'danger'
      : transfer.elevatorStatus === 'step_free' || transfer.elevatorStatus === 'ramp_only'
        ? 'ok'
        : 'warn';

  const vehicleSpec = VEHICLE_SPECS[personalProfile.vehicleType];
  const baseElevatorDetail = transfer.elevatorNotes || statusShort.value;
  const elevatorDetail =
    personalProfile.vehicleType === 'compact_cargo_185' ||
    personalProfile.vehicleType === 'long_bike_199'
      ? `${baseElevatorDetail} · ${vehicleSpec.elevatorHint}`
      : baseElevatorDetail;

  let bikeShort = 'Prüfen';
  let bikeTone: TransferAccessChip['tone'] = 'warn';
  let bikeDetail = '';

  if (vehicleSpec.handLuggageFree) {
    bikeShort = 'Faltrad frei';
    bikeTone = 'ok';
    bikeDetail = 'Gefaltet als Handgepäck meist ohne Radkarte und ohne Aufzug-Engpass.';
  } else if (nextLeg?.bikeCarriage) {
    const rating = nextLeg.bikeCarriage.rating;
    if (!nextLeg.bikeCarriage.allowed || rating === 'restricted') {
      bikeShort = 'Eingeschränkt';
      bikeTone = 'danger';
    } else if (rating === 'caution') {
      bikeShort = 'Prüfen';
      bikeTone = 'warn';
    } else if (rating === 'excellent') {
      bikeShort = 'Sehr gut';
      bikeTone = 'ok';
    } else {
      bikeShort = 'Möglich';
      bikeTone = 'ok';
    }
    bikeDetail = `${nextLeg.bikeCarriage.cost} · ${nextLeg.bikeCarriage.notes}`;
  } else {
    bikeShort = transfer.bikeRating >= 3.8 ? 'Gut' : 'Prüfen';
    bikeTone = transfer.bikeRating >= 3.8 ? 'ok' : 'warn';
    bikeDetail = `Rad-Umstiegsbewertung: ${transfer.bikeRating.toFixed(1)} / 5.0`;
  }

  const hubName = transfer.hubName;

  return [
    {
      id: 'steps',
      categoryLabel: 'Stufen',
      shortValue: stepsShort,
      detail: stepsDetail,
      copyText: `${hubName} · Stufen: ${stepsShort} – ${stepsDetail}`,
      tone: stepsTone,
    },
    {
      id: 'elevator',
      categoryLabel: 'Aufzug-Risiko',
      shortValue: elevatorShort,
      detail: elevatorDetail,
      copyText: `${hubName} · Aufzug-Risiko: ${elevatorShort} – ${elevatorDetail}`,
      tone: elevatorTone,
    },
    {
      id: 'bike',
      categoryLabel: 'Fahrradmitnahme',
      shortValue: bikeShort,
      detail: bikeDetail,
      copyText: `${hubName} · Fahrradmitnahme: ${bikeShort} – ${bikeDetail}`,
      tone: bikeTone,
    },
  ];
}

/**
 * Local, push-free travel pace comparing current clock against scheduled departures & buffers.
 */
export function evaluateLocalTravelPace(
  route: ComputedRoute,
  travelDate: string,
  nowMs: number,
  personalProfile: PersonalProfile,
  nodeMap?: Map<string, KnowledgeNode>
): LocalTravelPace {
  if (!route.legs.length) {
    return {
      status: 'pre_departure',
      headline: 'Keine Etappen geladen',
      subline: 'Bitte zuerst eine Route wählen.',
      minutesToNextEvent: null,
    };
  }

  const legTimes: Array<{ leg: RouteLeg; depMs: number; arrMs: number }> = [];
  let cursorMs: number | null = null;
  for (const leg of route.legs) {
    let depMs = parseLocalDateTimeMs(travelDate, leg.departTime);
    if (depMs === null) {
      return {
        status: 'pre_departure',
        headline: 'Geplante Abfahrt bereit',
        subline: `Start ${route.departTime} Uhr · Ankunft ${route.arriveTime} Uhr`,
        minutesToNextEvent: null,
      };
    }
    if (cursorMs !== null && depMs < cursorMs - 6 * 3600_000) {
      depMs += 24 * 3600_000;
    }
    const arrMs = depMs + Math.max(1, leg.durationMin) * 60_000;
    legTimes.push({ leg, depMs, arrMs });
    cursorMs = arrMs;
  }

  const firstDep = legTimes[0].depMs;
  const lastArr = legTimes[legTimes.length - 1].arrMs;

  // Locate next upcoming transfer (whose departure hasn't passed)
  let nextTransfer: LocalTravelPace['nextTransfer'];
  for (let i = 1; i < legTimes.length; i += 1) {
    const prev = legTimes[i - 1];
    const curr = legTimes[i];
    if (!curr.leg.transferBefore) continue;
    if (nowMs <= curr.depMs + 2 * 60_000) {
      const assessment = evaluateTransferBuffer(
        curr.leg.transferBefore.bufferMin,
        personalProfile,
        curr.leg.transferBefore.elevatorStatus
      );
      const hubNode = nodeMap?.get(curr.leg.transferBefore.hubId);
      const hubCoords: [number, number] =
        hubNode?.coordinates || curr.leg.geometry[0] || [7.8414, 47.9977];
      nextTransfer = {
        hubId: curr.leg.transferBefore.hubId,
        hubName: curr.leg.transferBefore.hubName,
        hubCoords,
        plannedArrival: prev.leg.arriveTime,
        plannedDeparture: curr.leg.departTime,
        plannedBufferMin: curr.leg.transferBefore.bufferMin,
        remainingMinutesToDeparture: Math.round((curr.depMs - nowMs) / 60_000),
        bufferLevel: assessment.level,
      };
      break;
    }
  }

  if (nowMs < firstDep) {
    const mins = Math.max(0, Math.round((firstDep - nowMs) / 60_000));
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    const waitLabel = hrs > 0 ? `${hrs} Std. ${rem} Min.` : `${mins} Min.`;
    return {
      status: 'pre_departure',
      headline: `Abfahrt in ${waitLabel}`,
      subline: `Geplant ${route.departTime} → ${route.arriveTime} Uhr${
        nextTransfer ? ` · Nächster Umstieg: ${nextTransfer.hubName} (${nextTransfer.plannedBufferMin} Min.)` : ''
      }`,
      minutesToNextEvent: mins,
      nextTransfer,
    };
  }

  if (nowMs > lastArr) {
    return {
      status: 'completed',
      headline: 'Reise abgeschlossen',
      subline: `Geplante Ankunft war ${route.arriveTime} Uhr · Ruhiges Feedback verfügbar.`,
      minutesToNextEvent: 0,
    };
  }

  // Check if currently in an active transfer window between two legs
  for (let i = 1; i < legTimes.length; i += 1) {
    const prev = legTimes[i - 1];
    const curr = legTimes[i];
    if (!curr.leg.transferBefore) continue;
    if (nowMs >= prev.arrMs - 2 * 60_000 && nowMs <= curr.depMs + 2 * 60_000) {
      const minsLeft = Math.round((curr.depMs - nowMs) / 60_000);
      const assessment = evaluateTransferBuffer(
        curr.leg.transferBefore.bufferMin,
        personalProfile,
        curr.leg.transferBefore.elevatorStatus
      );
      const isTightNow = minsLeft < assessment.recommendedMin || assessment.level === 'tight';
      return {
        status: isTightNow ? 'tight_now' : 'transfer_now',
        headline: isTightNow
          ? `Knapper Umstieg in ${curr.leg.transferBefore.hubName}`
          : `Umstieg in ${curr.leg.transferBefore.hubName}`,
        subline:
          minsLeft >= 0
            ? `Weiterfahrt in ${minsLeft} Min. (${curr.leg.departTime} Uhr) · Puffer ${curr.leg.transferBefore.bufferMin} Min.`
            : `Plan-Abfahrt ${curr.leg.departTime} Uhr überschritten – Plan B prüfen.`,
        minutesToNextEvent: minsLeft,
        nextTransfer,
      };
    }
  }

  // Active leg
  const activeEntry = legTimes.find((lt) => nowMs >= lt.depMs && nowMs <= lt.arrMs);
  const minsToArr = activeEntry ? Math.max(0, Math.round((activeEntry.arrMs - nowMs) / 60_000)) : null;
  return {
    status: nextTransfer?.bufferLevel === 'tight' ? 'tight_now' : 'on_track',
    headline: nextTransfer
      ? `Im Plan · Nächster Umstieg ${nextTransfer.hubName}`
      : 'Im Plan auf der letzten Etappe',
    subline: nextTransfer
      ? `Puffer ${nextTransfer.plannedBufferMin} Min. (${nextTransfer.plannedArrival} → ${nextTransfer.plannedDeparture} Uhr)`
      : `Noch ca. ${minsToArr ?? 0} Min. bis Zielankunft ${route.arriveTime} Uhr.`,
    minutesToNextEvent: minsToArr,
    nextTransfer,
  };
}

/**
 * Evaluates user proximity to the next transfer hub (pure Haversine, no tracking/server).
 */
export function evaluateHubProximity(
  userCoords: [number, number],
  hubCoords: [number, number],
  hubName: string
): HubProximityResult {
  const rawKm = haversineDistanceKm(userCoords, hubCoords);
  const distanceKm = Number(rawKm.toFixed(rawKm < 1 ? 2 : 1));
  if (rawKm <= 0.35) {
    return {
      distanceKm,
      zone: 'at_hub',
      label: `Am Hub ${hubName} (${Math.round(rawKm * 1000)} m)`,
    };
  }
  if (rawKm <= 2.5) {
    return {
      distanceKm,
      zone: 'approaching',
      label: `Annäherung an ${hubName} (${distanceKm.toFixed(1)} km)`,
    };
  }
  return {
    distanceKm,
    zone: 'en_route',
    label: `Noch ${distanceKm.toFixed(1)} km bis ${hubName}`,
  };
}

export type MobileSheetSnap = 'peek' | 'half' | 'full';

/**
 * Deterministic state transitions for the mobile bottom sheet.
 * `toggle_map` always minimizes back to `peek` from `half` or `full` (never a no-op).
 */
export function resolveMobileSheetSnap(
  current: MobileSheetSnap,
  action: 'toggle_map' | 'cycle_handle' | 'drag_up' | 'drag_down'
): MobileSheetSnap {
  if (action === 'toggle_map') {
    return current === 'peek' ? 'half' : 'peek';
  }
  if (action === 'cycle_handle') {
    if (current === 'peek') return 'half';
    if (current === 'half') return 'full';
    return 'half';
  }
  if (action === 'drag_up') {
    return current === 'peek' ? 'half' : 'full';
  }
  return current === 'full' ? 'half' : 'peek';
}

/**
 * Clear, non-redundant label for the sheet drag handle (never duplicates the "Karte" button).
 */
export function getMobileSheetHandleLabel(snap: MobileSheetSnap): string {
  if (snap === 'peek') return 'Hochziehen';
  if (snap === 'half') return 'Vollansicht';
  return 'Halbe Ansicht';
}

export type LiveStepPhase = 'ride' | 'transfer' | 'bike_stage' | 'feedback';

/**
 * Maps a Live-mode step to its consistent phase & German display label.
 */
export function getLiveStepPhaseMeta(
  kind: 'leg' | 'transfer' | 'post_transfer_feedback',
  leg?: RouteLeg,
  isFinalArrival = false
): { phase: LiveStepPhase; label: string } {
  if (kind === 'transfer') {
    return { phase: 'transfer', label: 'Umstieg' };
  }
  if (kind === 'post_transfer_feedback') {
    return { phase: 'feedback', label: isFinalArrival ? 'Abschluss' : 'Im Zug' };
  }
  if (leg?.mode === 'bike') {
    return { phase: 'bike_stage', label: 'Rad-Etappe' };
  }
  return { phase: 'ride', label: 'Fahrt' };
}

