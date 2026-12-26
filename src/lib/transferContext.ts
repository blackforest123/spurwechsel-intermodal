import type {
  ComputedRoute,
  CountryCode,
  ElevatorStatus,
  KnowledgeNode,
  RouteLeg,
} from '../types/graph';

export type StatusTone = 'ok' | 'warn' | 'danger' | 'neutral';

export interface PrimaryStatusItem {
  key: 'transfer' | 'bike' | 'accessibility';
  label: string;
  value: string;
  tone: StatusTone;
}

export type JourneyCalmPhase =
  | 'transfer_window'
  | 'in_transit'
  | 'post_trip'
  | 'pre_trip_calm';

export interface ContextFeedbackPrompt {
  /** Whether the app should stay completely silent (active transfer / boarding stress window) */
  silent: boolean;
  phase: JourneyCalmPhase;
  hubId: string;
  hubName: string;
  hubNode?: KnowledgeNode;
  coordinates: [number, number];
  country: CountryCode;
  kicker: string;
  question: string;
}

const ELEVATOR_SHORT_LABELS: Record<ElevatorStatus, { value: string; tone: StatusTone }> = {
  step_free: { value: 'Ebenerdig', tone: 'ok' },
  ramp_only: { value: 'Rampen', tone: 'ok' },
  operational: { value: 'Aufzug aktiv', tone: 'ok' },
  caution: { value: 'Aufzug prüfen', tone: 'warn' },
};

export function formatBikeRatingShort(rating: number): { value: string; tone: StatusTone } {
  if (rating >= 4.2) return { value: 'Sehr gut', tone: 'ok' };
  if (rating >= 3.6) return { value: 'Gut', tone: 'ok' };
  if (rating >= 3.0) return { value: 'Prüfen', tone: 'warn' };
  return { value: 'Eingeschränkt', tone: 'danger' };
}

export function formatElevatorShort(status: ElevatorStatus): { value: string; tone: StatusTone } {
  return ELEVATOR_SHORT_LABELS[status] || { value: 'Prüfen', tone: 'warn' };
}

/**
 * Exactly 3 primary status items per Hub (Rule 2: Umsteigezeit, Fahrradmitnahme, Aufzug/Barrierefreiheit).
 */
export function getHubPrimaryStatus(
  node: KnowledgeNode,
  effectiveBikeRating: number
): [PrimaryStatusItem, PrimaryStatusItem, PrimaryStatusItem] {
  const bike = formatBikeRatingShort(effectiveBikeRating);
  const access = formatElevatorShort(node.elevator_status);
  const transferMin =
    node.type === 'hub'
      ? `${node.recommended_transfer_min.bike} Min. Rad`
      : `${node.recommended_transfer_min.walk} Min.`;

  return [
    {
      key: 'transfer',
      label: 'Umsteigezeit',
      value: transferMin,
      tone: 'neutral',
    },
    {
      key: 'bike',
      label: 'Fahrradmitnahme',
      value: bike.value,
      tone: bike.tone,
    },
    {
      key: 'accessibility',
      label: 'Aufzug / Zugang',
      value: access.value,
      tone: access.tone,
    },
  ];
}

/**
 * Exactly 3 primary status items for a transfer card inside an itinerary leg.
 */
export function getTransferPrimaryStatus(
  transfer: NonNullable<RouteLeg['transferBefore']>
): [PrimaryStatusItem, PrimaryStatusItem, PrimaryStatusItem] {
  const bike = formatBikeRatingShort(transfer.bikeRating);
  const access = formatElevatorShort(transfer.elevatorStatus);
  return [
    {
      key: 'transfer',
      label: 'Umsteigezeit',
      value: `${transfer.bufferMin} Min.`,
      tone: transfer.bufferMin >= 8 ? 'ok' : 'warn',
    },
    {
      key: 'bike',
      label: 'Fahrradmitnahme',
      value: bike.value,
      tone: bike.tone,
    },
    {
      key: 'accessibility',
      label: 'Aufzug / Zugang',
      value: access.value,
      tone: access.tone,
    },
  ];
}

function parseLocalDateTimeMs(dateIso: string, hhmm: string): number | null {
  const dateParts = dateIso.split('-').map(Number);
  const timeParts = hhmm.split(':').map(Number);
  if (dateParts.length !== 3 || timeParts.length < 2) return null;
  const [y, m, d] = dateParts;
  const [hh, mm] = timeParts;
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

/**
 * Evaluates whether MODUM should stay completely silent (active transfer / boarding window)
 * or may display a calm, non-blocking 1-click feedback card.
 *
 * Rules:
 * - Within ±10 minutes of any transfer arrival/departure OR within 0..8 minutes before initial departure:
 *   ALWAYS silent (no feedback interruptions during stressful transfers).
 * - While settled on a train (>10 min away from transfers) or after arrival, or during relaxed future planning:
 *   eligible for a single non-blocking 1-click card.
 */
export function evaluateFeedbackContext(
  route: ComputedRoute | null,
  travelDate: string,
  nodeMap: Map<string, KnowledgeNode>,
  nowMs: number = Date.now()
): ContextFeedbackPrompt | null {
  if (!route || route.legs.length === 0) return null;

  const TRANSFER_QUIET_MS = 10 * 60_000;
  const BOARDING_QUIET_MS = 8 * 60_000;

  // Build absolute timestamps for legs (handling midnight rollover cleanly)
  const legTimes: Array<{ leg: RouteLeg; depMs: number; arrMs: number }> = [];
  let cursorMs: number | null = null;
  for (const leg of route.legs) {
    let depMs = parseLocalDateTimeMs(travelDate, leg.departTime);
    if (depMs === null) return null;
    if (cursorMs !== null && depMs < cursorMs - 6 * 3600_000) {
      depMs += 24 * 3600_000;
    }
    const arrMs = depMs + Math.max(1, leg.durationMin) * 60_000;
    legTimes.push({ leg, depMs, arrMs });
    cursorMs = arrMs;
  }

  const firstDepMs = legTimes[0].depMs;
  const lastArrMs = legTimes[legTimes.length - 1].arrMs;

  // Pick the most relevant hub for feedback (first transfer hub, or departure hub, or destination)
  const transferLegs = legTimes.filter((lt) => Boolean(lt.leg.transferBefore));
  const defaultTargetLeg = transferLegs[0] || legTimes[0];
  const defaultHubId = defaultTargetLeg.leg.transferBefore?.hubId || defaultTargetLeg.leg.fromNodeId;
  const defaultHubNode = nodeMap.get(defaultHubId);
  const defaultHubName =
    defaultTargetLeg.leg.transferBefore?.hubName ||
    defaultHubNode?.short_name ||
    defaultTargetLeg.leg.fromLabelOverride ||
    'Bahnhof';
  const defaultCoords: [number, number] =
    defaultHubNode?.coordinates ||
    defaultTargetLeg.leg.geometry[0] ||
    [7.8414, 47.9977];
  const defaultCountry = defaultHubNode?.country || route.countries[0] || 'DE';

  // 1. Check boarding stress window right before first departure (-2..+8 min before start)
  const msUntilFirstDep = firstDepMs - nowMs;
  if (msUntilFirstDep <= BOARDING_QUIET_MS && msUntilFirstDep >= -2 * 60_000) {
    return {
      silent: true,
      phase: 'transfer_window',
      hubId: defaultHubId,
      hubName: defaultHubName,
      hubNode: defaultHubNode,
      coordinates: defaultCoords,
      country: defaultCountry,
      kicker: 'Ruhiger Umstiegs-Modus',
      question: '',
    };
  }

  // 2. Check active transfer windows (±10 min around every transfer hub arrival/departure)
  for (let i = 1; i < legTimes.length; i += 1) {
    const prev = legTimes[i - 1];
    const curr = legTimes[i];
    if (!curr.leg.transferBefore) continue;
    const windowStart = prev.arrMs - TRANSFER_QUIET_MS;
    const windowEnd = curr.depMs + TRANSFER_QUIET_MS;
    if (nowMs >= windowStart && nowMs <= windowEnd) {
      return {
        silent: true,
        phase: 'transfer_window',
        hubId: curr.leg.transferBefore.hubId,
        hubName: curr.leg.transferBefore.hubName,
        hubNode: nodeMap.get(curr.leg.transferBefore.hubId),
        coordinates:
          nodeMap.get(curr.leg.transferBefore.hubId)?.coordinates || curr.leg.geometry[0] || defaultCoords,
        country: nodeMap.get(curr.leg.transferBefore.hubId)?.country || defaultCountry,
        kicker: 'Ruhiger Umstiegs-Modus',
        question: '',
      };
    }
  }

  // 3. Relaxed phase: after arrival (post_trip)
  if (nowMs > lastArrMs) {
    const lastLeg = legTimes[legTimes.length - 1].leg;
    const targetHub = transferLegs[transferLegs.length - 1]?.leg.transferBefore;
    const hubId = targetHub?.hubId || lastLeg.toNodeId;
    const hubNode = nodeMap.get(hubId);
    const hubName = targetHub?.hubName || hubNode?.short_name || lastLeg.toLabelOverride || defaultHubName;
    return {
      silent: false,
      phase: 'post_trip',
      hubId,
      hubName,
      hubNode,
      coordinates: hubNode?.coordinates || lastLeg.geometry[lastLeg.geometry.length - 1] || defaultCoords,
      country: hubNode?.country || route.countries[route.countries.length - 1] || defaultCountry,
      kicker: 'Nach der Fahrt · 1-Klick-Rückmeldung',
      question: targetHub
        ? `Wie lief der Umstieg in ${hubName}?`
        : `Wie war die Rad- & Bahnanbindung in ${hubName}?`,
    };
  }

  // 4. Relaxed phase: cruising inside a rail/bus leg well away from transfers
  if (nowMs > firstDepMs && nowMs <= lastArrMs) {
    const activeLeg = legTimes.find((lt) => nowMs >= lt.depMs && nowMs <= lt.arrMs);
    if (activeLeg && (activeLeg.leg.mode === 'bike' || activeLeg.leg.mode === 'walk')) {
      // Never ask for feedback while actively cycling or walking!
      return {
        silent: true,
        phase: 'transfer_window',
        hubId: defaultHubId,
        hubName: defaultHubName,
        hubNode: defaultHubNode,
        coordinates: defaultCoords,
        country: defaultCountry,
        kicker: 'Unterwegs',
        question: '',
      };
    }
    const lastCompletedTransfer = [...transferLegs]
      .reverse()
      .find((lt) => nowMs > lt.depMs + TRANSFER_QUIET_MS);
    const hubId = lastCompletedTransfer?.leg.transferBefore?.hubId || defaultHubId;
    const hubNode = nodeMap.get(hubId);
    const hubName = lastCompletedTransfer?.leg.transferBefore?.hubName || defaultHubName;
    return {
      silent: false,
      phase: 'in_transit',
      hubId,
      hubName,
      hubNode,
      coordinates: hubNode?.coordinates || defaultCoords,
      country: hubNode?.country || defaultCountry,
      kicker: 'Entspannt im Zug · 1-Klick-Feedback',
      question: `Wie lief der Umstieg in ${hubName}?`,
    };
  }

  // 5. Relaxed pre-trip planning (> 8 min before departure): subtle community pulse for transfer hub
  return {
    silent: false,
    phase: 'pre_trip_calm',
    hubId: defaultHubId,
    hubName: defaultHubName,
    hubNode: defaultHubNode,
    coordinates: defaultCoords,
    country: defaultCountry,
    kicker: 'Community-Erfahrung · 1-Klick',
    question: transferLegs.length > 0
      ? `Kennst du den Umstieg in ${defaultHubName}?`
      : `Wie klappt Rad & Bahn am Startpunkt ${defaultHubName}?`,
  };
}
