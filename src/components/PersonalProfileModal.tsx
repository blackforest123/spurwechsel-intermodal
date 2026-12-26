import { BatteryCharging, Bike, Check, Gauge, ShieldAlert, TrainFront, X, Zap } from 'lucide-react';
import type {
  AssistLevel,
  BikeSharePreference,
  FitnessLevel,
  PersonalProfile,
  VehicleType,
} from '../types/graph';
import {
  ASSIST_ORDER,
  ASSIST_SPECS,
  BIKE_SHARE_ORDER,
  BIKE_SHARE_SPECS,
  calculateChargeTimeMinutes,
  FITNESS_SPECS,
  getTotalSystemMassKg,
  getUsableBatteryWh,
  QUICK_PROFILE_PRESETS,
  VEHICLE_ORDER,
  VEHICLE_SPECS,
} from '../lib/personalProfile';

interface PersonalProfileModalProps {
  profile: PersonalProfile;
  onChange: (next: PersonalProfile) => void;
  onClose: () => void;
}

const BATTERY_PRESETS_WH = [400, 500, 625, 720, 800];
const CHARGER_PRESETS_A = [2, 3, 4, 5];

export default function PersonalProfileModal({
  profile,
  onChange,
  onClose,
}: PersonalProfileModalProps) {
  const activeVehicle = VEHICLE_SPECS[profile.vehicleType];
  const systemMassKg = getTotalSystemMassKg(profile);
  const usableWh = profile.isElectric ? getUsableBatteryWh(profile) : 0;
  const charge20to80Min = profile.isElectric
    ? calculateChargeTimeMinutes(20, 80, profile.batteryWh, profile.chargerAmps, profile.dualBattery)
    : 0;

  const update = (patch: Partial<PersonalProfile>) => {
    onChange({ ...profile, ...patch });
  };

  const handleSelectVehicle = (type: VehicleType) => {
    const spec = VEHICLE_SPECS[type];
    update({
      vehicleType: type,
      isElectric: spec.canToggleElectric ? profile.isElectric || spec.defaultElectric : spec.defaultElectric,
      bikeWeightKg: spec.defaultWeightKg,
    });
  };

  const handleSelectFitness = (level: FitnessLevel) => {
    update({
      fitnessLevel: level,
      humanPowerW: FITNESS_SPECS[level].watts,
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Persönliches Mobilitätsprofil"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-sheet profile-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              Persönliches Mobilitätsprofil
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.77rem', color: 'var(--ink-secondary)' }}>
              Steuert Bahn- &amp; Aufzugs-Hinweise, bevorzugten Fahrradanteil, realistische Fahrzeiten sowie Akku- &amp; Ladestopp-Prognosen.
            </p>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </header>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Quick 1-Click Presets */}
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              Schnell-Profile (1 Klick)
            </div>
            <div className="presets-bar">
              {QUICK_PROFILE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="preset-chip"
                  onClick={() => update(preset.patch)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* 1. Vehicle Class */}
          <section className="profile-section">
            <div className="profile-section-title">
              <Bike size={15} color="var(--pine-700)" />
              <span>1. Fahrzeugklasse &amp; Bahn-Kompatibilität</span>
            </div>

            <div className="vehicle-grid">
              {VEHICLE_ORDER.map((vId) => {
                const spec = VEHICLE_SPECS[vId];
                const isSelected = profile.vehicleType === vId;
                return (
                  <button
                    key={vId}
                    type="button"
                    className={`vehicle-card${isSelected ? ' vehicle-card--selected' : ''}`}
                    onClick={() => handleSelectVehicle(vId)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong>{spec.shortLabel}</strong>
                      <span className="badge badge--neutral" style={{ fontSize: '0.66rem' }}>
                        {spec.handLuggageFree ? 'Handgepäck' : `≤ ${spec.maxLengthCm} cm`}
                      </span>
                    </div>
                    <span style={{ fontSize: '0.71rem', color: 'var(--ink-secondary)', lineHeight: 1.35 }}>
                      {spec.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="leg-note" style={{ background: 'var(--rail-100)', color: 'var(--rail-700)' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                <TrainFront size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Bahn-Regel ({activeVehicle.shortLabel}):</strong> {activeVehicle.railSummary}{' '}
                  <span style={{ color: 'var(--ink-secondary)' }}>{activeVehicle.elevatorHint}</span>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Fitness, Desired Bike Share & System Weight */}
          <section className="profile-section">
            <div className="profile-section-title">
              <Gauge size={15} color="var(--pine-700)" />
              <span>2. Gewünschter Fahrradanteil, Fitness &amp; Gewicht</span>
            </div>

            <div>
              <div className="field-label" style={{ marginBottom: 5 }}>
                Gewünschter Fahrradanteil bei Bahn+Rad-Routen
              </div>
              <div className="segmented-control" role="group" aria-label="Gewünschter Fahrradanteil">
                {BIKE_SHARE_ORDER.map((pref: BikeSharePreference) => {
                  const spec = BIKE_SHARE_SPECS[pref];
                  const active = (profile.bikeSharePreference || 'balanced') === pref;
                  return (
                    <button
                      key={pref}
                      type="button"
                      className={`segment-btn${active ? ' segment-btn--active' : ''}`}
                      onClick={() => update({ bikeSharePreference: pref })}
                    >
                      {spec.shortLabel}
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ink-secondary)', marginTop: 4 }}>
                {BIKE_SHARE_SPECS[profile.bikeSharePreference || 'balanced'].desc}
              </div>
            </div>

            <div className="segmented-control" role="group" aria-label="Fitness-Stufe">
              {(['locker', 'moderat', 'ballern'] as FitnessLevel[]).map((lvl) => {
                const f = FITNESS_SPECS[lvl];
                const active = profile.fitnessLevel === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    className={`segment-btn${active ? ' segment-btn--active' : ''}`}
                    onClick={() => handleSelectFitness(lvl)}
                  >
                    {f.label} ({f.watts} W)
                  </button>
                );
              })}
            </div>

            <label className="seq-field">
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="field-label">Eigenleistung (Feinregler)</span>
                <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', color: 'var(--pine-700)' }}>
                  {profile.humanPowerW} W
                </strong>
              </div>
              <input
                type="range"
                min={60}
                max={270}
                step={5}
                value={profile.humanPowerW}
                onChange={(e) => update({ humanPowerW: Number(e.target.value) })}
                style={{ padding: 0 }}
              />
            </label>

            <div className="control-grid-3">
              <label className="seq-field">
                <span className="field-label">Fahrer (kg)</span>
                <input
                  type="number"
                  min={40}
                  max={150}
                  value={profile.riderWeightKg}
                  onChange={(e) => update({ riderWeightKg: Number(e.target.value) || 75 })}
                />
              </label>
              <label className="seq-field">
                <span className="field-label">Rad (kg)</span>
                <input
                  type="number"
                  min={7}
                  max={45}
                  value={profile.bikeWeightKg}
                  onChange={(e) => update({ bikeWeightKg: Number(e.target.value) || 14 })}
                />
              </label>
              <label className="seq-field">
                <span className="field-label">Gepäck/Cargo (kg)</span>
                <input
                  type="number"
                  min={0}
                  max={70}
                  value={profile.luggageWeightKg}
                  onChange={(e) => update({ luggageWeightKg: Math.max(0, Number(e.target.value) || 0) })}
                />
              </label>
            </div>
          </section>

          {/* 3. E-Drive, Battery & Charging */}
          <section className="profile-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div className="profile-section-title">
                <BatteryCharging size={15} color="var(--pine-700)" />
                <span>3. E-Antrieb, Akku &amp; Ladestopp-Rechner</span>
              </div>

              {activeVehicle.canToggleElectric && (
                <label className="profile-toggle">
                  <input
                    type="checkbox"
                    checked={profile.isElectric}
                    onChange={(e) => update({ isElectric: e.target.checked })}
                  />
                  <span>E-Antrieb aktiv</span>
                </label>
              )}
            </div>

            {!profile.isElectric ? (
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
                Bio-Antrieb aktiv (kein Akku). Fahrzeiten werden realistisch aus deiner Eigenleistung ({profile.humanPowerW} W), {systemMassKg} kg Systemgewicht und den Höhenmetern berechnet.
              </p>
            ) : (
              <>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                    <span className="field-label">Akkukapazität (Wh)</span>
                    <label className="profile-toggle" style={{ fontSize: '0.74rem' }}>
                      <input
                        type="checkbox"
                        checked={profile.dualBattery}
                        onChange={(e) => update({ dualBattery: e.target.checked })}
                      />
                      <span>Dual-Akku (2× Wh, +4 kg)</span>
                    </label>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                    {BATTERY_PRESETS_WH.map((wh) => (
                      <button
                        key={wh}
                        type="button"
                        className={`preset-chip${profile.batteryWh === wh ? ' preset-chip--active' : ''}`}
                        onClick={() => update({ batteryWh: wh })}
                      >
                        {wh} Wh
                      </button>
                    ))}
                    <input
                      type="number"
                      min={200}
                      max={2000}
                      step={25}
                      value={profile.batteryWh}
                      onChange={(e) => update({ batteryWh: Math.max(200, Number(e.target.value) || 500) })}
                      aria-label="Akkukapazität in Wh"
                      style={{
                        width: 78,
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 6,
                        padding: '4px 7px',
                        fontSize: '0.76rem',
                        background: 'var(--surface-card)',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="field-label" style={{ marginBottom: 5 }}>
                    Unterstützungsstufe (48 V Mittelmotor / Bafang M510 Physik)
                  </div>
                  <div className="presets-bar">
                    {ASSIST_ORDER.map((mode: AssistLevel) => {
                      const spec = ASSIST_SPECS[mode];
                      return (
                        <button
                          key={mode}
                          type="button"
                          className={`preset-chip${profile.assistMode === mode ? ' preset-chip--active' : ''}`}
                          onClick={() => update({ assistMode: mode })}
                        >
                          {spec.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="control-grid-3">
                  <label className="seq-field">
                    <span className="field-label">Start-SoC (%)</span>
                    <input
                      type="number"
                      min={20}
                      max={100}
                      step={5}
                      value={profile.startSocPct}
                      onChange={(e) =>
                        update({ startSocPct: Math.max(20, Math.min(100, Number(e.target.value) || 100)) })
                      }
                    />
                  </label>
                  <label className="seq-field">
                    <span className="field-label">Reserve (%)</span>
                    <input
                      type="number"
                      min={5}
                      max={40}
                      step={5}
                      value={profile.reserveSocPct}
                      onChange={(e) =>
                        update({ reserveSocPct: Math.max(5, Math.min(40, Number(e.target.value) || 15)) })
                      }
                    />
                  </label>
                  <label className="seq-field">
                    <span className="field-label">Temperatur (°C)</span>
                    <input
                      type="number"
                      min={-10}
                      max={38}
                      value={profile.tempC}
                      onChange={(e) => update({ tempC: Number(e.target.value) || 15 })}
                    />
                  </label>
                </div>

                <div>
                  <div className="field-label" style={{ marginBottom: 5 }}>
                    Ladegerät (für Ladestopp-Zeitberechnung)
                  </div>
                  <div className="presets-bar">
                    {CHARGER_PRESETS_A.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={`preset-chip${profile.chargerAmps === a ? ' preset-chip--active' : ''}`}
                        onClick={() => update({ chargerAmps: a })}
                      >
                        {a} A (~{Math.round(a * 51)} W)
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Live Summary Strip */}
          <div className="profile-summary-strip">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: '0.76rem' }}>
              <span>
                <strong>Systemgewicht:</strong> {systemMassKg} kg
              </span>
              <span>·</span>
              <span>
                <strong>Umstiegs-Puffer:</strong>{' '}
                {activeVehicle.extraTransferBufferMin >= 0
                  ? `+${activeVehicle.extraTransferBufferMin}`
                  : activeVehicle.extraTransferBufferMin}{' '}
                Min.
              </span>
              {profile.isElectric && (
                <>
                  <span>·</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Zap size={12} color="var(--pine-700)" />
                    <strong>{usableWh} Wh nutzbar</strong> (20→80 % ca. {charge20to80Min} Min. @ {profile.chargerAmps} A)
                  </span>
                </>
              )}
            </div>
            {profile.vehicleType === 'compact_cargo_185' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', color: 'var(--rail-700)', marginTop: 4 }}>
                <ShieldAlert size={13} />
                <span>Kompakt-Cargo-Prüfung (≤ 185 cm) für Züge &amp; Aufzüge ist im Planer aktiv.</span>
              </div>
            )}
          </div>
        </div>

        <footer className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', padding: '12px 18px', borderTop: '1px solid var(--border-subtle)' }}>
          <button type="button" className="btn btn--primary" onClick={onClose}>
            <Check size={14} /> Profil übernehmen
          </button>
        </footer>
      </div>
    </div>
  );
}
