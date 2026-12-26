import { useState } from 'react';
import {
  Bike,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileJson,
  Map as MapIcon,
  Mountain,
  Plus,
  RotateCcw,
  Tent,
  TrainFront,
  Trash2,
} from 'lucide-react';
import type {
  AssistLevel,
  KnowledgeNode,
  PersonalProfile,
  SequenceKind,
  SequenceStatus,
  TourSequence,
  WeekendTour,
} from '../types/graph';
import {
  createBlankSequence,
  createNewCustomWeekendTour,
  ensureTourSequences,
  getNextFridayIso,
} from '../lib/weekendTourStore';
import { simulateWeekendTourBattery } from '../lib/personalProfile';
import SequenceDetailEditor, { type SequenceMapPickField } from './SequenceDetailEditor';

interface WeekendToursPanelProps {
  tours: WeekendTour[];
  editedCuratedIds: Set<string>;
  activeTour: WeekendTour | null;
  selectedSequenceId: string | null;
  activePickTarget: { sequenceId: string; field: SequenceMapPickField } | null;
  hubNodes: KnowledgeNode[];
  nodeMap: Map<string, KnowledgeNode>;
  personalProfile: PersonalProfile;
  onSelectTour: (tour: WeekendTour) => void;
  onSelectSequence: (sequenceId: string | null) => void;
  onUpdateTour: (updatedTour: WeekendTour) => void;
  onCreateTour: (newTour: WeekendTour) => void;
  onResetCuratedTour: (tourId: string) => void;
  onDeleteCustomTour: (tourId: string) => void;
  onRequestSequenceMapPick: (sequenceId: string, field: SequenceMapPickField) => void;
  onOpenTransitInPlanner: (seq: TourSequence, dateIso: string) => void;
  onDownloadTourGpx: (tour: WeekendTour) => void;
  onDownloadSequenceGpx: (tour: WeekendTour, seq: TourSequence) => void;
  onDownloadTourIcs: (tour: WeekendTour, startFridayIso: string) => void;
  onDownloadTourJson: (tour: WeekendTour) => void;
  onApplyAssistMode: (mode: AssistLevel) => void;
  onOpenProfileModal: () => void;
}

const STATUS_META: Record<SequenceStatus, { label: string; className: string }> = {
  planned: { label: 'Geplant', className: 'badge--neutral' },
  requested: { label: 'Angefragt', className: 'badge--bus' },
  booked: { label: 'Gebucht', className: 'badge--walk' },
  verified: { label: 'Geprüft ✓', className: 'badge--rail' },
};

function getTourMetrics(tour: WeekendTour) {
  const seqs = ensureTourSequences(tour);
  const bikeSeqs = seqs.filter((s) => s.kind === 'bike_stage');
  const totalKm = Math.round(bikeSeqs.reduce((sum, s) => sum + (s.distance_km || 0), 0));
  const totalElev = Math.round(bikeSeqs.reduce((sum, s) => sum + (s.elevation_gain_m || 0), 0));
  const readyCount = seqs.filter((s) => s.status === 'booked' || s.status === 'verified').length;
  return { seqs, totalKm, totalElev, readyCount };
}

export default function WeekendToursPanel({
  tours,
  editedCuratedIds,
  activeTour,
  selectedSequenceId,
  activePickTarget,
  hubNodes,
  nodeMap,
  personalProfile,
  onSelectTour,
  onSelectSequence,
  onUpdateTour,
  onCreateTour,
  onResetCuratedTour,
  onDeleteCustomTour,
  onRequestSequenceMapPick,
  onOpenTransitInPlanner,
  onDownloadTourGpx,
  onDownloadSequenceGpx,
  onDownloadTourIcs,
  onDownloadTourJson,
  onApplyAssistMode,
  onOpenProfileModal,
}: WeekendToursPanelProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newRegion, setNewRegion] = useState('Alpen & Oberrhein (DE/CH/FR/AT/IT)');
  const [newDate, setNewDate] = useState(getNextFridayIso);
  const [newDifficulty, setNewDifficulty] = useState<WeekendTour['difficulty']>('Mittel');
  const [newBikeType, setNewBikeType] = useState('Gravel / Bikepacking');
  const [startHubId, setStartHubId] = useState<string>(hubNodes[0]?.id || 'colmar');
  const [endHubId, setEndHubId] = useState<string>(hubNodes[1]?.id || 'basel-sbb');

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const startHub = hubNodes.find((h) => h.id === startHubId) || hubNodes[0];
    const endHub = hubNodes.find((h) => h.id === endHubId) || hubNodes[1] || startHub;
    if (!startHub || !endHub) return;

    const created = createNewCustomWeekendTour({
      title: newTitle || `Wochenende ${startHub.short_name} → ${endHub.short_name}`,
      region: newRegion,
      startDate: newDate,
      difficulty: newDifficulty,
      bikeType: newBikeType,
      startStationName: startHub.name,
      startCoords: startHub.coordinates,
      startCountry: startHub.country,
      endStationName: endHub.name,
      endCoords: endHub.coordinates,
      endCountry: endHub.country,
    });
    onCreateTour(created);
    setShowCreateForm(false);
    setNewTitle('');
  };

  const activeMetrics = activeTour ? getTourMetrics(activeTour) : null;

  const handleSequenceChange = (updatedSeq: TourSequence) => {
    if (!activeTour || !activeMetrics) return;
    const nextSequences = activeMetrics.seqs.map((s) => (s.id === updatedSeq.id ? updatedSeq : s));
    onUpdateTour({
      ...activeTour,
      sequences: nextSequences,
    });
  };

  const handleMoveSequence = (seqId: string, direction: 'up' | 'down') => {
    if (!activeTour || !activeMetrics) return;
    const list = [...activeMetrics.seqs];
    const idx = list.findIndex((s) => s.id === seqId);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= list.length) return;
    [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
    const reindexed = list.map((s, i) => ({ ...s, order: i + 1 }));
    onUpdateTour({
      ...activeTour,
      sequences: reindexed,
    });
  };

  const handleDeleteSequence = (seqId: string) => {
    if (!activeTour || !activeMetrics || activeMetrics.seqs.length <= 1) return;
    const remaining = activeMetrics.seqs
      .filter((s) => s.id !== seqId)
      .map((s, i) => ({ ...s, order: i + 1 }));
    onUpdateTour({
      ...activeTour,
      sequences: remaining,
    });
    if (selectedSequenceId === seqId) {
      onSelectSequence(null);
    }
  };

  const handleAddSequence = (kind: SequenceKind) => {
    if (!activeTour || !activeMetrics) return;
    const last = activeMetrics.seqs[activeMetrics.seqs.length - 1];
    const fallbackCoords =
      last?.to_coordinates ||
      last?.location_coordinates ||
      activeTour.end_station.coordinates;
    const dayLabel = last?.day_label || 'Samstag';
    const created = createBlankSequence(
      kind,
      dayLabel,
      activeMetrics.seqs.length + 1,
      fallbackCoords
    );
    const nextSequences = [...activeMetrics.seqs, created];
    onUpdateTour({
      ...activeTour,
      sequences: nextSequences,
    });
    onSelectSequence(created.id);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="alert-banner alert-banner--info" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <Tent size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            <strong>Sequenz-Werkstatt (Fr–So):</strong> Klicke eine Tour &amp; bearbeite jede
            Sequenz (Bahn, Radetappe, Unterkunft) einzeln mit Live-Daten &amp; Kartenfokus.
          </span>
        </div>
      </div>

      {/* Create New Custom Weekend Tour Button / Form */}
      {!showCreateForm ? (
        <button
          id="btn-new-weekend-tour"
          type="button"
          className="btn btn--full"
          onClick={() => setShowCreateForm(true)}
        >
          <Plus size={14} /> Neue eigene Wochenendtour anlegen (7 Sequenzen)
        </button>
      ) : (
        <form className="itinerary-card" onSubmit={handleCreateSubmit}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '0.88rem' }}>Neue Wochenendtour anlegen</strong>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setShowCreateForm(false)}
            >
              Abbrechen
            </button>
          </div>

          <label className="seq-field">
            <span className="field-label">Tour-Titel</span>
            <input
              type="text"
              value={newTitle}
              placeholder="z. B. Südvogesen & Belchen-Runde"
              onChange={(e) => setNewTitle(e.target.value)}
            />
          </label>

          <div className="control-grid">
            <label className="seq-field">
              <span className="field-label">Region</span>
              <input
                type="text"
                value={newRegion}
                onChange={(e) => setNewRegion(e.target.value)}
              />
            </label>
            <label className="seq-field">
              <span className="field-label">Start-Freitag</span>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
              />
            </label>
          </div>

          <div className="control-grid">
            <label className="seq-field">
              <span className="field-label">Startbahnhof (Fr)</span>
              <select value={startHubId} onChange={(e) => setStartHubId(e.target.value)}>
                {hubNodes.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.short_name} ({h.country})
                  </option>
                ))}
              </select>
            </label>
            <label className="seq-field">
              <span className="field-label">Zielbahnhof (So)</span>
              <select value={endHubId} onChange={(e) => setEndHubId(e.target.value)}>
                {hubNodes.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.short_name} ({h.country})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="control-grid">
            <label className="seq-field">
              <span className="field-label">Schwierigkeit</span>
              <select
                value={newDifficulty}
                onChange={(e) => setNewDifficulty(e.target.value as WeekendTour['difficulty'])}
              >
                <option value="Einsteigerfreundlich">Einsteigerfreundlich</option>
                <option value="Mittel">Mittel</option>
                <option value="Sportlich">Sportlich</option>
              </select>
            </label>
            <label className="seq-field">
              <span className="field-label">Rad-Typ</span>
              <input
                type="text"
                value={newBikeType}
                onChange={(e) => setNewBikeType(e.target.value)}
              />
            </label>
          </div>

          <button type="submit" className="btn btn--primary btn--full">
            <Plus size={14} /> 7-Sequenzen-Tour erstellen &amp; bearbeiten
          </button>
        </form>
      )}

      {/* Compact Tour Switcher List */}
      <div className="weekend-tour-switcher" role="list" aria-label="Wochenendtouren auswählen">
        {tours.map((tour) => {
          const isActive = activeTour?.id === tour.id;
          const m = getTourMetrics(tour);
          const isEdited = editedCuratedIds.has(tour.id);
          return (
            <button
              key={tour.id}
              type="button"
              className={`weekend-switcher-item${isActive ? ' weekend-switcher-item--active' : ''}`}
              onClick={() => onSelectTour(tour)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
                <strong style={{ fontSize: '0.84rem', textAlign: 'left' }}>{tour.title}</strong>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--pine-700)', whiteSpace: 'nowrap' }}>
                  {m.totalKm} km
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', marginTop: 4 }}>
                <span className="badge badge--neutral">{m.seqs.length} Sequenzen</span>
                <span className="badge badge--walk">{tour.difficulty}</span>
                {tour.is_custom && <span className="badge badge--bike">Eigene Tour</span>}
                {isEdited && !tour.is_custom && <span className="badge badge--bus">Angepasst</span>}
                {m.readyCount > 0 && (
                  <span className="badge badge--rail">
                    {m.readyCount}/{m.seqs.length} bereit
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Tour Detailed Sequence Workshop */}
      {activeTour && activeMetrics && (
        <section className="itinerary-card weekend-card--active" aria-label="Aktive Wochenendtour">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 4 }}>
                <span className="badge badge--walk">{activeTour.difficulty}</span>
                <span className="badge badge--bike">{activeTour.bike_type}</span>
                <span className="badge badge--neutral">{activeTour.countries.join(' / ')}</span>
              </div>
              <h2 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800 }}>{activeTour.title}</h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>{activeTour.region}</span>
            </div>
            <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', fontWeight: 700, color: 'var(--pine-700)' }}>
                {activeMetrics.totalKm} km · ↗ {activeMetrics.totalElev} hm
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                {activeMetrics.readyCount}/{activeMetrics.seqs.length} Sequenzen bereit
              </div>
            </div>
          </div>

          <p style={{ margin: 0, fontSize: '0.79rem', lineHeight: 1.46, color: 'var(--ink-secondary)' }}>
            {activeTour.summary}
          </p>

          {/* Friday Start Date + Map Focus Reset */}
          <div className="weekend-meta-bar">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.73rem', color: 'var(--ink-secondary)', fontWeight: 600 }}>
              <span>Start-Freitag:</span>
              <input
                type="date"
                value={activeTour.start_date || getNextFridayIso()}
                onChange={(e) =>
                  onUpdateTour({ ...activeTour, start_date: e.target.value })
                }
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  padding: '2px 6px',
                  background: 'var(--surface-elevated)',
                  fontSize: '0.73rem',
                }}
              />
            </label>

            {selectedSequenceId && (
              <button
                type="button"
                className="preset-chip"
                onClick={() => onSelectSequence(null)}
              >
                <MapIcon size={12} /> Gesamtroute zeigen
              </button>
            )}
          </div>

          {/* Sequence Timeline List */}
          {(() => {
            const batteryBySeq = simulateWeekendTourBattery(activeMetrics.seqs, personalProfile);
            return (
          <div className="sequence-list">
            {activeMetrics.seqs.map((seq, idx) => {
              const isSelected = selectedSequenceId === seq.id;
              const statusMeta = STATUS_META[seq.status] || STATUS_META.planned;
              const stageEst = batteryBySeq[seq.id];

              return (
                <div
                  key={seq.id}
                  className={`sequence-item${isSelected ? ' sequence-item--selected' : ''}`}
                >
                  <button
                    type="button"
                    className="sequence-item-trigger"
                    onClick={() => onSelectSequence(isSelected ? null : seq.id)}
                  >
                    <span className={`sequence-num sequence-num--${seq.kind}`}>
                      {seq.order}
                    </span>
                    <div className="sequence-item-body">
                      <div className="sequence-item-top">
                        <span className="badge badge--neutral" style={{ fontSize: '0.67rem' }}>
                          {seq.day_label.slice(0, 2)}
                        </span>
                        <span className={`badge ${statusMeta.className}`} style={{ fontSize: '0.67rem' }}>
                          {statusMeta.label}
                        </span>
                        {seq.kind === 'bike_stage' && seq.osm_enriched && (
                          <span className="badge badge--walk" style={{ fontSize: '0.66rem' }}>
                            <CheckCircle2 size={10} /> OSM
                          </span>
                        )}
                        {seq.kind === 'bike_stage' && stageEst?.isElectric && (
                          <span
                            className={`badge ${
                              stageEst.status === 'charge_needed'
                                ? 'battery-pill--charge'
                                : stageEst.status === 'tight'
                                  ? 'battery-pill--tight'
                                  : 'battery-pill--ok'
                            }`}
                            style={{ fontSize: '0.66rem' }}
                          >
                            {stageEst.status === 'charge_needed'
                              ? `⚡ Ladestopp ~${stageEst.chargeMinutesNeeded}m`
                              : `⚡ ${stageEst.startSocPct}%→${Math.max(0, stageEst.endSocPct)}%`}
                          </span>
                        )}
                        {seq.kind === 'overnight' && personalProfile.isElectric && (
                          <span className="badge battery-pill--ok" style={{ fontSize: '0.66rem' }}>
                            ⚡ Laden → 100%
                          </span>
                        )}
                      </div>

                      <div className="sequence-item-title">{seq.title}</div>

                      <div className="route-meta-row" style={{ fontSize: '0.72rem' }}>
                        {seq.kind === 'transit' && (
                          <>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <TrainFront size={11} color="var(--rail-700)" />
                              {seq.departure_time ? `ab ${seq.departure_time}` : 'Bahn'} · ~
                              {seq.train_duration_h ?? 2} Std.
                            </span>
                            {seq.transfer_buffer_min !== undefined && (
                              <span>· {seq.transfer_buffer_min} Min. Puffer</span>
                            )}
                          </>
                        )}
                        {seq.kind === 'bike_stage' && (
                          <>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <Bike size={11} color="var(--trail-600)" />
                              {seq.distance_km ?? '?'} km (~
                              {stageEst ? stageEst.durationH : seq.bike_duration_h ?? '?'} Std.)
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                              <Mountain size={11} /> ↗ {seq.elevation_gain_m ?? 0} hm
                            </span>
                            {stageEst?.isElectric && (
                              <span>· ~{stageEst.energyWh} Wh</span>
                            )}
                          </>
                        )}
                        {seq.kind === 'overnight' && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <Tent size={11} color="var(--pine-700)" />
                            {seq.overnight_type || 'Unterkunft'} · {seq.location_name || 'Ort offen'}
                          </span>
                        )}
                      </div>
                    </div>

                    <span style={{ color: 'var(--ink-muted)', flexShrink: 0 }}>
                      {isSelected ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </span>
                  </button>

                  {isSelected && (
                    <SequenceDetailEditor
                      tour={activeTour}
                      sequence={seq}
                      index={idx}
                      totalCount={activeMetrics.seqs.length}
                      nodeMap={nodeMap}
                      personalProfile={personalProfile}
                      stageEstimate={stageEst}
                      activePickField={
                        activePickTarget?.sequenceId === seq.id ? activePickTarget.field : null
                      }
                      onChange={handleSequenceChange}
                      onMove={(dir) => handleMoveSequence(seq.id, dir)}
                      onDelete={() => handleDeleteSequence(seq.id)}
                      onRequestMapPick={(field) => onRequestSequenceMapPick(seq.id, field)}
                      onOpenTransitInPlanner={onOpenTransitInPlanner}
                      onDownloadSequenceGpx={(s) => onDownloadSequenceGpx(activeTour, s)}
                      onApplyAssistMode={onApplyAssistMode}
                      onOpenProfileModal={onOpenProfileModal}
                    />
                  )}
                </div>
              );
            })}
          </div>
            );
          })()}

          {/* Add New Sequence Buttons */}
          <div>
            <div className="field-label" style={{ marginBottom: 5 }}>
              Weitere Sequenz anhängen
            </div>
            <div className="presets-bar">
              <button
                type="button"
                className="preset-chip"
                onClick={() => handleAddSequence('transit')}
              >
                + Bahnfahrt
              </button>
              <button
                type="button"
                className="preset-chip"
                onClick={() => handleAddSequence('bike_stage')}
              >
                + Radetappe
              </button>
              <button
                type="button"
                className="preset-chip"
                onClick={() => handleAddSequence('overnight')}
              >
                + Übernachtung
              </button>
            </div>
          </div>

          {/* Full Tour Exports & Management */}
          <div className="weekend-export-bar">
            <button
              type="button"
              className="btn"
              onClick={() => onDownloadTourGpx(activeTour)}
            >
              <Download size={13} /> Gesamt-GPX
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                onDownloadTourIcs(activeTour, activeTour.start_date || getNextFridayIso())
              }
            >
              <CalendarPlus size={13} /> Kalender (.ics)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onDownloadTourJson(activeTour)}
              title="Als Cloud-kompatibles JSON speichern"
            >
              <FileJson size={13} /> JSON
            </button>
            {activeTour.is_custom ? (
              <button
                type="button"
                className="btn"
                style={{ color: 'var(--danger-600)' }}
                onClick={() => onDeleteCustomTour(activeTour.id)}
                title="Eigene Tour löschen"
              >
                <Trash2 size={13} /> Löschen
              </button>
            ) : editedCuratedIds.has(activeTour.id) ? (
              <button
                type="button"
                className="btn"
                onClick={() => onResetCuratedTour(activeTour.id)}
                title="Auf kuratierte Standard-Sequenzen zurücksetzen"
              >
                <RotateCcw size={13} /> Zurücksetzen
              </button>
            ) : null}
          </div>
        </section>
      )}
    </div>
  );
}
