import type {
  AssistLevel,
  BikeSharePreference,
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

export const BIKE_SHARE_SPECS: Record<
  BikeSharePreference,
  { id: BikeSharePreference; label: string; shortLabel: string; desc: string }
> = {
  last_mile: {
    id: 'last_mile',
    label: 'Nur letzte Meile',
    shortLabel: 'Letzte Meile',
    desc: 'Möglichst weit per Bahn + kurze Rad-Anfahrt (~1–15 km)',
  },
  balanced: {
    id: 'balanced',
    label: 'Ausgewogen',
    shortLabel: 'Ausgewogen',
    desc: 'Balancierter Mix aus Bahn und mittlerer Radetappe (~10–35 km)',
  },
  high: {
    id: 'high',
    label: 'Hoch (Rad-Erlebnis)',
    shortLabel: 'Hoher Radanteil',
    desc: 'Bahn als Zubringer + bewusst lange, sportliche Radetappen (30–75+ km)',
  },
};

export const BIKE_SHARE_ORDER: BikeSharePreference[] = ['last_mile', 'balanced', 'high'];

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
      bikeSharePreference: 'last_mile',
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
      bikeSharePreference: 'high',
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
    bikeSharePreference: 'balanced',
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
 * Solve equilibrium speed (m/s) & electrical power draw for a given gradient.
 * Calibrated against real-world Bafang M510 / 48V torque-sensor & touring measurements:
 * - Proportional torque-sensor sharing up to cutoff (motorShare = factor / (1 + factor))
 * - Real-world touring/urban/curve speed factor (~0.85 vs wind-tunnel steady-state)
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

  // Downhill coasting (real touring/cargo descending speed ~27-32 km/h incl. curves)
  if (grade < -0.025) {
    let lo = 4.5;
    let hi = 9.2;
    for (let i = 0; i < 16; i++) {
      const mid = 0.5 * (lo + hi);
      if (resistanceForce(mid) * mid < 25 * DRIVETRAIN_EFF) lo = mid;
      else hi = mid;
    }
    return {
      speedMs: Math.max(5.0, Math.min(8.6, 0.5 * (lo + hi))),
      motorElecW: profile.isElectric ? 8 : 0,
    };
  }

  // Non-electric bike equilibrium
  if (!profile.isElectric) {
    const pAvailWheel = profile.humanPowerW * DRIVETRAIN_EFF;
    let lo = 1.4;
    let hi = 9.0;
    for (let i = 0; i < 22; i++) {
      const mid = 0.5 * (lo + hi);
      if (pAvailWheel > resistanceForce(mid) * mid) lo = mid;
      else hi = mid;
    }
    return {
      speedMs: Math.max(1.4, Math.min(8.2, 0.5 * (lo + hi))) * 0.86,
      motorElecW: 0,
    };
  }

  // Electric bike equilibrium (48V mid-drive torque sensor, matching omnium-range M510)
  const modeSpec = ASSIST_SPECS[assistOverride || profile.assistMode];
  const controllerMaxMechW = 14 * 48 * 0.8;
  const uncappedMotorW = Math.min(
    profile.humanPowerW * modeSpec.factor,
    modeSpec.maxMechW,
    controllerMaxMechW
  );
  // Real-world touring cruise ceiling under 25 km/h assist cutoff (~23.8 km/h effective cruise)
  const cutoffMs = (CUTOFF_KMH - 1.2) / 3.6;
  const fAtCutoff = resistanceForce(cutoffMs);
  const pReqAtCutoffCrank = fAtCutoff > 0 ? (fAtCutoff * cutoffMs) / DRIVETRAIN_EFF : 0;

  let vMs = cutoffMs;
  let motorMechW = 0;

  if (profile.humanPowerW + uncappedMotorW <= pReqAtCutoffCrank) {
    // Steep climb or heavy load: full human + motor power, speed drops below cutoff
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
  } else {
    // Cruising at/near cutoff: torque sensor shares required crank power proportionally!
    vMs = cutoffMs;
    const motorShare = modeSpec.factor / (1 + modeSpec.factor);
    motorMechW = Math.min(uncappedMotorW, pReqAtCutoffCrank * motorShare);
  }

  const eff = motorEfficiency(motorMechW, vMs);
  const motorElecW = motorMechW > 0 ? motorMechW / eff + 10 : 10;
  // Real-world average speed factor (junctions, turns, surface changes, micro-stops)
  return {
    speedMs: vMs * 0.85,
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

  // Realistic decomposition into climbs (typical 5-7% in Black Forest / Vosges / Jura),
  // rolling/flat terrain, and controlled descents
  const typicalClimbGrade =
    safeElevM > 0
      ? Math.min(0.085, Math.max(0.048, (safeElevM / (safeDistKm * 1000)) * 3.0))
      : 0;
  const climbDistKm =
    safeElevM > 0
      ? Math.min(safeDistKm * 0.55, safeElevM / 1000 / Math.max(0.045, typicalClimbGrade))
      : 0;
  const descentDistKm = Math.min(safeDistKm - climbDistKm, climbDistKm * 0.55);
  const flatDistKm = Math.max(0, safeDistKm - climbDistKm - descentDistKm);

  const climbGrade = climbDistKm > 0.05 ? safeElevM / (climbDistKm * 1000) : 0;
  const descentGrade = descentDistKm > 0.05 ? -Math.min(0.06, climbGrade * 0.65) : 0;

  const segments: Array<{ distKm: number; grade: number }> = [
    { distKm: climbDistKm, grade: climbGrade },
    { distKm: flatDistKm, grade: 0.006 },
    { distKm: descentDistKm, grade: descentGrade },
  ];

  let totalHours = 0;
  let totalWh = 0;

  for (const seg of segments) {
    if (seg.distKm <= 0.01) continue;
    const res = solveSegmentEquilibrium(seg.grade, profile, assistOverride);
    const speedKmh = Math.max(5.5, res.speedMs * 3.6);
    const hours = seg.distKm / speedKmh;
    totalHours += hours;
    totalWh += res.motorElecW * hours;
  }

  // Real-world stop/acceleration & micro-undulation factor (~1.12x electrical)
  totalWh = profile.isElectric ? Math.round(totalWh * 1.12) : 0;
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
    const deficitPct = profile.reserveSocPct + 8 - endSocPct;
    const simulatedMidStopSoc = Math.max(15, Math.min(45, startSoc - usedPct * 0.55));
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

  // Smart Tip: check if a lower assist level completes the stage without a charging stop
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

function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 9 * 60 + 15;
  return h * 60 + m;
}

function formatHHMM(totalMin: number): string {
  const norm = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  return `${String(Math.floor(norm / 60)).padStart(2, '0')}:${String(norm % 60).padStart(2, '0')}`;
}

/**
 * Synchronizes bike leg durations and vehicle-specific transfer buffers on a ComputedRoute
 * so the route option card, leg timeline, and profile box always show identical, realistic times.
 */
export function applyProfileToRoute(
  route: ComputedRoute,
  profile: PersonalProfile
): ComputedRoute {
  const spec = VEHICLE_SPECS[profile.vehicleType];
  let cursorMin = parseHHMM(route.departTime);
  const startMin = cursorMin;

  const updatedLegs = route.legs.map((leg, idx) => {
    let transferBefore = leg.transferBefore;
    if (transferBefore) {
      const adjustedBuffer = Math.max(
        4,
        transferBefore.bufferMin + spec.extraTransferBufferMin
      );
      transferBefore = {
        ...transferBefore,
        bufferMin: adjustedBuffer,
      };
      if (idx > 0) {
        cursorMin += adjustedBuffer;
      }
    } else if (idx > 0 && leg.liveTransit) {
      // Keep live transit scheduled departure when present
      const scheduledDep = parseHHMM(leg.departTime);
      if (scheduledDep >= cursorMin) cursorMin = scheduledDep;
    }

    let durationMin = leg.durationMin;
    if (leg.mode === 'bike' && leg.distanceKm > 0) {
      const est = estimateBikeStageWithProfile(
        leg.distanceKm,
        leg.elevationGainM,
        profile
      );
      durationMin = est.durationMin;
    }

    const departTime = formatHHMM(cursorMin);
    cursorMin += durationMin;
    const arriveTime = formatHHMM(cursorMin);

    return {
      ...leg,
      durationMin,
      departTime,
      arriveTime,
      transferBefore,
    };
  });

  const totalDurationMin = Math.max(5, cursorMin - startMin);

  return {
    ...route,
    legs: updatedLegs,
    departTime: updatedLegs[0]?.departTime || route.departTime,
    arriveTime: updatedLegs[updatedLegs.length - 1]?.arriveTime || route.arriveTime,
    totalDurationMin,
  };
}

/**
 * Ranks computed intermodal routes according to the user's preferred bike share:
 * - 'last_mile': shortest bike leg + rail (e.g. train to Baiersbronn + 4 km bike) first
 * - 'balanced':  optimal mix of reasonable duration + moderate bike share (10-35 km)
 * - 'high':      intermodal Bahn+Rad with substantial cycling stretch (e.g. 30-75 km) first, then direct bike
 */
export function rankRoutesByBikeShare(
  routes: ComputedRoute[],
  pref: BikeSharePreference = 'balanced',
  extraScoreOffset?: (route: ComputedRoute) => number
): ComputedRoute[] {
  if (routes.length <= 1) return routes;

  const fastestMin = Math.min(...routes.map((r) => Math.max(10, r.totalDurationMin)));
  const shortestKm = Math.min(...routes.map((r) => Math.max(1, r.totalDistanceKm)));

  const scoreRoute = (r: ComputedRoute): number => {
    const hasRail = r.railDistanceKm > 0;
    const hasBus = r.busDistanceKm > 0;
    const bikeKm = r.bikeDistanceKm;
    const isDirectBikeOnly = !hasRail && !hasBus && bikeKm > 0;

    // Penalize excessive duration detours relative to the fastest available route
    const durRatio = r.totalDurationMin / fastestMin;
    const extraMin = Math.max(0, r.totalDurationMin - fastestMin);
    const distRatio = r.totalDistanceKm / shortestKm;

    const transferPenalty = Math.max(0, r.transferCount - 1) * 5;
    const elevationPenalty =
      r.totalElevationGainM > 1400 ? (r.totalElevationGainM - 1400) * 0.14 : 0;

    // Strict detour penalty: even a 1.3x duration or distance detour should hurt clearly
    const detourThreshold = pref === 'high' ? 1.45 : 1.2;
    const durationDetourPenalty =
      durRatio > detourThreshold && extraMin > 25
        ? (r.totalDurationMin - fastestMin * detourThreshold) * (pref === 'high' ? 0.55 : 0.9)
        : 0;
    const distanceDetourPenalty =
      distRatio > 1.3
        ? (r.totalDistanceKm - shortestKm * 1.3) * (pref === 'high' ? 0.45 : 0.85)
        : 0;
    const extremeDetourPenalty =
      durationDetourPenalty + distanceDetourPenalty + elevationPenalty;

    if (pref === 'last_mile') {
      if (isDirectBikeOnly) return 1000 + bikeKm * 5;
      if (hasRail && !hasBus && bikeKm > 0 && bikeKm <= 16)
        return (
          15 +
          bikeKm * 1.5 +
          r.totalDurationMin * 0.25 +
          transferPenalty +
          extremeDetourPenalty
        );
      if (hasRail && bikeKm === 0 && !hasBus)
        return 20 + r.totalDurationMin * 0.25 + transferPenalty + extremeDetourPenalty;
      if (hasRail && !hasBus)
        return 55 + bikeKm * 2.5 + r.totalDurationMin * 0.25 + transferPenalty + extremeDetourPenalty;
      return 120 + r.totalDurationMin * 0.3 + transferPenalty + extremeDetourPenalty;
    }

    if (pref === 'high') {
      // Intermodal Bahn + strong bike stretch (20-85 km), without extreme detours
      if (hasRail && bikeKm >= 20 && bikeKm <= 85) {
        const sweetSpotPenalty = Math.abs(bikeKm - 50) * 0.35;
        return (
          15 +
          sweetSpotPenalty +
          r.totalDurationMin * 0.12 +
          transferPenalty +
          (hasBus ? 40 : 0) +
          extremeDetourPenalty
        );
      }
      if (isDirectBikeOnly && bikeKm <= 120) {
        return 35 + Math.abs(bikeKm - 65) * 0.3 + extremeDetourPenalty;
      }
      if (hasRail && bikeKm > 0) {
        return (
          50 -
          Math.min(bikeKm, 40) * 0.45 +
          r.totalDurationMin * 0.15 +
          transferPenalty +
          (hasBus ? 25 : 0) +
          extremeDetourPenalty
        );
      }
      return 95 + r.totalDurationMin * 0.2 + transferPenalty + extremeDetourPenalty;
    }

    // 'balanced': gentle preference for a sensible bike leg (2..35 km) — never at the cost of a huge detour
    if (hasRail && !hasBus && bikeKm > 0 && bikeKm <= 35) {
      return (
        22 +
        r.totalDurationMin * 0.28 +
        Math.abs(bikeKm - 15) * 0.3 +
        transferPenalty +
        extremeDetourPenalty
      );
    }
    if (hasRail && !hasBus && bikeKm > 35) {
      return (
        55 +
        r.totalDurationMin * 0.28 +
        (bikeKm - 35) * 0.8 +
        transferPenalty +
        extremeDetourPenalty
      );
    }
    if (hasRail && bikeKm === 0) {
      return (
        34 +
        r.totalDurationMin * 0.28 +
        transferPenalty +
        (hasBus ? 30 : 0) +
        extremeDetourPenalty
      );
    }
    return 140 + r.totalDurationMin * 0.3 + transferPenalty + extremeDetourPenalty;
  };

  return [...routes].sort((a, b) => {
    const sa = scoreRoute(a) + (extraScoreOffset ? extraScoreOffset(a) : 0);
    const sb = scoreRoute(b) + (extraScoreOffset ? extraScoreOffset(b) : 0);
    return sa - sb;
  });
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
