import { useMemo, useState } from 'react';
import { Calendar, CalendarPlus, ExternalLink, MapPin, MessageSquare, Route, Trash2 } from 'lucide-react';
import type { CountryCode, KnowledgeNode } from '../types/graph';

interface Events2027PanelProps {
  events: KnowledgeNode[];
  commentCountsByTarget: Record<string, number>;
  onInspectEvent: (eventNode: KnowledgeNode) => void;
  onPlanArrivalToEvent: (eventNode: KnowledgeNode) => void;
  onAddEvent: () => void;
  onDeleteCustomEvent: (id: string) => void;
}

export default function Events2027Panel({
  events,
  commentCountsByTarget,
  onInspectEvent,
  onPlanArrivalToEvent,
  onAddEvent,
  onDeleteCustomEvent,
}: Events2027PanelProps) {
  const [countryFilter, setCountryFilter] = useState<'ALL' | CountryCode>('ALL');

  const sortedEvents = useMemo(() => {
    return [...events]
      .filter((e) => countryFilter === 'ALL' || e.country === countryFilter)
      .sort((a, b) => (a.event_date || '').localeCompare(b.event_date || ''));
  }, [events, countryFilter]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="alert-banner alert-banner--info">
        <Calendar size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          <strong>Radevents 2027 als zeitliche Knoten:</strong> Mit einem Klick planst du die
          autofreie Bahnanreise direkt auf das passende Event-Datum.
        </span>
      </div>

      <button
        id="btn-add-event"
        type="button"
        className="btn btn--full"
        style={{ minHeight: 44 }}
        onClick={onAddEvent}
      >
        <CalendarPlus size={14} /> Event hinzufügen
      </button>

      <div className="presets-bar" role="group" aria-label="Region filtern">
        {(
          [
            { id: 'ALL', label: `Alle (${events.length})` },
            { id: 'DE', label: 'Deutschland' },
            { id: 'FR', label: 'Frankreich' },
            { id: 'CH', label: 'Schweiz' },
            { id: 'AT', label: 'Österreich' },
            { id: 'IT', label: 'Norditalien' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`preset-chip${countryFilter === tab.id ? ' preset-chip--active' : ''}`}
            onClick={() => setCountryFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {sortedEvents.map((evt) => {
        const cmtCount = commentCountsByTarget[evt.id] || 0;
        return (
          <article key={evt.id} className="itinerary-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 4 }}>
                  <span className="badge badge--rail">
                    <Calendar size={11} /> {evt.event_date_label || evt.event_date}
                  </span>
                  {evt.event_category && (
                    <span className="badge badge--bike">{evt.event_category}</span>
                  )}
                  <span className="badge badge--neutral">{evt.country}</span>
                </div>
                <h2 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 800 }}>{evt.name}</h2>
                <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                  {evt.region_label}
                </span>
              </div>
              {cmtCount > 0 && (
                <span className="badge badge--walk">
                  <MessageSquare size={11} /> {cmtCount}
                </span>
              )}
            </div>

            <p style={{ margin: 0, fontSize: '0.79rem', lineHeight: 1.46, color: 'var(--ink-secondary)' }}>
              {evt.accessibility_notes}
            </p>

            <div className="leg-note">
              <strong>Bahn &amp; Anreise:</strong> {evt.elevator_notes}
            </div>

            <div className="action-row">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => onPlanArrivalToEvent(evt)}
              >
                <Route size={14} /> Anreise planen
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onInspectEvent(evt)}
              >
                <MapPin size={14} /> Karte &amp; Notizen
              </button>
            </div>

            {evt.id.startsWith('evt-custom-') && (
              <button
                type="button"
                className="btn"
                style={{ minHeight: 44 }}
                onClick={() => onDeleteCustomEvent(evt.id)}
              >
                <Trash2 size={14} /> Eigenen Eintrag löschen
              </button>
            )}

            {evt.event_url && (
              <a
                href={evt.event_url}
                target="_blank"
                rel="noopener noreferrer"
                className="deeplink-item"
                style={{ padding: '6px 9px' }}
              >
                <span style={{ fontWeight: 600, fontSize: '0.75rem' }}>Offizielle Event-Website</span>
                <ExternalLink size={13} color="var(--rail-700)" />
              </a>
            )}
          </article>
        );
      })}
    </div>
  );
}
