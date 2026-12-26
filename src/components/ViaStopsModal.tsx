import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Crosshair,
  MapPin,
  Plus,
  Search,
  Sparkles,
  TrainFront,
  Trash2,
  X,
} from 'lucide-react';
import type { KnowledgeNode, RouteEndpoint, ViaSegmentMode, ViaStop } from '../types/graph';
import { haversineKm, nodeToEndpoint, searchRegionalPlaces } from '../lib/freeRouting';

interface ViaStopsModalProps {
  fromEndpoint: RouteEndpoint;
  toEndpoint: RouteEndpoint;
  viaStops: ViaStop[];
  finalMode: ViaSegmentMode;
  graphNodes: KnowledgeNode[];
  customNodes: KnowledgeNode[];
  onApply: (nextVias: ViaStop[], nextFinalMode: ViaSegmentMode) => void;
  onStartMapPickVia: () => void;
  onClose: () => void;
}

const MODE_OPTIONS: Array<{ value: ViaSegmentMode; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'transit', label: 'Bahn / ÖV' },
  { value: 'bike', label: 'Rad' },
];

function SegmentModeBar({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ViaSegmentMode;
  onChange: (mode: ViaSegmentMode) => void;
}) {
  return (
    <div className="via-segment-bar" role="group" aria-label={label}>
      <span className="via-segment-line" aria-hidden="true" />
      <div className="via-mode-pills">
        {MODE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={`via-mode-pill${value === opt.value ? ' via-mode-pill--active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.value === 'auto' ? (
              <Sparkles size={12} />
            ) : opt.value === 'transit' ? (
              <TrainFront size={12} />
            ) : (
              <Bike size={12} />
            )}
            <span>{opt.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ViaStopsModal({
  fromEndpoint,
  toEndpoint,
  viaStops,
  finalMode,
  graphNodes,
  customNodes,
  onApply,
  onStartMapPickVia,
  onClose,
}: ViaStopsModalProps) {
  const [draftVias, setDraftVias] = useState<ViaStop[]>(viaStops);
  const [draftFinalMode, setDraftFinalMode] = useState<ViaSegmentMode>(finalMode);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<RouteEndpoint[]>([]);

  // Suggest corridor hubs roughly between Start and Ziel when search input is empty
  const corridorSuggestions = useMemo(() => {
    const directKm = Math.max(1, haversineKm(fromEndpoint.coordinates, toEndpoint.coordinates));
    const existingIds = new Set([
      fromEndpoint.id,
      toEndpoint.id,
      ...draftVias.map((v) => v.endpoint.id),
    ]);
    return graphNodes
      .filter((n) => n.is_core_hub && !existingIds.has(n.id))
      .map((node) => {
        const d1 = haversineKm(fromEndpoint.coordinates, node.coordinates);
        const d2 = haversineKm(node.coordinates, toEndpoint.coordinates);
        const detour = d1 + d2 - directKm;
        return { node, detour };
      })
      .filter((item) => item.detour <= Math.max(45, directKm * 0.55))
      .sort((a, b) => a.detour - b.detour)
      .slice(0, 5)
      .map((item) => nodeToEndpoint(item.node));
  }, [graphNodes, fromEndpoint, toEndpoint, draftVias]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const found = await searchRegionalPlaces(trimmed, graphNodes, customNodes);
      if (!cancelled) {
        const usedIds = new Set([
          fromEndpoint.id,
          toEndpoint.id,
          ...draftVias.map((v) => v.endpoint.id),
        ]);
        setResults(found.filter((ep) => !usedIds.has(ep.id)).slice(0, 8));
        setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, graphNodes, customNodes, fromEndpoint.id, toEndpoint.id, draftVias]);

  const handleAddVia = (endpoint: RouteEndpoint) => {
    if (draftVias.some((v) => v.endpoint.id === endpoint.id)) return;
    const next: ViaStop = {
      id: `via-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      endpoint,
      incomingMode: 'auto',
    };
    setDraftVias((prev) => [...prev, next]);
    setQuery('');
    setResults([]);
  };

  const handleRemoveVia = (id: string) => {
    setDraftVias((prev) => prev.filter((v) => v.id !== id));
  };

  const handleMoveVia = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draftVias.length) return;
    setDraftVias((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleSetIncomingMode = (id: string, mode: ViaSegmentMode) => {
    setDraftVias((prev) =>
      prev.map((v) => (v.id === id ? { ...v, incomingMode: mode } : v))
    );
  };

  const handleConfirm = () => {
    onApply(draftVias, draftFinalMode);
    onClose();
  };

  const handleClearAll = () => {
    setDraftVias([]);
    setDraftFinalMode('auto');
    onApply([], 'auto');
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Zwischenstationen (Via) angeben"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        className="modal-sheet via-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <span className="badge badge--rail">Optional · Via-Routing</span>
            <h2 style={{ margin: '4px 0 0', fontSize: '1.05rem', fontWeight: 800 }}>
              Zwischenstationen (Via)
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: '0.77rem', color: 'var(--ink-secondary)' }}>
              Gib optional einen sinnvollen Umstiegsbahnhof oder Zwischenstopp an (z. B. Achern
              per Zug, dann weiter per Rad).
            </p>
          </div>
          <button
            type="button"
            className="close-btn"
            onClick={onClose}
            aria-label="Zwischenstationen schließen"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Visual Route Chain */}
          <div className="via-chain" aria-label="Aktuelle Routenkette">
            <div className="via-endpoint-row">
              <span className="field-dot field-dot--start" />
              <div className="via-endpoint-text">
                <span className="field-label">Start</span>
                <strong>{fromEndpoint.name}</strong>
              </div>
            </div>

            {draftVias.map((via, index) => (
              <div key={via.id} className="via-stop-group">
                <SegmentModeBar
                  label={`Verkehrsmittel bis ${via.endpoint.shortName}`}
                  value={via.incomingMode}
                  onChange={(mode) => handleSetIncomingMode(via.id, mode)}
                />
                <div className="via-stop-card">
                  <div className="via-stop-main">
                    <span className="via-stop-badge">{index + 1}</span>
                    <div className="via-endpoint-text">
                      <span className="field-label">Zwischenstation {index + 1}</span>
                      <strong>{via.endpoint.name}</strong>
                      <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                        {via.endpoint.subtitle}
                      </span>
                    </div>
                  </div>
                  <div className="via-stop-actions">
                    {draftVias.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="icon-btn-sm"
                          disabled={index === 0}
                          onClick={() => handleMoveVia(index, -1)}
                          aria-label="Nach oben verschieben"
                          title="Nach oben"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn-sm"
                          disabled={index === draftVias.length - 1}
                          onClick={() => handleMoveVia(index, 1)}
                          aria-label="Nach unten verschieben"
                          title="Nach unten"
                        >
                          <ArrowDown size={13} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="icon-btn-sm icon-btn-sm--danger"
                      onClick={() => handleRemoveVia(via.id)}
                      aria-label={`${via.endpoint.shortName} entfernen`}
                      title="Entfernen"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {draftVias.length > 0 && (
              <SegmentModeBar
                label={`Verkehrsmittel bis Ziel ${toEndpoint.shortName}`}
                value={draftFinalMode}
                onChange={setDraftFinalMode}
              />
            )}

            <div className="via-endpoint-row">
              <span className="field-dot field-dot--end" />
              <div className="via-endpoint-text">
                <span className="field-label">Ziel</span>
                <strong>{toEndpoint.name}</strong>
              </div>
            </div>
          </div>

          {/* Add New Via Stop Search */}
          <div className="via-add-box">
            <div className="field-label" style={{ marginBottom: 6 }}>
              Zwischenstation hinzufügen (Bahnhof oder Ort)
            </div>
            <div className="discover-search-box">
              <Search size={15} color="var(--ink-muted)" aria-hidden="true" />
              <input
                id="input-via-search"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="z. B. Achern, Offenburg, Freudenstadt, Basel …"
                autoComplete="off"
              />
              {query && (
                <button
                  type="button"
                  className="discover-clear-btn"
                  onClick={() => setQuery('')}
                  aria-label="Suche leeren"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="via-add-tools">
              <button
                id="btn-pick-via-on-map"
                type="button"
                className="btn"
                onClick={() => {
                  onApply(draftVias, draftFinalMode);
                  onClose();
                  onStartMapPickVia();
                }}
              >
                <Crosshair size={14} /> Punkt auf Karte wählen
              </button>
            </div>

            {searching && (
              <div className="place-status">Suche Bahnhöfe &amp; Orte …</div>
            )}

            {!searching && query.trim() && results.length === 0 && (
              <div className="place-status">
                Kein Treffer für „{query.trim()}“ – versuche einen Orts- oder Bahnhofsnamen.
              </div>
            )}

            {!searching && results.length > 0 && (
              <div className="via-suggestions-list" role="listbox" aria-label="Suchergebnisse">
                {results.map((ep) => (
                  <button
                    key={ep.id}
                    type="button"
                    className="via-suggestion-row"
                    onClick={() => handleAddVia(ep)}
                  >
                    <span className="via-suggestion-icon" aria-hidden="true">
                      {ep.kind === 'node' ? (
                        <TrainFront size={14} color="var(--rail-700)" />
                      ) : (
                        <MapPin size={14} color="var(--pine-700)" />
                      )}
                    </span>
                    <span className="via-suggestion-text">
                      <strong>{ep.name}</strong>
                      <small>{ep.subtitle}</small>
                    </span>
                    <span className="via-suggestion-add">
                      <Plus size={14} /> Via
                    </span>
                  </button>
                ))}
              </div>
            )}

            {!query.trim() && corridorSuggestions.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <div className="field-label" style={{ marginBottom: 5 }}>
                  Nahegelegene Bahnhöfe im Korridor
                </div>
                <div className="presets-bar">
                  {corridorSuggestions.map((ep) => (
                    <button
                      key={ep.id}
                      type="button"
                      className="preset-chip"
                      onClick={() => handleAddVia(ep)}
                    >
                      + {ep.shortName}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div
          className="modal-footer"
          style={{
            padding: '12px 18px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            gap: 8,
            justifyContent: 'space-between',
          }}
        >
          {draftVias.length > 0 ? (
            <button type="button" className="btn" onClick={handleClearAll}>
              Alle entfernen
            </button>
          ) : (
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
          )}
          <button
            id="btn-apply-via-stops"
            type="button"
            className="btn btn--primary"
            onClick={handleConfirm}
          >
            {draftVias.length > 0
              ? `Mit ${draftVias.length} Via berechnen`
              : 'Ohne Via fortfahren'}
          </button>
        </div>
      </div>
    </div>
  );
}
