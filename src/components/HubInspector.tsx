import {
  Accessibility,
  ArrowRight,
  Bike,
  Calendar,
  MapPin,
  TrainFront,
  X,
} from 'lucide-react';
import type { ElevatorStatus, KnowledgeNode } from '../types/graph';

interface HubInspectorProps {
  node: KnowledgeNode;
  onClose: () => void;
  onSetStart: (nodeId: string) => void;
  onSetEnd: (nodeId: string) => void;
}

const ELEVATOR_LABELS: Record<ElevatorStatus, { label: string; badgeClass: string }> = {
  step_free: { label: 'Komplett ebenerdig', badgeClass: 'badge--walk' },
  ramp_only: { label: 'Stufenfreie Rampen', badgeClass: 'badge--walk' },
  operational: { label: 'Aufzüge vorhanden', badgeClass: 'badge--rail' },
  caution: { label: 'Aufzug prüfen / Puffer', badgeClass: 'badge--bus' },
};

const NODE_TYPE_LABELS: Record<KnowledgeNode['type'], string> = {
  hub: 'Start-Hub · Bahnhof',
  region: 'Kuratierte Naturregion',
  poi: 'Zwischenziel / Grenzpunkt',
  accommodation: 'Unterkunfts-Platzhalter',
  event: 'Event-Knoten (Zeitpunkt)',
};

export default function HubInspector({
  node,
  onClose,
  onSetStart,
  onSetEnd,
}: HubInspectorProps) {
  const elevatorMeta = ELEVATOR_LABELS[node.elevator_status];
  const isRoutable = node.type === 'hub' || node.type === 'region' || node.type === 'poi';
  const ratingPct = Math.round((node.bike_transfer_rating / 5) * 100);

  return (
    <aside className="inspector-panel" aria-label={`Details zu ${node.name}`}>
      <div className="inspector-header">
        <div>
          <span className="badge badge--neutral">
            {NODE_TYPE_LABELS[node.type]} · {node.country}
          </span>
          <h2>{node.name}</h2>
          <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            {node.region_label} · {node.elevation_m} m ü. NN ·{' '}
            {node.coordinates[1].toFixed(4)}, {node.coordinates[0].toFixed(4)}
          </span>
        </div>
        <button
          type="button"
          className="close-btn"
          onClick={onClose}
          aria-label="Detailkarte schließen"
        >
          <X size={16} />
        </button>
      </div>

      {node.event_date && (
        <div className="alert-banner alert-banner--info">
          <Calendar size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>Geplanter Termin im Wissensgraphen: {node.event_date}</span>
        </div>
      )}

      <div className="rating-bar-wrap">
        <div className="rating-bar-top">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Bike size={14} /> Rad-Umstiegsqualität
          </span>
          <span style={{ fontFamily: 'var(--font-mono)' }}>
            {node.bike_transfer_rating.toFixed(1)} / 5.0
          </span>
        </div>
        <div className="rating-track">
          <div className="rating-fill" style={{ width: `${ratingPct}%` }} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
          <span className={`badge ${elevatorMeta.badgeClass}`}>
            <Accessibility size={12} /> {elevatorMeta.label}
          </span>
          {node.platforms && (
            <span className="badge badge--neutral">
              <TrainFront size={12} /> {node.platforms} Gleise
            </span>
          )}
        </div>
      </div>

      <div>
        <h3 className="inspector-section-title">Barrierefreiheit &amp; Umstieg</h3>
        <p style={{ margin: '0 0 6px', fontSize: '0.8rem', lineHeight: 1.45 }}>
          {node.accessibility_notes}
        </p>
        <p style={{ margin: 0, fontSize: '0.77rem', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
          {node.elevator_notes}
        </p>
      </div>

      {node.type === 'hub' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 6,
            fontSize: '0.74rem',
          }}
        >
          <div className="stat-tile">
            <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
              {node.recommended_transfer_min.walk} Min.
            </div>
            <div className="stat-label">Puffer Fuß</div>
          </div>
          <div className="stat-tile">
            <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
              {node.recommended_transfer_min.bike} Min.
            </div>
            <div className="stat-label">Puffer Rad</div>
          </div>
          <div className="stat-tile">
            <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
              {node.recommended_transfer_min.accessible} Min.
            </div>
            <div className="stat-label">Barrierefrei</div>
          </div>
        </div>
      )}

      <div>
        <h3 className="inspector-section-title">Infrastruktur &amp; Anschlüsse</h3>
        <ul className="inspector-list">
          {node.bike_infrastructure.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>

      {node.community_notes.length > 0 && (
        <div>
          <h3 className="inspector-section-title">Erfahrungswerte (Wissensgraph)</h3>
          <ul className="inspector-list">
            {node.community_notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}

      {isRoutable && (
        <div className="action-row">
          <button
            type="button"
            className="btn"
            onClick={() => onSetStart(node.id)}
          >
            <MapPin size={14} /> Als Start
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => onSetEnd(node.id)}
          >
            Als Ziel <ArrowRight size={14} />
          </button>
        </div>
      )}
    </aside>
  );
}
