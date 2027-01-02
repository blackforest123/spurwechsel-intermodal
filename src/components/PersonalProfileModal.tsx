import { useRef, useState } from 'react';
import {
  BatteryCharging,
  Bike,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FileJson,
  Gauge,
  Plus,
  RotateCcw,
  ShieldAlert,
  Star,
  TrainFront,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type {
  AssistLevel,
  BikeSharePreference,
  FitnessLevel,
  PersonalProfile,
  RouteEndpoint,
  VehicleType,
} from '../types/graph';
import {
  ASSIST_ORDER,
  ASSIST_SPECS,
  BIKE_SHARE_ORDER,
  BIKE_SHARE_SPECS,
  calculateChargeTimeMinutes,
  FITNESS_SPECS,
  getDefaultPersonalProfile,
  getTotalSystemMassKg,
  getUsableBatteryWh,
  QUICK_PROFILE_PRESETS,
  VEHICLE_ORDER,
  VEHICLE_SPECS,
} from '../lib/personalProfile';
import {
  buildTemplateProfileBackup,
  downloadProfileBackupJson,
  parseProfileBackupJson,
  type FavoritePlace,
  type ModumProfileBundle,
} from '../lib/profileBackupStore';

export type ProfileSyncState = 'local' | 'saving' | 'saved' | 'error';

interface PersonalProfileModalProps {
  profile: PersonalProfile;
  favoritePlaces: FavoritePlace[];
  currentFrom: RouteEndpoint;
  currentTo: RouteEndpoint;
  isSignedIn?: boolean;
  profileSyncState?: ProfileSyncState;
  onChange: (next: PersonalProfile) => void;
  onResetToDefault?: () => void;
  onOpenAccount?: () => void;
  onAddFavoritePlace: (ep: RouteEndpoint, tag?: string) => void;
  onRemoveFavoritePlace: (id: string) => void;
  onBuildBackup: () => ModumProfileBundle;
  onImportBackup: (bundle: ModumProfileBundle) => void;
  onClose: () => void;
}

const BATTERY_PRESETS_WH = [400, 500, 625, 750, 800];
const CHARGER_PRESETS_A = [2, 3, 4, 5];

export default function PersonalProfileModal({
  profile,
  favoritePlaces,
  currentFrom,
  currentTo,
  isSignedIn = false,
  profileSyncState = 'local',
  onChange,
  onResetToDefault,
  onOpenAccount,
  onAddFavoritePlace,
  onRemoveFavoritePlace,
  onBuildBackup,
  onImportBackup,
  onClose,
}: PersonalProfileModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [copied, setCopied] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  const activeVehicle = VEHICLE_SPECS[profile.vehicleType];
  const systemMassKg = getTotalSystemMassKg(profile);
  const usableWh = profile.isElectric ? getUsableBatteryWh(profile) : 0;
  const charge20to80Min = profile.isElectric
    ? calculateChargeTimeMinutes(20, 80, profile.batteryWh, profile.chargerAmps, profile.dualBattery)
    : 0;

  const update = (patch: Partial<PersonalProfile>) => {
    onChange({ ...profile, ...patch });
  };

  const applyRawJson = (rawText: string) => {
    const result = parseProfileBackupJson(rawText);
    if (!result.ok) {
      setBackupStatus({ kind: 'error', text: result.error });
      return;
    }
    onImportBackup(result.bundle);
    setBackupStatus({
      kind: 'ok',
      text: `Importiert: ${result.summary.join(' · ')}.`,
    });
    setPasteText('');
    setPasteOpen(false);
  };

  const handleExportJson = () => {
    const bundle = onBuildBackup();
    downloadProfileBackupJson(bundle, 'modum-profil.json');
    setBackupStatus({
      kind: 'ok',
      text: 'modum-profil.json wurde heruntergeladen.',
    });
  };

  const handleCopyJson = async () => {
    const bundle = onBuildBackup();
    try {
      await navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
      setCopied(true);
      setBackupStatus({
        kind: 'ok',
        text: 'Profil-JSON in die Zwischenablage kopiert.',
      });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setBackupStatus({
        kind: 'error',
        text: 'Zwischenablage nicht verfügbar – bitte „JSON exportieren“ nutzen.',
      });
    }
  };

  const handleDownloadTemplate = () => {
    downloadProfileBackupJson(buildTemplateProfileBackup(), 'modum-profil-vorlage.json');
    setBackupStatus({
      kind: 'ok',
      text: 'Vorlage modum-profil-vorlage.json heruntergeladen.',
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      applyRawJson(text);
    } catch {
      setBackupStatus({
        kind: 'error',
        text: 'Die Datei konnte nicht gelesen werden.',
      });
    }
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
          <div
            className={`profile-sync-banner${isSignedIn ? ' profile-sync-banner--cloud' : ''}`}
            role="status"
          >
            <div className="profile-sync-banner-text">
              {isSignedIn ? <Cloud size={15} /> : <CloudOff size={15} />}
              <span>
                {isSignedIn ? (
                  <>
                    <strong>Mit deinem Konto synchronisiert</strong>
                    <span className="profile-sync-meta">
                      {' '}
                      ·{' '}
                      {profileSyncState === 'saving'
                        ? 'Speichere …'
                        : profileSyncState === 'error'
                          ? 'Offline – lokal gesichert'
                          : 'Gespeichert ✓'}
                    </span>
                  </>
                ) : (
                  <span>Lokal im Browser gespeichert · Optional über Konto synchronisieren</span>
                )}
              </span>
            </div>
            {!isSignedIn && onOpenAccount && (
              <button
                type="button"
                className="btn btn--secondary profile-sync-btn"
                onClick={onOpenAccount}
              >
                Konto öffnen
              </button>
            )}
          </div>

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
                    Unterstützungsstufe (48 V Mittelmotor)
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

          {/* 5. Lieblingsorte */}
          <section className="profile-section" aria-label="Lieblingsorte">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <Star size={14} color="var(--pine-700)" />
              <span className="field-label" style={{ margin: 0 }}>
                Lieblingsorte ({favoritePlaces.length})
              </span>
            </div>
            <p style={{ margin: '0 0 8px', fontSize: '0.73rem', color: 'var(--ink-secondary)' }}>
              Erscheinen ganz oben in der Start-/Ziel-Suche und werden im JSON-Profil mitgesichert.
            </p>
            <div className="presets-bar" style={{ marginBottom: favoritePlaces.length > 0 ? 8 : 0 }}>
              <button
                type="button"
                className="preset-chip"
                onClick={() => {
                  onAddFavoritePlace(currentFrom, 'Start');
                  setBackupStatus({
                    kind: 'ok',
                    text: `Start „${currentFrom.shortName || currentFrom.name}“ als Lieblingsort gespeichert.`,
                  });
                }}
              >
                <Plus size={12} /> Start speichern: {currentFrom.shortName || currentFrom.name}
              </button>
              <button
                type="button"
                className="preset-chip"
                onClick={() => {
                  onAddFavoritePlace(currentTo, 'Ziel');
                  setBackupStatus({
                    kind: 'ok',
                    text: `Ziel „${currentTo.shortName || currentTo.name}“ als Lieblingsort gespeichert.`,
                  });
                }}
              >
                <Plus size={12} /> Ziel speichern: {currentTo.shortName || currentTo.name}
              </button>
            </div>
            {favoritePlaces.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {favoritePlaces.map((place) => (
                  <span
                    key={place.id}
                    className="preset-chip"
                    style={{ gap: 5, paddingRight: 6 }}
                  >
                    <span>
                      ★ {place.shortName || place.name}
                      {place.tag ? ` (${place.tag})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveFavoritePlace(place.id)}
                      aria-label={`${place.name} aus Lieblingsorten entfernen`}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--ink-muted)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        padding: 2,
                      }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* 6. JSON-Profil (Export & Import) */}
          <section className="profile-section" aria-label="Profil sichern und laden (JSON)">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <FileJson size={14} color="var(--pine-700)" />
              <span className="field-label" style={{ margin: 0 }}>
                Profil sichern &amp; laden (JSON)
              </span>
            </div>
            <p style={{ margin: '0 0 8px', fontSize: '0.73rem', color: 'var(--ink-secondary)' }}>
              Enthält Fahrerprofil, Präferenzen (z. B. ohne Fernverkehr, Layer), Lieblingsorte, Schnelltouren, Bewertungen, eigene Events und Notizen.
            </p>
            <div className="presets-bar" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="preset-chip" onClick={handleExportJson}>
                <Download size={12} /> JSON exportieren
              </button>
              <button type="button" className="preset-chip" onClick={handleCopyJson}>
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? 'Kopiert' : 'Kopieren'}
              </button>
              <button type="button" className="preset-chip" onClick={handleDownloadTemplate}>
                <FileJson size={12} /> Vorlage
              </button>
              <button
                type="button"
                className="preset-chip preset-chip--active"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={12} /> JSON-Datei laden
              </button>
              <button
                type="button"
                className="preset-chip"
                onClick={() => setPasteOpen((v) => !v)}
              >
                {pasteOpen ? 'Einfügen schließen' : 'JSON direkt einfügen'}
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              style={{ display: 'none' }}
              aria-hidden="true"
              tabIndex={-1}
            />

            {pasteOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={5}
                  placeholder='{ "schemaVersion": 1, "favoritePlaces": [ ... ] }'
                  aria-label="JSON-Profil einfügen"
                  style={{
                    width: '100%',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--surface-white)',
                    color: 'var(--ink-primary)',
                    padding: 8,
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.78rem',
                    resize: 'vertical',
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={!pasteText.trim()}
                    onClick={() => applyRawJson(pasteText)}
                  >
                    <Upload size={13} /> Importieren
                  </button>
                </div>
              </div>
            )}

            {backupStatus && (
              <div
                role={backupStatus.kind === 'error' ? 'alert' : 'status'}
                style={{
                  marginTop: 8,
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  background:
                    backupStatus.kind === 'error'
                      ? 'color-mix(in srgb, var(--color-hub-amber) 14%, var(--surface-white))'
                      : 'var(--pine-50)',
                  border:
                    backupStatus.kind === 'error'
                      ? '1px solid color-mix(in srgb, var(--color-hub-amber) 50%, var(--surface-white))'
                      : '1px solid var(--pine-200, var(--border-strong))',
                  color:
                    backupStatus.kind === 'error' ? 'var(--ink-primary)' : 'var(--pine-800)',
                }}
              >
                {backupStatus.text}
              </div>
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

        <footer
          className="modal-footer"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            padding: '12px 18px',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <button
            id="btn-reset-profile-default"
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              if (onResetToDefault) {
                onResetToDefault();
              } else {
                onChange(getDefaultPersonalProfile());
              }
              setBackupStatus({
                kind: 'ok',
                text: 'Auf neutrales Standardprofil (Bio-Rad) zurückgesetzt.',
              });
            }}
          >
            <RotateCcw size={14} /> Standardprofil
          </button>
          <button type="button" className="btn btn--primary" onClick={onClose}>
            <Check size={14} /> Profil übernehmen
          </button>
        </footer>
      </div>
    </div>
  );
}
