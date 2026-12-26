import type {
  AssistLevel,
  ComputedRoute,
  FitnessLevel,
  KnowledgeNode,
  PersonalProfile,
  TourSequence,
  VehicleType,
} from '../types/graph';

const STORAGE_KEY_PROFILE = 'spurwechsel_personal_profile_v1';

const GRAVITY = 9.81;
const AIR_DENSITY_BASE = 1.225;
const DRIVETRAIN_EFF = 0.945;
const DUAL_BATTERY_EXTRA_KG = 4.0;
const CUTOFF_KMH = 25;

export interface VehicleSpec {
  id: VehicleType;
  label: string;
  shortLabel: string;
  maxLengthCm: number;
  defaultWeightKg: number;
  crr: number;
  cda: number;
  defaultElectric: boolean;
  canToggleElectric: boolean;
  extraTransferBufferMin: number;
  handLuggageFree: boolean;
  railSummary: string;
  elevatorHint: string;
}

export const VEHICLE_SPECS: Record<VehicleType, VehicleSpec> = {
  folding_handluggage: {
    id: 'folding_handluggage',
    label: 'Faltrad (klappbar, Handgepäck)',
    shortLabel: 'Faltrad',
    maxLengthCm: 75,
    defaultWeightKg: 12,
    crr: 0.0062,
    cda: 0.56,
    defaultElectric: false,
    canToggleElectric: true,
    extraTransferBufferMin: -3,
    handLuggageFree: true,
    railSummary:
      'Gefaltet kostenlos als Handgepäck in DB (ICE/IC/RE), SBB & SNCF (TGV/TER) – keine Radkarte & keine Reservation nötig.',
    elevatorHint: 'Passt in jeden Aufzug und lässt sich über kurze Treppen tragen.',
  },
  standard_bike: {
    id: 'standard_bike',
    label: 'Standard-Fahrrad (≤ 185 cm)',
    shortLabel: 'Standard-Rad',
    maxLengthCm: 185,
    defaultWeightKg: 14,
    crr: 0.0058,
    cda: 0.52,
    defaultElectric: false,
    canToggleElectric: false,
    extraTransferBufferMin: 0,
    handLuggageFree: false,
    railSummary:
      'Reguläre Fahrradmitnahme: bwegt ab 9 Uhr/WE kostenlos, TER kostenlos, SBB Velotagespass (CHF 15), ICE/IC reservierungspflichtig.',
    elevatorHint: 'Standard-Bahnhofsaufzüge problemlos nutzbar.',
  },
  ebike: {
    id: 'ebike',
    label: 'E-Bike (≤ 199 cm, ~24 kg)',
    shortLabel: 'E-Bike',
    maxLengthCm: 199,
    defaultWeightKg: 24,
    crr: 0.0068,
    cda: 0.58,
    defaultElectric: true,
    canToggleElectric: false,
    extraTransferBufferMin: 3,
    handLuggageFree: false,
    railSummary:
      'Reguläre Radmitnahme – aber Hängehaken im ICE/IC sind bei >22 kg & breiten Reifen oft schwierig; Niederflur-RE/S-Bahn/TER bevorzugen.',
    elevatorHint: 'Aufzug/Rampe zwingend empfehlenswert (+3 Min. Umstiegspuffer).',
  },
  compact_cargo_185: {
    id: 'compact_cargo_185',
    label: 'Kompakt-Cargo bis 185 cm (z. B. Omnium Mini-Max)',
    shortLabel: 'Kompakt-Cargo ≤185',
    maxLengthCm: 185,
    defaultWeightKg: 26,
    crr: 0.0078,
    cda: 0.64,
    defaultElectric: true,
    canToggleElectric: true,
    extraTransferBufferMin: 5,
    handLuggageFree: false,
    railSummary:
      'Kompakt-Cargo ≤ 185 cm passt meist in bwegt-RE/S-Bahn-Mehrzweckabteile, TER & SBB-Niederflur-Regios; ICE-Haken & TGV meiden!',
    elevatorHint: 'Aufzug-Kabinenlänge (≥ 200 cm) & stufenfreien Einstieg prüfen (+5 Min. Puffer).',
  },
  long_bike_199: {
    id: 'long_bike_199',
    label: 'Langes Fahrrad bis 199 cm (XL / Bikepacking)',
    shortLabel: 'Rad ≤199 cm',
    maxLengthCm: 199,
    defaultWeightKg: 15,
    crr: 0.0064,
    cda: 0.54,
    defaultElectric: false,
    canToggleElectric: true,
    extraTransferBufferMin: 3,
    handLuggageFree: false,
    railSummary:
      'Bis 199 cm noch innerhalb der üblichen Bahn-Längengrenze (200 cm); bei SBB-Haken & beladenen Taschen etwas mehr Rangierzeit einplanen.',
    elevatorHint: 'In engen 200-cm-Aufzügen diagonal einfahren (+3 Min. Puffer).',
  },
};

export const VEHICLE_ORDER: VehicleType[] = [
  'folding_handluggage',
  'standard_bike',
  'ebike',
  'compact_cargo_185',
  'long_bike_199',
];

export const FITNESS_SPECS: Record<
  FitnessLevel,
  { id: FitnessLevel; label: string; watts: number; desc: string }
> = {
  locker: { id: 'locker', label: 'Locker', watts: 80, desc: 'Entspanntes Genusstempo (~80 W)' },
  moderat: { id: 'moderat', label: 'Moderat', watts: 145, desc: 'Flottes Tourentempo (~145 W)' },
  ballern: { id: 'ballern', label: 'Sportlich', watts: 230, desc: 'Kräftig & zügig (~230 W)' },
};

export const ASSIST_SPECS: Record<
  AssistLevel,
  { id: AssistLevel; label: string; factor: number; maxMechW: number; shortDesc: string }
> = {
  eco: { id: 'eco', label: 'Eco', factor: 0.72, maxMechW: 200, shortDesc: '~72 % Support' },
  tour: { id: 'tour', label: 'Tour', factor: 1.4, maxMechW: 320, shortDesc: '~140 % Support' },
  sport: { id: 'sport', label: 'Sport', factor: 2.2, maxMechW: 430, shortDesc: '~220 % Support' },
  sport_plus: {
    id: 'sport_plus',
    label: 'Sport+',
    factor: 3.0,
    maxMechW: 510,
    shortDesc: '~300 % Support',
  },
  boost: { id: 'boost', label: 'Boost', factor: 3.8, maxMechW: 600, shortDesc: '~380 % Peak' },
};

export const ASSIST_ORDER: AssistLevel[] = ['eco', 'tour', 'sport', 'sport_plus', 'boost'];

export const QUICK_PROFILE_PRESETS: Array<{
  id: string;
  label: string;
  patch: Partial<PersonalProfile>;
}> = [
  {
    id: 'omnium-minimax',
    label: 'Omnium Mini-Max (720 Wh · M510)',
    patch: {
      vehicleType: 'compact_cargo_185',
      isElectric: true,
      bikeWeightKg: 26,
      luggageWeightKg: 10,
      batteryWh: 720,
      dualBattery: false,
      assistMode: 'tour',
      chargerAmps: 5,
    },
  },
  {
    id: 'faltrad-handgepaeck',
    label: 'Faltrad (Handgepäck)',
    patch: {
      vehicleType: 'folding_handluggage',
      isElectric: false,
      bikeWeightKg: 12,
      luggageWeightKg: 5,
    },
  },
  {
    id: 'ebike-touring',
    label: 'E-Bike Touring (625 Wh)',
    patch: {
      vehicleType: 'ebike',
      isElectric: true,
      bikeWeightKg: 24,
      luggageWeightKg: 8,
      batteryWh: 625,
      dualBattery: false,
      assistMode: 'tour',
      chargerAmps: 4,
    },
  },
  {
    id: 'gravel-199',
    label: 'Gravel / Bikepacking (≤199 cm)',
    patch: {
      vehicleType: 'long_bike_199',
      isElectric: false,
      bikeWeightKg: 11,
      luggageWeightKg: 8,
    },
  },
  {
    id: 'standard-bike',
    label: 'Standard-Rad (Bio)',
    patch: {
      vehicleType: 'standard_bike',
      isElectric: false,
      bikeWeightKg: 14,
      luggageWeightKg: 5,
    },
  },
];

export function getDefaultPersonalProfile(): PersonalProfile {
  return {
    vehicleType: 'standard_bike',
    isElectric: false,
    fitnessLevel: 'moderat',
    humanPowerW: 145,
    riderWeightKg: 78,
    bikeWeightKg: 14,
    luggageWeightKg: 6,
    batteryWh: 720,
    dualBattery: false,
    startSocPct: 100,
    reserveSocPct: 15,
    assistMode: 'tour',
    chargerAmps: 4,
    tempC: 15,
  };
}

export function loadPersonalProfile(): PersonalProfile {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PROFILE);
    if (!raw) return getDefaultPersonalProfile();
    const parsed = JSON.parse(raw);
    return {
      ...getDefaultPersonalProfile(),
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
    };
  } catch {
    return getDefaultPersonalProfile();
  }
}

export function savePersonalProfile(profile: PersonalProfile): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY_PROFILE,
      JSON.stringify({
        ...profile,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function getTotalSystemMassKg(profile: PersonalProfile): number {
  const dualExtra = profile.isElectric && profile.dualBattery ? DUAL_BATTERY_EXTRA_KG : 0;
  return Math.max(45, profile.riderWeightKg + profile.bikeWeightKg + profile.luggageWeightKg + dualExtra);
}

// Temperature-dependent usable capacity factor (13S 48V Li-Ion, matching omnium-range)
export function batteryTempFactor(tempC: number): number {
  if (tempC >= 18) return 1.0;
  if (tempC >= 5) return 1.0 - (18 - tempC) * 0.008;
  if (tempC >= -5) return 0.896 - (5 - tempC) * 0.015;
  return 0.72;
}

export function getUsableBatteryWh(profile: PersonalProfile): number {
  const nominal = profile.batteryWh * (profile.dualBattery ? 2 : 1);
  return Math.round(nominal * batteryTempFactor(profile.tempC));
}

function airDensity(tempC: number): number {
  return AIR_DENSITY_BASE * (288.15 / (273.15 + Math.max(-20, Math.min(45, tempC))));
}

function motorEfficiency(mechW: number, speedMs: number): number {
  if (mechW <= 5) return 0.78;
  let eff = 0.81;
  if (mechW < 100) eff -= 0.04 * (1 - mechW / 100);
  if (mechW > 420) eff -= 0.04 * ((mechW - 420) / 200);
  if (speedMs < 3.0) eff -= 0.04;
  return Math.max(0.71, Math.min(0.83, eff));
}

/**
 * 48V Li-Ion CC/CV Charging Time Calculator (matching omnium-range physics.js)
 */
export function calculateChargeTimeMinutes(
  fromSocPct: number,
  toSocPct: number,
  batteryWh: number,
  chargerAmps: number,
  isDualMode: boolean
): number {
  const startPct = Math.max(0, Math.min(100, fromSocPct));
  const endPct = Math.max(startPct, Math.min(100, toSocPct));
  if (endPct <= startPct) return 0;

  const avgChargeVoltage = 51.0;
  const ccPowerW = Math.max(60, chargerAmps * avgChargeVoltage * 0.93);
  const totalNominalWh = batteryWh * (isDualMode ? 2 : 1);

  const ccEnd = Math.min(endPct, 80);
  const ccDeltaPct = Math.max(0, ccEnd - startPct);
  const cvStart = Math.max(startPct, 80);
  const cvDeltaPct = Math.max(0, endPct - cvStart);

  const ccWh = (ccDeltaPct / 100) * totalNominalWh;
  const cvWh = (cvDeltaPct / 100) * totalNominalWh;

  const ccHours = ccWh / ccPowerW;
  const cvHours = cvWh / (ccPowerW * 0.46);
  return Math.round((ccHours + cvHours) * 60);
}

/**
 * Solve equilibrium speed (m/s) & electrical power draw for a given gradient
 */
function solveSegmentEquilibrium(
  grade: number,
  profile: PersonalProfile,
  assistOverride?: AssistLevel
): { speedMs: number; motorElecW: number } {
  const spec = VEHICLE_SPECS[profile.vehicleType];
  const totalMassKg = getTotalSystemMassKg(profile);
  const rho = airDensity(profile.tempC);
  const sinA = Math.sin(Math.atan(grade));
  const cosA = Math.cos(Math.atan(grade));

  const resistanceForce = (vMs: number) => {
    const fGrav = totalMassKg * GRAVITY * sinA;
    const fRoll = totalMassKg * GRAVITY * spec.crr * cosA;
    const fAero = 0.5 * rho * spec.cda * vMs * Math.abs(vMs);
    return fGrav + fRoll + fAero;
  };

  // Downhill coasting
  if (grade < -0.025) {
    let lo = 3.5;
    let hi = 10.5; // ~38 km/h safe touring descent
    for (let i = 0; i < 18; i++) {
      const mid = 0.5 * (lo + hi);
      if (resistanceForce(mid) * mid < 30 * DRIVETRAIN_EFF) lo = mid;
      else hi = mid;
    }
    return {
      speedMs: Math.max(4.5, Math.min(10.5, 0.5 * (lo + hi))) * 0.95,
      motorElecW: profile.isElectric ? 6 : 0,
    };
  }

  // Non-electric bike equilibrium
  if (!profile.isElectric) {
    const pAvailWheel = profile.humanPowerW * DRIVETRAIN_EFF;
    let lo = 1.4;
    let hi = 10.0;
    for (let i = 0; i < 22; i++) {
      const mid = 0.5 * (lo + hi);
      if (pAvailWheel > resistanceForce(mid) * mid) lo = mid;
      else hi = mid;
    }
    return {
      speedMs: Math.max(1.4, Math.min(10.0, 0.5 * (lo + hi))) * 0.94,
      motorElecW: 0,
    };
  }

  // Electric bike equilibrium (Bafang M510 / 48V style)
  const modeSpec = ASSIST_SPECS[assistOverride || profile.assistMode];
  const controllerMaxMechW = 14 * 48 * 0.8;
  const uncappedMotorW = Math.min(
    profile.humanPowerW * modeSpec.factor,
    modeSpec.maxMechW,
    controllerMaxMechW
  );
  const cutoffMs = CUTOFF_KMH / 3.6;
  const fAtCutoff = resistanceForce(cutoffMs);
  const pReqAtCutoffCrank = fAtCutoff > 0 ? (fAtCutoff * cutoffMs) / DRIVETRAIN_EFF : 0;

  let vMs = cutoffMs;
  let motorMechW = 0;

  if (profile.humanPowerW + uncappedMotorW <= pReqAtCutoffCrank) {
    motorMechW = uncappedMotorW;
    const pAvailWheel = (profile.humanPowerW + motorMechW) * DRIVETRAIN_EFF;
    let lo = 1.6;
    let hi = cutoffMs;
    for (let i = 0; i < 22; i++) {
      const mid = 0.5 * (lo + hi);
      if (pAvailWheel > resistanceForce(mid) * mid) lo = mid;
      else hi = mid;
    }
    vMs = Math.max(1.6, Math.min(cutoffMs, 0.5 * (lo + hi)));
  } else if (profile.humanPowerW < pReqAtCutoffCrank) {
    vMs = cutoffMs;
    const idealHuman = pReqAtCutoffCrank / (1 + modeSpec.factor);
    const blendedHuman = 0.6 * idealHuman + 0.4 * profile.humanPowerW;
    const actualHuman = Math.min(profile.humanPowerW, Math.max(35, blendedHuman));
    motorMechW = Math.max(0, Math.min(uncappedMotorW, pReqAtCutoffCrank - actualHuman));
  } else {
    // Rider alone exceeds cutoff speed
    const pAvailWheel = profile.humanPowerW * DRIVETRAIN_EFF;
    let lo = cutoffMs;
    let hi = 10.0;
    for (let i = 0; i < 16; i++) {
      const mid = 0.5 * (lo + hi);
      if (pAvailWheel > resistanceForce(mid) * mid) lo = mid;
      else hi = mid;
    }
    vMs = Math.min(10.0, 0.5 * (lo + hi));
    motorMechW = 0;
  }

  const eff = motorEfficiency(motorMechW, vMs);
  const motorElecW = motorMechW > 0 ? motorMechW / eff + 6 : 6;
  return {
    speedMs: vMs * 0.94, // realistic mixed-road stop/corner factor
    motorElecW,
  };
}

export interface StageEnergyEstimate {
  durationMin: number;
  durationH: number;
  avgSpeedKmh: number;
  isElectric: boolean;
  energyWh: number;
  whPerKm: number;
  usableBatteryWh: number;
  startSocPct: number;
  endSocPct: number;
  status: 'bio' | 'ok' | 'tight' | 'charge_needed';
  chargeMinutesNeeded: number;
  recommendedLowerAssist?: {
    assistMode: AssistLevel;
    assistLabel: string;
    endSocPct: number;
    energyWh: number;
  };
}

/**
 * Estimates realistic travel time, Wh energy draw, end SoC %, charging time,
 * and smart lower-assist alternative for any cycling stage (distanceKm + elevationGainM).
 */
export function estimateBikeStageWithProfile(
  distanceKm: number,
  elevationGainM: number,
  profile: PersonalProfile,
  overrideStartSocPct?: number,
  assistOverride?: AssistLevel
): StageEnergyEstimate {
  const safeDistKm = Math.max(0.5, distanceKm);
  const safeElevM = Math.max(0, elevationGainM);
  const startSoc = overrideStartSocPct ?? profile.startSocPct;

  // Decompose stage into climb, descent, and flat/rolling distances for realistic gradient physics
  const typicalClimbGrade = safeElevM > 0 ? Math.min(0.085, Math.max(0.032, (safeElevM / (safeDistKm * 1000)) * 2.4)) : 0;
  const climbDistKm =
    safeElevM > 0
      ? Math.min(safeDistKm * 0.55, safeElevM / 1000 / Math.max(0.03, typicalClimbGrade))
      : 0;
  const descentDistKm = Math.min(safeDistKm - climbDistKm, climbDistKm * 0.65);
  const flatDistKm = Math.max(0, safeDistKm - climbDistKm - descentDistKm);

  const climbGrade = climbDistKm > 0.05 ? safeElevM / (climbDistKm * 1000) : 0;
  const descentGrade = descentDistKm > 0.05 ? -climbGrade * 0.7 : 0;

  const segments: Array<{ distKm: number; grade: number }> = [
    { distKm: climbDistKm, grade: climbGrade },
    { distKm: flatDistKm, grade: 0.004 },
    { distKm: descentDistKm, grade: descentGrade },
  ];

  let totalHours = 0;
  let totalWh = 0;

  for (const seg of segments) {
    if (seg.distKm <= 0.01) continue;
    const res = solveSegmentEquilibrium(seg.grade, profile, assistOverride);
    const speedKmh = Math.max(5, res.speedMs * 3.6);
    const hours = seg.distKm / speedKmh;
    totalHours += hours;
    totalWh += res.motorElecW * hours;
  }

  // Add slight stop-and-go energy overhead (~1.05x)
  totalWh = profile.isElectric ? Math.round(totalWh * 1.05) : 0;
  const durationMin = Math.max(5, Math.round(totalHours * 60));
  const durationH = Number(Math.max(0.1, durationMin / 60).toFixed(1));
  const avgSpeedKmh = Number((safeDistKm / Math.max(0.08, totalHours)).toFixed(1));

  if (!profile.isElectric) {
    return {
      durationMin,
      durationH,
      avgSpeedKmh,
      isElectric: false,
      energyWh: 0,
      whPerKm: 0,
      usableBatteryWh: 0,
      startSocPct: 100,
      endSocPct: 100,
      status: 'bio',
      chargeMinutesNeeded: 0,
    };
  }

  const usableWh = Math.max(100, getUsableBatteryWh(profile));
  const usedPct = (totalWh / usableWh) * 100;
  const endSocPct = Math.round(startSoc - usedPct);
  const whPerKm = Number((totalWh / safeDistKm).toFixed(1));

  let status: StageEnergyEstimate['status'] = 'ok';
  let chargeMinutesNeeded = 0;

  if (endSocPct < profile.reserveSocPct) {
    status = 'charge_needed';
    const deficitPct = profile.reserveSocPct + 8 - endSocPct; // charge enough to land comfortably above reserve
    const simulatedMidStopSoc = Math.max(15, Math.min(50, startSoc - usedPct * 0.55));
    const targetSoc = Math.min(90, simulatedMidStopSoc + deficitPct);
    chargeMinutesNeeded = Math.max(
      15,
      calculateChargeTimeMinutes(
        simulatedMidStopSoc,
        targetSoc,
        profile.batteryWh,
        profile.chargerAmps,
        profile.dualBattery
      )
    );
  } else if (endSocPct < profile.reserveSocPct + 12) {
    status = 'tight';
  }

  // Smart Tip (like omnium-range): check if a lower assist level completes the stage without a charging stop!
  let recommendedLowerAssist: StageEnergyEstimate['recommendedLowerAssist'];
  if (!assistOverride && (status === 'charge_needed' || status === 'tight')) {
    const currentIdx = ASSIST_ORDER.indexOf(profile.assistMode);
    for (let i = currentIdx - 1; i >= 0; i--) {
      const candidate = ASSIST_ORDER[i];
      const alt = estimateBikeStageWithProfile(
        safeDistKm,
        safeElevM,
        profile,
        startSoc,
        candidate
      );
      if (alt.endSocPct >= profile.reserveSocPct + 5) {
        recommendedLowerAssist = {
          assistMode: candidate,
          assistLabel: ASSIST_SPECS[candidate].label,
          endSocPct: alt.endSocPct,
          energyWh: alt.energyWh,
        };
        break;
      }
    }
  }

  return {
    durationMin,
    durationH,
    avgSpeedKmh,
    isElectric: true,
    energyWh: totalWh,
    whPerKm,
    usableBatteryWh: usableWh,
    startSocPct: startSoc,
    endSocPct,
    status,
    chargeMinutesNeeded,
    recommendedLowerAssist,
  };
}

export interface RouteProfileAssessment {
  vehicleSpec: VehicleSpec;
  railStatus: 'optimal' | 'caution' | 'warning';
  railAdvice: string[];
  extraTransferMin: number;
  bikeTotalDistanceKm: number;
  bikeTotalElevationM: number;
  personalBikeDurationMin: number;
  batteryEstimate: StageEnergyEstimate | null;
}

export function evaluateRouteForProfile(
  route: ComputedRoute,
  profile: PersonalProfile,
  nodeMap: Map<string, KnowledgeNode>
): RouteProfileAssessment {
  const spec = VEHICLE_SPECS[profile.vehicleType];
  const railLegs = route.legs.filter(
    (l) => l.mode === 'rail' || l.mode === 'sbahn' || l.mode === 'bus'
  );
  const bikeLegs = route.legs.filter((l) => l.mode === 'bike');
  const railAdvice: string[] = [];
  let railStatus: RouteProfileAssessment['railStatus'] = 'optimal';

  const hasLongDistanceTrain = railLegs.some((l) =>
    /\b(ICE|IC|EC|TGV)\b/i.test(l.lineName)
  );
  const hasBus = railLegs.some((l) => l.mode === 'bus');
  const hasCautionElevator = route.legs.some((l) => {
    if (l.transferBefore?.elevatorStatus === 'caution') return true;
    const fromN = nodeMap.get(l.fromNodeId);
    const toN = nodeMap.get(l.toNodeId);
    return fromN?.elevator_status === 'caution' || toN?.elevator_status === 'caution';
  });

  if (railLegs.length > 0) {
    if (spec.handLuggageFree) {
      railAdvice.push(
        'Faltrad als Handgepäck: Kostenlos & ohne Reservierung in allen Zügen dieser Verbindung (auch ICE/IC/TGV/SBB).'
      );
    } else if (profile.vehicleType === 'compact_cargo_185') {
      railStatus = hasLongDistanceTrain || hasBus ? 'warning' : 'caution';
      if (hasLongDistanceTrain) {
        railAdvice.push(
          'Achtung (Kompakt-Cargo ≤ 185 cm): Fernverkehrs-Hängehaken (ICE/IC/TGV) sind ungeeignet – auf Niederflur-RE, S-Bahn, TER oder SBB Regio ausweichen!'
        );
      } else {
        railAdvice.push(
          'Kompakt-Cargo ≤ 185 cm: Passt in die Mehrzweckabteile von RE, S-Bahn, TER & SBB Regio (+5 Min. Umstiegspuffer empfohlen).'
        );
      }
      if (hasCautionElevator) {
        railAdvice.push(
          'Aufzugs-Hinweis: Mindestens ein Bahnhof auf der Route hat eingeschränkte Aufzug-/Rampen-Situation – bei ~26 kg Cargo unbedingt einplanen.'
        );
      }
    } else if (profile.vehicleType === 'ebike') {
      if (hasLongDistanceTrain || hasCautionElevator) {
        railStatus = 'caution';
      }
      if (hasLongDistanceTrain) {
        railAdvice.push(
          `E-Bike (~${profile.bikeWeightKg} kg): Hängehaken im ICE/IC sind bei schwerem E-Bike mühsam – bodenstehende Plätze oder RE/SBB Regio bevorzugen.`
        );
      }
      if (hasCautionElevator) {
        railAdvice.push(
          'Aufzug/Stufen: Auf mindestens einem Hub auf der Route eingeschränkte Barrierefreiheit für schwere E-Bikes.'
        );
      }
    } else if (profile.vehicleType === 'long_bike_199') {
      if (hasCautionElevator) {
        railStatus = 'caution';
        railAdvice.push(
          'Rad bis 199 cm: Aufzug-Kabinenlänge am Umstiegsbahnhof knapp – diagonal einfahren (+3 Min. Puffer).'
        );
      }
    }
    if (hasBus && !spec.handLuggageFree) {
      railStatus = 'warning';
      railAdvice.push(
        'Bus-Abschnitt enthalten: Fahrradmitnahme im Linienbus meist stark begrenzt oder bei Cargo/E-Bike ausgeschlossen.'
      );
    }
  }

  const bikeTotalDistanceKm = Number(
    bikeLegs.reduce((sum, l) => sum + l.distanceKm, 0).toFixed(1)
  );
  const bikeTotalElevationM = bikeLegs.reduce((sum, l) => sum + l.elevationGainM, 0);

  let batteryEstimate: StageEnergyEstimate | null = null;
  let personalBikeDurationMin = 0;

  if (bikeTotalDistanceKm > 0) {
    const est = estimateBikeStageWithProfile(
      bikeTotalDistanceKm,
      bikeTotalElevationM,
      profile
    );
    personalBikeDurationMin = est.durationMin;
    if (profile.isElectric) {
      batteryEstimate = est;
    }
  }

  return {
    vehicleSpec: spec,
    railStatus,
    railAdvice,
    extraTransferMin: spec.extraTransferBufferMin,
    bikeTotalDistanceKm,
    bikeTotalElevationM,
    personalBikeDurationMin,
    batteryEstimate,
  };
}

/**
 * Walks through all weekend tour sequences in order:
 * simulates battery drain across consecutive bike_stage sequences and overnight recharging!
 */
export function simulateWeekendTourBattery(
  sequences: TourSequence[],
  profile: PersonalProfile
): Record<string, StageEnergyEstimate> {
  const ordered = [...sequences].sort((a, b) => a.order - b.order);
  const result: Record<string, StageEnergyEstimate> = {};
  let currentSoc = profile.startSocPct;

  for (const seq of ordered) {
    if (seq.kind === 'overnight') {
      // Assume overnight charging at hut / camping / gîte resets battery to 100%
      currentSoc = 100;
      continue;
    }
    if (seq.kind === 'bike_stage') {
      const est = estimateBikeStageWithProfile(
        seq.distance_km || 25,
        seq.elevation_gain_m || 300,
        profile,
        currentSoc
      );
      result[seq.id] = est;
      if (profile.isElectric) {
        currentSoc = Math.max(0, est.endSocPct);
      }
    }
  }

  return result;
}
