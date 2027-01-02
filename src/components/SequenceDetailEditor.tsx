import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bike,
  CheckCircle2,
  Compass,
  Crosshair,
  ExternalLink,
  RefreshCw,
  Route,
  Share2,
  Tent,
  TrainFront,
  Trash2,
} from 'lucide-react';
import type {
  AssistLevel,
  BikeSurfaceProfile,
  KnowledgeNode,
  LiveDepartureConnection,
  PersonalProfile,
  SequenceStatus,
  TourSequence,
  WeekendTour,
} from '../types/graph';
import {
  computeOsmRouteForSequence,
  getSequenceDateIso,
} from '../lib/weekendTourStore';
import { fetchLiveRailDepartures } from '../lib/liveTransit';
import { inferCountryFromCoords } from '../lib/freeRouting';
import { getOsmAndDirectUrl } from '../lib/exporters';
import {
  ASSIST_SPECS,
  getTotalSystemMassKg,
  VEHICLE_SPECS,
  type StageEnergyEstimate,
} from '../lib/personalProfile';

export type SequenceMapPickField = 'from' | 'to' | 'location';

interface SequenceDetailEditorProps {
  tour: WeekendTour;
  sequence: TourSequence;
  index: number;
  totalCount: number;
  nodeMap: Map<string, KnowledgeNode>;
  personalProfile: PersonalProfile;
  stageEstimate?: StageEnergyEstimate;
  activePickField: SequenceMapPickField | null;
  onChange: (updated: TourSequence) => void;
  onMove: (direction: 'up' | 'down') => void;
  onDelete: () => void;
  onRequestMapPick: (field: SequenceMapPickField) => void;
  onOpenTransitInPlanner: (seq: TourSequence, dateIso: string) => void;
  onDownloadSequenceGpx: (seq: TourSequence) => void;
  onApplyAssistMode: (mode: AssistLevel) => void;
  onOpenProfileModal: () => void;
}

const STATUS_OPTIONS: Array<{ value: SequenceStatus; label: string }> = [
  { value: 'planned', label: 'Geplant' },
  { value: 'requested', label: 'Angefragt' },
  { value: 'booked', label: 'Gebucht' },
  { value: 'verified', label: 'Geprüft ✓' },
];

function buildTempNode(
  name: string,
  coords: [number, number],
  existingNode?: KnowledgeNode
): KnowledgeNode {
  if (existingNode) return existingNode;
  const country = inferCountryFromCoords(coords[0], coords[1]);
  return {
    id: `temp-${coords[0]}-${coords[1]}`,
    type: 'hub',
    is_core_hub: false,
    name,
    short_name: name.split('(')[0].trim() || name,
    region_label: 'Wochenendtour',
    country,
    coordinates: coords,
    elevation_m: 350,
    available_modes: ['rail', 'bike'],
    accessibility_notes: '',
    elevator_status: 'step_free',
    elevator_notes: '',
    bike_transfer_rating: 4,
    recommended_transfer_min: { walk: 5, bike: 10, accessible: 10 },
    bike_infrastructure: [],
    community_notes: [],
    last_verified_at: new Date().toISOString().slice(0, 10),
    placeholders: {
      community_feedback_count: 0,
      linked_accommodations: [],
      linked_events: [],
    },
  };
}

export default function SequenceDetailEditor({
  tour,
  sequence,
  index,
  totalCount,
  nodeMap,
  personalProfile,
  stageEstimate,
  activePickField,
  onChange,
  onMove,
  onDelete,
  onRequestMapPick,
  onOpenTransitInPlanner,
  onDownloadSequenceGpx,
  onApplyAssistMode,
  onOpenProfileModal,
}: SequenceDetailEditorProps) {
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmNotice, setOsmNotice] = useState<{ kind: 'info' | 'warning'; text: string } | null>(
    null
  );

  const [railLoading, setRailLoading] = useState(false);
  const [railConnections, setRailConnections] = useState<LiveDepartureConnection[]>([]);
  const [railSourceLabel, setRailSourceLabel] = useState<string | null>(null);
  const [railError, setRailError] = useState<string | null>(null);

  const seqDateIso = getSequenceDateIso(tour, sequence);

  const update = (patch: Partial<TourSequence>) => {
    onChange({ ...sequence, ...patch });
  };

  const handleComputeOsm = async () => {
    if (!sequence.from_coordinates || !sequence.to_coordinates) {
      setOsmNotice({
        kind: 'warning',
        text: 'Bitte Start- und Zielpunkt dieser Radetappe (z. B. über die Karte) festlegen.',
      });
      return;
    }
    setOsmLoading(true);
    setOsmNotice(null);
    try {
      const result = await computeOsmRouteForSequence(
        sequence.from_coordinates,
        sequence.to_coordinates,
        sequence.bike_profile || 'trekking'
      );
      update({
        geometry: result.geometry,
        distance_km: result.distance_km,
        elevation_gain_m: result.elevation_gain_m,
        bike_duration_h: result.bike_duration_h,
        osm_enriched: true,
      });
      setOsmNotice({
        kind: 'info',
        text: `OSM-Radstrecke aktualisiert: ${result.distance_km} km, ↗ ${result.elevation_gain_m} hm (~${result.bike_duration_h} Std.).`,
      });
    } catch (err) {
      setOsmNotice({
        kind: 'warning',
        text:
          err instanceof Error
            ? `OSM-Routing fehlgeschlagen: ${err.message}`
            : 'OSM-Routing aktuell nicht erreichbar.',
      });
    } finally {
      setOsmLoading(false);
    }
  };

  const handleCheckLiveRail = async () => {
    if (!sequence.from_coordinates || !sequence.to_coordinates) {
      setRailError('Bitte Abfahrts- und Zielbahnhof mit Koordinaten angeben.');
      return;
    }
    setRailLoading(true);
    setRailError(null);
    try {
      const fromNode = buildTempNode(
        sequence.from_name || 'Start',
        sequence.from_coordinates,
        sequence.from_node_id ? nodeMap.get(sequence.from_node_id) : undefined
      );
      const toNode = buildTempNode(
        sequence.to_name || 'Ziel',
        sequence.to_coordinates,
        sequence.to_node_id ? nodeMap.get(sequence.to_node_id) : undefined
      );
      const res = await fetchLiveRailDepartures(
        fromNode,
        toNode,
        seqDateIso,
        sequence.departure_time || '13:00',
        'auto'
      );
      setRailConnections(res.connections);
      setRailSourceLabel(res.sourceLabel);
      if (res.error) {
        setRailError(res.error);
      } else if (res.connections.length === 0) {
        setRailError('Keine direkten Live-Verbindungen für diese Uhrzeit gefunden.');
      }
    } catch (err) {
      setRailError(err instanceof Error ? err.message : 'Live-Fahrplanabfrage fehlgeschlagen.');
    } finally {
      setRailLoading(false);
    }
  };

  return (
    <div className="sequence-editor" onClick={(e) => e.stopPropagation()}>
      <div className="sequence-editor-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800 }}>
          {sequence.kind === 'transit' ? (
            <TrainFront size={14} color="var(--rail-700)" />
          ) : sequence.kind === 'bike_stage' ? (
            <Bike size={14} color="var(--trail-600)" />
          ) : (
            <Tent size={14} color="var(--pine-700)" />
          )}
          <span>Sequenz {sequence.order} im Detail ausarbeiten</span>
        </span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="icon-btn-sm"
            disabled={index === 0}
            onClick={() => onMove('up')}
            title="Nach oben verschieben"
            aria-label="Sequenz nach oben verschieben"
          >
            <ArrowUp size={13} />
          </button>
          <button
            type="button"
            className="icon-btn-sm"
            disabled={index === totalCount - 1}
            onClick={() => onMove('down')}
            title="Nach unten verschieben"
            aria-label="Sequenz nach unten verschieben"
          >
            <ArrowDown size={13} />
          </button>
          <button
            type="button"
            className="icon-btn-sm icon-btn-sm--danger"
            disabled={totalCount <= 1}
            onClick={onDelete}
            title="Sequenz entfernen"
            aria-label="Sequenz entfernen"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* Common Title + Day + Status */}
      <label className="seq-field">
        <span className="field-label">Titel der Sequenz</span>
        <input
          type="text"
          value={sequence.title}
          onChange={(e) => update({ title: e.target.value })}
        />
      </label>

      <div className="control-grid">
        <label className="seq-field">
          <span className="field-label">Tag ({seqDateIso})</span>
          <select
            value={sequence.day_label}
            onChange={(e) =>
              update({ day_label: e.target.value as TourSequence['day_label'] })
            }
          >
            <option value="Freitag">Freitag</option>
            <option value="Samstag">Samstag</option>
            <option value="Sonntag">Sonntag</option>
          </select>
        </label>

        <label className="seq-field">
          <span className="field-label">Status</span>
          <select
            value={sequence.status}
            onChange={(e) => update({ status: e.target.value as SequenceStatus })}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* TRANSIT FIELDS */}
      {sequence.kind === 'transit' && (
        <>
          <div className="seq-endpoint-row">
            <label className="seq-field" style={{ flex: 1 }}>
              <span className="field-label">Abfahrtsbahnhof</span>
              <input
                type="text"
                value={sequence.from_name || ''}
                onChange={(e) => update({ from_name: e.target.value })}
              />
            </label>
            <button
              type="button"
              className={`btn seq-pick-btn${activePickField === 'from' ? ' btn--primary' : ''}`}
              onClick={() => onRequestMapPick('from')}
              title="Abfahrtsort auf Karte tippen"
            >
              <Crosshair size={13} />
            </button>
          </div>

          <div className="seq-endpoint-row">
            <label className="seq-field" style={{ flex: 1 }}>
              <span className="field-label">Zielbahnhof</span>
              <input
                type="text"
                value={sequence.to_name || ''}
                onChange={(e) => update({ to_name: e.target.value })}
              />
            </label>
            <button
              type="button"
              className={`btn seq-pick-btn${activePickField === 'to' ? ' btn--primary' : ''}`}
              onClick={() => onRequestMapPick('to')}
              title="Zielort auf Karte tippen"
            >
              <Crosshair size={13} />
            </button>
          </div>

          <div className="control-grid-3">
            <label className="seq-field">
              <span className="field-label">Abfahrt</span>
              <input
                type="time"
                value={sequence.departure_time || '13:00'}
                onChange={(e) => update({ departure_time: e.target.value })}
              />
            </label>
            <label className="seq-field">
              <span className="field-label">Fahrzeit (h)</span>
              <input
                type="number"
                step="0.1"
                min="0.2"
                value={sequence.train_duration_h ?? 2}
                onChange={(e) => update({ train_duration_h: Number(e.target.value) || 0 })}
              />
            </label>
            <label className="seq-field">
              <span className="field-label">Puffer (Min.)</span>
              <input
                type="number"
                step="1"
                min="0"
                value={sequence.transfer_buffer_min ?? 15}
                onChange={(e) => update({ transfer_buffer_min: Number(e.target.value) || 0 })}
              />
            </label>
          </div>

          <label className="seq-field">
            <span className="field-label">Radmitnahme &amp; Ticket-Regel</span>
            <input
              type="text"
              value={sequence.bike_carriage_note || ''}
              placeholder="z. B. bwegt kostenlos / SBB Velo-Tagespass CHF 15 / ICE reservieren"
              onChange={(e) => update({ bike_carriage_note: e.target.value })}
            />
          </label>

          <div className="action-row">
            <button
              type="button"
              className="btn btn--primary"
              disabled={railLoading}
              onClick={handleCheckLiveRail}
            >
              <RefreshCw size={13} />
              {railLoading ? 'Prüfe Live-Züge …' : 'Live-Züge prüfen'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onOpenTransitInPlanner(sequence, seqDateIso)}
            >
              <Route size={13} /> Im Planer öffnen
            </button>
          </div>

          {railError && (
            <div role="alert" className="alert-banner alert-banner--warning">
              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              <span>{railError}</span>
            </div>
          )}

          {railConnections.length > 0 && (
            <div className="seq-live-results">
              <div className="field-label" style={{ marginBottom: 4 }}>
                Live-Verbindungen ({railSourceLabel}) · {seqDateIso}
              </div>
              {railConnections.slice(0, 3).map((conn) => (
                <button
                  key={conn.id}
                  type="button"
                  className="seq-live-row"
                  onClick={() =>
                    update({
                      departure_time: conn.departTime,
                      train_duration_h: Number((conn.durationMin / 60).toFixed(1)),
                      status: sequence.status === 'planned' ? 'verified' : sequence.status,
                    })
                  }
                  title="Klicken um Abfahrtszeit & Dauer in diese Sequenz zu übernehmen"
                >
                  <strong>
                    {conn.departTime} → {conn.arriveTime}
                  </strong>
                  <span>
                    {Math.floor(conn.durationMin / 60)}h {String(conn.durationMin % 60).padStart(2, '0')}m ·{' '}
                    {conn.transfers} Umst.
                  </span>
                  <span className="badge badge--rail">Übernehmen</span>
                </button>
              ))}
            </div>
          )}

          <div className="profile-check-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <strong style={{ fontSize: '0.75rem' }}>
                Fahrzeug-Check: {VEHICLE_SPECS[personalProfile.vehicleType].shortLabel}
              </strong>
              <button type="button" className="discover-quick-tag" onClick={onOpenProfileModal}>
                Profil ändern
              </button>
            </div>
            <span style={{ fontSize: '0.73rem', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
              {VEHICLE_SPECS[personalProfile.vehicleType].railSummary}
            </span>
          </div>
        </>
      )}

      {/* BIKE STAGE FIELDS */}
      {sequence.kind === 'bike_stage' && (
        <>
          {stageEstimate && (
            <div
              className={`profile-check-card${
                stageEstimate.status === 'charge_needed'
                  ? ' profile-check-card--danger'
                  : stageEstimate.status === 'tight'
                    ? ' profile-check-card--warn'
                    : ''
              }`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <strong style={{ fontSize: '0.76rem' }}>
                  {stageEstimate.isElectric
                    ? `Akku-Check (${ASSIST_SPECS[personalProfile.assistMode].label} · ${getTotalSystemMassKg(personalProfile)} kg)`
                    : `Fitness-Check (${personalProfile.humanPowerW} W · ${getTotalSystemMassKg(personalProfile)} kg)`}
                </strong>
                <button type="button" className="discover-quick-tag" onClick={onOpenProfileModal}>
                  Profil ändern
                </button>
              </div>

              <div style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', lineHeight: 1.42 }}>
                Realistische Fahrzeit: <strong>~{stageEstimate.durationH} Std.</strong> (Ø{' '}
                {stageEstimate.avgSpeedKmh} km/h)
                {stageEstimate.isElectric && (
                  <>
                    {' · '}Verbrauch: <strong>~{stageEstimate.energyWh} Wh</strong> (
                    {stageEstimate.whPerKm} Wh/km)
                    <br />
                    Akku:{' '}
                    <strong>
                      {stageEstimate.startSocPct} % → {Math.max(0, stageEstimate.endSocPct)} %
                    </strong>{' '}
                    (von {stageEstimate.usableBatteryWh} Wh nutzbar)
                    {stageEstimate.status === 'ok' && ' · Reicht locker ohne Ladestopp.'}
                    {stageEstimate.status === 'tight' && ' · Knapp – Reserve beachten.'}
                    {stageEstimate.status === 'charge_needed' && (
                      <>
                        {' · '}
                        <strong style={{ color: 'var(--danger-600)' }}>
                          Ladestopp nötig (~{stageEstimate.chargeMinutesNeeded} Min. @{' '}
                          {personalProfile.chargerAmps} A)
                        </strong>
                      </>
                    )}
                  </>
                )}
              </div>

              {stageEstimate.recommendedLowerAssist && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--pine-700)', fontWeight: 600 }}>
                    Smart-Tipp: In Stufe „{stageEstimate.recommendedLowerAssist.assistLabel}“ ohne
                    Ladestopp (Rest ca. {stageEstimate.recommendedLowerAssist.endSocPct} %)
                  </span>
                  <button
                    type="button"
                    className="preset-chip"
                    onClick={() =>
                      onApplyAssistMode(stageEstimate.recommendedLowerAssist!.assistMode)
                    }
                  >
                    Auf {stageEstimate.recommendedLowerAssist.assistLabel} setzen
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="seq-endpoint-row">
            <label className="seq-field" style={{ flex: 1 }}>
              <span className="field-label">Etappenstart</span>
              <input
                type="text"
                value={sequence.from_name || ''}
                onChange={(e) => update({ from_name: e.target.value })}
              />
            </label>
            <button
              type="button"
              className={`btn seq-pick-btn${activePickField === 'from' ? ' btn--primary' : ''}`}
              onClick={() => onRequestMapPick('from')}
              title="Startpunkt auf Karte wählen"
            >
              <Crosshair size={13} />
            </button>
          </div>

          <div className="seq-endpoint-row">
            <label className="seq-field" style={{ flex: 1 }}>
              <span className="field-label">Etappenziel</span>
              <input
                type="text"
                value={sequence.to_name || ''}
                onChange={(e) => update({ to_name: e.target.value })}
              />
            </label>
            <button
              type="button"
              className={`btn seq-pick-btn${activePickField === 'to' ? ' btn--primary' : ''}`}
              onClick={() => onRequestMapPick('to')}
              title="Zielpunkt auf Karte wählen"
            >
              <Crosshair size={13} />
            </button>
          </div>

          <div className="control-grid-3">
            <label className="seq-field">
              <span className="field-label">Distanz (km)</span>
              <input
                type="number"
                step="0.5"
                min="1"
                value={sequence.distance_km ?? 25}
                onChange={(e) => update({ distance_km: Number(e.target.value) || 0 })}
              />
            </label>
            <label className="seq-field">
              <span className="field-label">Höhenm. (hm)</span>
              <input
                type="number"
                step="10"
                min="0"
                value={sequence.elevation_gain_m ?? 400}
                onChange={(e) => update({ elevation_gain_m: Number(e.target.value) || 0 })}
              />
            </label>
            <label className="seq-field">
              <span className="field-label">Fahrzeit (h)</span>
              <input
                type="number"
                step="0.1"
                min="0.5"
                value={sequence.bike_duration_h ?? 2.5}
                onChange={(e) => update({ bike_duration_h: Number(e.target.value) || 0 })}
              />
            </label>
          </div>

          <div className="control-grid">
            <label className="seq-field">
              <span className="field-label">Rad-Profil (BRouter)</span>
              <select
                value={sequence.bike_profile || 'gravel'}
                onChange={(e) =>
                  update({ bike_profile: e.target.value as BikeSurfaceProfile })
                }
              >
                <option value="trekking">Trekking / Allround</option>
                <option value="gravel">Gravel / Forstweg</option>
                <option value="fastbike">Rennrad / Asphalt</option>
                <option value="safety">Ruhige Radwege</option>
              </select>
            </label>
            <label className="seq-field">
              <span className="field-label">Untergrund / Charakter</span>
              <input
                type="text"
                value={sequence.surface_note || ''}
                placeholder="z. B. Schotter + Nebenstraßen"
                onChange={(e) => update({ surface_note: e.target.value })}
              />
            </label>
          </div>

          <label className="seq-field">
            <span className="field-label">Schlechtwetter-Ausstieg (nächster Bahnhof)</span>
            <input
              type="text"
              value={sequence.bailout_station || ''}
              placeholder="z. B. Bahnhof Saint-Imier (SBB alle 30 Min.)"
              onChange={(e) => update({ bailout_station: e.target.value })}
            />
          </label>

          <div className="action-row">
            <button
              type="button"
              className="btn btn--primary"
              disabled={osmLoading}
              onClick={handleComputeOsm}
            >
              <Compass size={13} />
              {osmLoading ? 'Berechne OSM …' : 'OSM-Strecke berechnen'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onDownloadSequenceGpx(sequence)}
              title="Reine Radetappe als .gpx-Datei über das Teilen-Menü senden (oder lokal sichern)"
            >
              <Share2 size={13} /> GPX teilen
            </button>
          </div>
          {sequence.to_coordinates && (
            <a
              className="btn btn--full"
              href={getOsmAndDirectUrl(
                sequence.to_coordinates[1],
                sequence.to_coordinates[0],
                sequence.to_name || sequence.title,
                'navigate'
              )}
              title="Öffnet OsmAnd Maps direkt am Etappenziel (separat vom GPX-Export)"
            >
              <ExternalLink size={13} /> Ziel in OsmAnd
            </a>
          )}
          <p className="gpx-ios-hint gpx-ios-hint--muted">
            Falls OsmAnd nicht im Share-Menü liegt: „In Dateien sichern“ → in OsmAnd öffnen.
          </p>

          {osmNotice && (
            <div
              role="alert"
              className={`alert-banner ${
                osmNotice.kind === 'info' ? 'alert-banner--info' : 'alert-banner--warning'
              }`}
            >
              {osmNotice.kind === 'info' ? (
                <CheckCircle2 size={14} style={{ flexShrink: 0 }} />
              ) : (
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              )}
              <span>{osmNotice.text}</span>
            </div>
          )}
        </>
      )}

      {/* OVERNIGHT FIELDS */}
      {sequence.kind === 'overnight' && (
        <>
          <div className="control-grid">
            <label className="seq-field">
              <span className="field-label">Unterkunftstyp</span>
              <select
                value={sequence.overnight_type || 'Hütte / Refuge'}
                onChange={(e) =>
                  update({
                    overnight_type: e.target.value as TourSequence['overnight_type'],
                  })
                }
              >
                <option value="Hütte / Refuge">Hütte / Refuge</option>
                <option value="Camping">Camping</option>
                <option value="Gîte / Gasthof">Gîte / Gasthof</option>
                <option value="Hotel / Pension">Hotel / Pension</option>
              </select>
            </label>
            <label className="seq-field">
              <span className="field-label">Check-in / Zeiten</span>
              <input
                type="text"
                value={sequence.checkin_note || ''}
                placeholder="z. B. bis 19:30 Uhr"
                onChange={(e) => update({ checkin_note: e.target.value })}
              />
            </label>
          </div>

          <div className="seq-endpoint-row">
            <label className="seq-field" style={{ flex: 1 }}>
              <span className="field-label">Name &amp; Ort der Unterkunft</span>
              <input
                type="text"
                value={sequence.location_name || ''}
                onChange={(e) => update({ location_name: e.target.value })}
              />
            </label>
            <button
              type="button"
              className={`btn seq-pick-btn${activePickField === 'location' ? ' btn--primary' : ''}`}
              onClick={() => onRequestMapPick('location')}
              title="Standort der Unterkunft auf Karte tippen"
            >
              <Crosshair size={13} />
            </button>
          </div>

          <label className="seq-field">
            <span className="field-label">Radstellplatz &amp; Laden</span>
            <input
              type="text"
              value={sequence.bike_storage_note || ''}
              placeholder="z. B. abschließbarer Veloraum, Steckdose"
              onChange={(e) => update({ bike_storage_note: e.target.value })}
            />
          </label>

          <div className="seq-endpoint-row">
            <label className="seq-field" style={{ flex: 1 }}>
              <span className="field-label">Website / Buchungslink</span>
              <input
                type="url"
                value={sequence.booking_url || ''}
                placeholder="https://..."
                onChange={(e) => update({ booking_url: e.target.value })}
              />
            </label>
            {sequence.booking_url && (
              <a
                href={sequence.booking_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn seq-pick-btn"
                title="Website öffnen"
              >
                <ExternalLink size={13} />
              </a>
            )}
          </div>
        </>
      )}

      {/* Common Summary + Personal Notes */}
      <label className="seq-field">
        <span className="field-label">Kurzbeschreibung</span>
        <textarea
          rows={2}
          value={sequence.summary}
          onChange={(e) => update({ summary: e.target.value })}
        />
      </label>

      <label className="seq-field">
        <span className="field-label">Eigene Detail-Notizen (Packliste, Einkehr, Buchungscode …)</span>
        <textarea
          rows={2}
          value={sequence.notes}
          placeholder="z. B. Hüttenschlafsack, Wasserquelle bei km 34, Reservierungsnummer …"
          onChange={(e) => update({ notes: e.target.value })}
        />
      </label>
    </div>
  );
}
