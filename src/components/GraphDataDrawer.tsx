import { Download, MessageSquare, X } from 'lucide-react';
import type { KnowledgeGraph, NodeComment } from '../types/graph';
import { exportCommentsAsJson } from '../lib/commentStore';

interface GraphDataDrawerProps {
  graph: KnowledgeGraph;
  comments: NodeComment[];
  onClose: () => void;
}

export default function GraphDataDrawer({ graph, comments, onClose }: GraphDataDrawerProps) {
  const coreHubs = graph.nodes.filter((n) => n.is_core_hub);
  const regionsAndPois = graph.nodes.filter((n) => n.type === 'region' || n.type === 'poi');

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(graph, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'knowledge-graph-suedbaden-elsass-ch.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const sampleSchema = {
    schema_version: graph.schema_version,
    pilot_region: graph.pilot_region.name,
    sample_hub: coreHubs[0],
    latest_user_comment: comments[0] || '(Noch kein eigener Kommentar angelegt)',
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Wissensgraph Datenstruktur"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-card modal-card--wide" onClick={(e) => e.stopPropagation()}>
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
            <div className="stat-label">Hubs (DE / CH / FR / AT / IT)</div>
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
            <div className="stat-value">{comments.length}</div>
            <div className="stat-label">Eigene Kommentare</div>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: '0.81rem', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
          Alle Knoten tragen offizielle DB-IBNR- &amp; SBB-IDs sowie Umstiegsattribute. Deine
          Kommentare zu Knoten und freien Zielen werden aktuell lokal im Browser gespeichert und
          entsprechen bereits dem Schema für den späteren Google-Cloud-Ausbau (Firestore).
        </p>

        <pre className="code-preview">{JSON.stringify(sampleSchema, null, 2)}</pre>

        <div className="action-row">
          <button
            type="button"
            className="btn"
            disabled={comments.length === 0}
            onClick={() => exportCommentsAsJson(comments)}
          >
            <MessageSquare size={15} /> Kommentare exportieren ({comments.length})
          </button>
          <button type="button" className="btn btn--primary" onClick={handleDownloadJson}>
            <Download size={15} /> Wissensgraph-JSON laden
          </button>
        </div>
      </div>
    </div>
  );
}
