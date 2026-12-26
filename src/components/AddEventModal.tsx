import { useRef, useState } from 'react';
import { CalendarPlus, ClipboardCopy, FileUp, X } from 'lucide-react';
import type { KnowledgeNode, RouteEndpoint } from '../types/graph';
import PlaceSearchInput from './PlaceSearchInput';
import { parseIcsEvents, type EventInput } from '../lib/customEventStore';

interface AddEventModalProps {
  graphNodes: KnowledgeNode[];
  customNodes: KnowledgeNode[];
  existingCustomEvents: EventInput[];
  onSave: (events: EventInput[]) => void;
  onClose: () => void;
}

const EMPTY_PLACE: RouteEndpoint = {
  kind: 'custom',
  id: 'event-place-empty',
  name: '',
  shortName: '',
  subtitle: '',
  country: 'DE',
  coordinates: [0, 0],
};

const CATEGORIES = ['Radevent', 'Autofreier Radtag', 'Festival', 'Wandern', 'Markt / Fest', 'Sonstiges'];

export default function AddEventModal({
  graphNodes,
  customNodes,
  existingCustomEvents,
  onSave,
  onClose,
}: AddEventModalProps) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [url, setUrl] = useState('');
  const [place, setPlace] = useState<RouteEndpoint>(EMPTY_PLACE);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const hasPlace = place.id !== EMPTY_PLACE.id && place.name.trim().length > 0;
  const canSave = name.trim().length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today && hasPlace;

  const handleSave = () => {
    if (!canSave) return;
    const safeUrl = /^https?:\/\//i.test(url.trim()) ? url.trim() : undefined;
    onSave([
      {
        name: name.trim(),
        date,
        category,
        url: safeUrl,
        coordinates: place.coordinates,
        country: place.country,
        region_label: place.name,
      },
    ]);
    onClose();
  };

  const handleIcs = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    setMessage(null);
    try {
      const text = await file.text();
      const result = await parseIcsEvents(text);
      if (result.events.length === 0) {
        setMessage({
          kind: 'error',
          text: `Keine importierbaren Termine gefunden (ohne Ort: ${result.skippedNoLocation}, außerhalb DE/CH/FR/AT/Nord-IT: ${result.skippedOutsideRegion}, vergangene Termine werden ignoriert).`,
        });
      } else {
        onSave(result.events);
        onClose();
      }
    } catch {
      setMessage({ kind: 'error', text: 'Die Datei konnte nicht gelesen werden.' });
    } finally {
      setImporting(false);
    }
  };

  const handleCopyJson = async () => {
    const payload = JSON.stringify(
      existingCustomEvents.length > 0 ? existingCustomEvents : [],
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(payload);
      setMessage({
        kind: 'ok',
        text: `${existingCustomEvents.length} Event(s) als JSON kopiert – für Admins: in public/data/events-extra.json einfügen.`,
      });
    } catch {
      setMessage({ kind: 'error', text: 'Zwischenablage nicht verfügbar.' });
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Event hinzufügen"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <span className="badge badge--rail">Eigener Eintrag</span>
            <h2 style={{ margin: '4px 0 0', fontSize: '1.05rem', fontWeight: 800 }}>
              Event hinzufügen
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: '0.77rem', color: 'var(--ink-secondary)' }}>
              Das Event erscheint in Suche, Karte und Events-Liste und lässt sich direkt als Ziel
              wählen. Gespeichert wird nur auf diesem Gerät.
            </p>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label className="field-label" htmlFor="evt-name">
              Name
            </label>
            <input
              id="evt-name"
              className="field-input"
              value={name}
              maxLength={80}
              placeholder="z. B. Sellaronda Bike Day 2027"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label className="field-label" htmlFor="evt-date">
                Datum
              </label>
              <input
                id="evt-date"
                type="date"
                className="field-input"
                min={today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="evt-cat">
                Kategorie
              </label>
              <select
                id="evt-cat"
                className="field-select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <PlaceSearchInput
            id="evt-place"
            label="Ort"
            dotVariant="end"
            value={place}
            graphNodes={graphNodes}
            customNodes={customNodes}
            hideMapPick
            onSelect={setPlace}
          />

          <div>
            <label className="field-label" htmlFor="evt-url">
              Website (optional)
            </label>
            <input
              id="evt-url"
              className="field-input"
              inputMode="url"
              value={url}
              placeholder="https://…"
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>

          {message && (
            <div
              role="status"
              className={`alert-banner ${message.kind === 'ok' ? 'alert-banner--info' : 'alert-banner--error'}`}
            >
              <span>{message.text}</span>
            </div>
          )}

          <button
            type="button"
            className="btn btn--primary btn--full"
            disabled={!canSave}
            onClick={handleSave}
            style={{ minHeight: 44 }}
          >
            <CalendarPlus size={15} /> Event speichern
          </button>

          <details className="route-more-wrap">
            <summary className="route-more-toggle" style={{ minHeight: 44 }}>
              Mehr: .ics importieren · Admin-Export
            </summary>
            <div className="route-more-drawer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input
                ref={fileRef}
                type="file"
                accept=".ics,text/calendar"
                hidden
                onChange={(e) => {
                  void handleIcs(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn btn--full"
                style={{ minHeight: 44 }}
                disabled={importing}
                onClick={() => fileRef.current?.click()}
              >
                <FileUp size={14} /> {importing ? 'Importiere …' : 'Kalenderdatei (.ics) importieren'}
              </button>
              <button
                type="button"
                className="btn btn--full"
                style={{ minHeight: 44 }}
                onClick={handleCopyJson}
              >
                <ClipboardCopy size={14} /> Meine Events als JSON kopieren
              </button>
              <small style={{ color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                Admins können Events für alle Nutzer in <code>public/data/events-extra.json</code>{' '}
                eintragen (Format = kopiertes JSON). Beim Import wird der Ort automatisch
                gesucht; Termine außerhalb von DE/CH/FR/AT/Nord-IT werden übersprungen.
              </small>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
