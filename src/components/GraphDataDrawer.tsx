import { Download, X } from 'lucide-react';
import type { KnowledgeGraph } from '../types/graph';

interface GraphDataDrawerProps {
  graph: KnowledgeGraph;
  onClose: () => void;
}

export default function GraphDataDrawer({ graph, onClose }: GraphDataDrawerProps) {
  const coreHubs = graph.nodes.filter((n) => n.is_core_hub);
  const regionsAndPois = graph.nodes.filter((n) => n.type === 'region' || n.type === 'poi');
  const placeholders = graph.nodes.filter((n) => n.type === 'accommodation' || n.type === 'event');

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(graph, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'knowledge-graph-suedbaden-vogesen.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const sampleSchema = {
    schema_version: graph.schema_version,
    pilot_region: graph.pilot_region.name,
    sample_hub: coreHubs[0],
    sample_cross_border_edge: graph.edges.find((e) => e.id === 'edge-breisach-neufbrisach-bike'),
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Wissensgraph Datenstruktur"
    >
      <div className="modal-card modal-card--wide">
        <div className="inspector-header">
          <div>
            <span className="badge badge--rail">Wissensgraph · Schema v{graph.schema_version}</span>
            <h2>Datenstruktur: {graph.pilot_region.name}</h2>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>

        <div className="stats-strip">
          <div className="stat-tile">
            <div className="stat-value">{coreHubs.length}</div>
            <div className="stat-label">Start-Hubs (DE &amp; FR)</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{regionsAndPois.length}</div>
            <div className="stat-label">Naturregionen &amp; POIs</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{graph.edges.length}</div>
            <div className="stat-label">Graph-Verbindungen</div>
          </div>
          <div className="stat-tile">
            <div className="stat-value">{placeholders.length}</div>
            <div className="stat-label">Unterkunft/Event-Slots</div>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
          Der Graph enthält die 7 Start-Hubs (Freiburg Hbf, Offenburg, Titisee, Lörrach, Müllheim,
          Breisach, Colmar), Naturziele sowie vorbereitete Knoten-Typen für Unterkünfte und zeitliche
          Events inklusive <code>accessibility_notes</code>, <code>bike_transfer_rating</code> und
          Fahrradmitnahme-Regeln.
        </p>

        <pre className="code-preview">{JSON.stringify(sampleSchema, null, 2)}</pre>

        <div className="action-row">
          <button type="button" className="btn" onClick={onClose}>
            Zurück zur Karte
          </button>
          <button type="button" className="btn btn--primary" onClick={handleDownloadJson}>
            <Download size={15} /> Komplette JSON-Datei laden
          </button>
        </div>
      </div>
    </div>
  );
}
