import { useState } from 'react';
import {
  Accessibility,
  Bike,
  Bookmark,
  Check,
  Footprints,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { KnowledgeNode, RouteEndpoint, TravelProfile } from '../types/graph';
import type { QuickTrip } from '../lib/quickTripsStore';
import PlaceSearchInput from './PlaceSearchInput';

interface QuickTripsModalProps {
  trips: QuickTrip[];
  currentFrom: RouteEndpoint;
  currentTo: RouteEndpoint;
  currentProfile: TravelProfile;
  graphNodes: KnowledgeNode[];
  customNodes: KnowledgeNode[];
  onSelectTrip: (trip: QuickTrip) => void;
  onSaveTrips: (next: QuickTrip[]) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

const PROFILE_META: Record<TravelProfile, { label: string }> = {
  bike: { label: 'Mit Rad' },
  walk: { label: 'Zu Fuß' },
  accessible: { label: 'Stufenarm' },
};

export default function QuickTripsModal({
  trips,
  currentFrom,
  currentTo,
  currentProfile,
  graphNodes,
  customNodes,
  onSelectTrip,
  onSaveTrips,
  onResetDefaults,
  onClose,
}: QuickTripsModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftFrom, setDraftFrom] = useState<RouteEndpoint>(currentFrom);
  const [draftTo, setDraftTo] = useState<RouteEndpoint>(currentTo);
  const [draftProfile, setDraftProfile] = useState<TravelProfile>(currentProfile);

  const alreadySavedCurrent = trips.some(
    (t) =>
      t.from.id === currentFrom.id &&
      t.to.id === currentTo.id &&
      t.profile === currentProfile
  );
  const canQuickSaveCurrent = currentFrom.id !== currentTo.id && !alreadySavedCurrent;

  const startCreate = () => {
    setEditingId(null);
    setIsCreating(true);
    setDraftLabel('');
    setDraftFrom(currentFrom);
    setDraftTo(currentTo);
    setDraftProfile(currentProfile);
  };

  const startEdit = (trip: QuickTrip) => {
    setIsCreating(false);
    setEditingId(trip.id);
    setDraftLabel(trip.label);
    setDraftFrom(trip.from);
    setDraftTo(trip.to);
    setDraftProfile(trip.profile);
  };

  const cancelEditor = () => {
    setEditingId(null);
    setIsCreating(false);
  };

  const handleSaveCurrentQuick = () => {
    if (!canQuickSaveCurrent) return;
    const countrySuffix =
      currentFrom.country !== currentTo.country
        ? ` (${currentFrom.country}/${currentTo.country})`
        : '';
    const nextTrip: QuickTrip = {
      id: `qt-${Date.now()}`,
      label: `${currentFrom.shortName} → ${currentTo.shortName}${countrySuffix}`,
      from: currentFrom,
      to: currentTo,
      profile: currentProfile,
    };
    onSaveTrips([nextTrip, ...trips]);
  };

  const handleSubmitEditor = (evt: React.FormEvent) => {
    evt.preventDefault();
    if (draftFrom.id === draftTo.id) return;
    const computedLabel =
      draftLabel.trim() ||
      `${draftFrom.shortName} → ${draftTo.shortName}${
        draftFrom.country !== draftTo.country ? ` (${draftFrom.country}/${draftTo.country})` : ''
      }`;

    if (isCreating) {
      const nextTrip: QuickTrip = {
        id: `qt-${Date.now()}`,
        label: computedLabel,
        from: draftFrom,
        to: draftTo,
        profile: draftProfile,
      };
      onSaveTrips([nextTrip, ...trips]);
    } else if (editingId) {
      const updated = trips.map((t) =>
        t.id === editingId
          ? {
              ...t,
              label: computedLabel,
              from: draftFrom,
              to: draftTo,
              profile: draftProfile,
            }
          : t
      );
      onSaveTrips(updated);
    }
    cancelEditor();
  };

  const handleDelete = (tripId: string) => {
    if (editingId === tripId) cancelEditor();
    onSaveTrips(trips.filter((t) => t.id !== tripId));
  };

  const editorOpen = isCreating || editingId !== null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Schnelltouren verwalten und starten"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-sheet quick-trips-modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Bookmark size={16} color="var(--pine-700)" aria-hidden="true" />
              <span>Schnelltouren ({trips.length})</span>
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
              1-Klick starten, bearbeiten oder eigene Lieblingsstrecken lokal speichern.
            </p>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </header>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Quick Actions */}
          <div className="quick-trips-toolbar">
            <button
              type="button"
              className="btn btn--primary"
              style={{ flex: 1, fontSize: '0.76rem', padding: '7px 10px' }}
              disabled={!canQuickSaveCurrent}
              onClick={handleSaveCurrentQuick}
              title={
                alreadySavedCurrent
                  ? 'Aktuelle Strecke ist bereits gespeichert'
                  : 'Aktuelle Start-Ziel-Strecke als Schnelltour merken'
              }
            >
              <Bookmark size={13} />
              <span>
                {alreadySavedCurrent
                  ? 'Aktuelle Route gemerkt'
                  : `Aktuelle Route merken (${currentFrom.shortName} → ${currentTo.shortName})`}
              </span>
            </button>
            <button
              type="button"
              className="btn"
              style={{ fontSize: '0.76rem', padding: '7px 10px' }}
              onClick={startCreate}
            >
              <Plus size={14} /> Neu
            </button>
          </div>

          {/* Inline Create / Edit Form */}
          {editorOpen && (
            <form className="quick-trip-editor" onSubmit={handleSubmitEditor}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '0.82rem' }}>
                  {isCreating ? 'Neue Schnelltour anlegen' : 'Schnelltour bearbeiten'}
                </strong>
                <button
                  type="button"
                  className="close-btn"
                  style={{ width: 24, height: 24 }}
                  onClick={cancelEditor}
                  aria-label="Bearbeitung abbrechen"
                >
                  <X size={13} />
                </button>
              </div>

              <label className="compact-input" htmlFor="qt-label-input">
                <span className="field-label">Name (optional)</span>
                <input
                  id="qt-label-input"
                  type="text"
                  value={draftLabel}
                  onChange={(e) => setDraftLabel(e.target.value)}
                  placeholder={`${draftFrom.shortName} → ${draftTo.shortName}`}
                />
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <PlaceSearchInput
                  id="qt-from-input"
                  label="Start"
                  dotVariant="start"
                  value={draftFrom}
                  graphNodes={graphNodes}
                  customNodes={customNodes}
                  hideMapPick
                  onSelect={setDraftFrom}
                />
                <PlaceSearchInput
                  id="qt-to-input"
                  label="Ziel"
                  dotVariant="end"
                  value={draftTo}
                  graphNodes={graphNodes}
                  customNodes={customNodes}
                  hideMapPick
                  onSelect={setDraftTo}
                />
              </div>

              <div className="segmented-control" role="group" aria-label="Modus für Schnelltour">
                <button
                  type="button"
                  className={`segment-btn${draftProfile === 'bike' ? ' segment-btn--active' : ''}`}
                  onClick={() => setDraftProfile('bike')}
                >
                  <Bike size={13} /> Mit Rad
                </button>
                <button
                  type="button"
                  className={`segment-btn${draftProfile === 'walk' ? ' segment-btn--active' : ''}`}
                  onClick={() => setDraftProfile('walk')}
                >
                  <Footprints size={13} /> Zu Fuß
                </button>
                <button
                  type="button"
                  className={`segment-btn${draftProfile === 'accessible' ? ' segment-btn--active' : ''}`}
                  onClick={() => setDraftProfile('accessible')}
                >
                  <Accessibility size={13} /> Stufenarm
                </button>
              </div>

              {draftFrom.id === draftTo.id && (
                <div className="alert-banner alert-banner--warning" style={{ padding: '6px 9px', fontSize: '0.73rem' }}>
                  Start und Ziel müssen unterschiedlich sein.
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn" style={{ padding: '6px 12px', fontSize: '0.76rem' }} onClick={cancelEditor}>
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="btn btn--primary"
                  style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                  disabled={draftFrom.id === draftTo.id}
                >
                  <Check size={14} /> Speichern
                </button>
              </div>
            </form>
          )}

          {/* Trips List */}
          {trips.length === 0 ? (
            <div className="alert-banner alert-banner--info">
              Keine Schnelltouren gespeichert. Tippe auf „Neu“ oder „Standard wiederherstellen“.
            </div>
          ) : (
            <div className="quick-trip-list" role="list">
              {trips.map((trip) => {
                const isCurrent =
                  trip.from.id === currentFrom.id && trip.to.id === currentTo.id;
                const isEditing = editingId === trip.id;
                return (
                  <div
                    key={trip.id}
                    className={`quick-trip-row${isCurrent ? ' quick-trip-row--active' : ''}${
                      isEditing ? ' quick-trip-row--editing' : ''
                    }`}
                    role="listitem"
                  >
                    <button
                      type="button"
                      className="quick-trip-main"
                      onClick={() => {
                        onSelectTrip(trip);
                        onClose();
                      }}
                    >
                      <div className="quick-trip-title">
                        <span>{trip.label}</span>
                        <span className="badge badge--neutral">
                          {PROFILE_META[trip.profile]?.label || 'Mit Rad'}
                        </span>
                      </div>
                      <div className="quick-trip-sub">
                        {trip.from.shortName} ({trip.from.country}) → {trip.to.shortName} ({trip.to.country})
                      </div>
                    </button>

                    <div className="quick-trip-actions">
                      <button
                        type="button"
                        className="icon-btn-sm"
                        onClick={() => startEdit(trip)}
                        title="Schnelltour bearbeiten"
                        aria-label={`${trip.label} bearbeiten`}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn-sm icon-btn-sm--danger"
                        onClick={() => handleDelete(trip.id)}
                        title="Schnelltour löschen"
                        aria-label={`${trip.label} löschen`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <footer
          className="modal-footer"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            padding: '10px 18px',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <button
            type="button"
            className="btn"
            style={{ fontSize: '0.74rem', padding: '6px 10px' }}
            onClick={() => {
              cancelEditor();
              onResetDefaults();
            }}
          >
            <RotateCcw size={13} /> Standard
          </button>
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Fertig
          </button>
        </footer>
      </div>
    </div>
  );
}
