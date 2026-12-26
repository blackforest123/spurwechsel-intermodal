import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Clock, Radio, RefreshCw } from 'lucide-react';
import type { KnowledgeNode, LiveDepartureConnection } from '../types/graph';
import {
  fetchLiveRailDepartures,
  type LiveTransitResult,
  type LiveTransitSource,
} from '../lib/liveTransit';

interface LiveTimetableCardProps {
  fromNode: KnowledgeNode;
  toNode: KnowledgeNode;
  travelDate: string;
  departureTime: string;
  onApplyDepartureTime: (hhmm: string) => void;
}

export default function LiveTimetableCard({
  fromNode,
  toNode,
  travelDate,
  departureTime,
  onApplyDepartureTime,
}: LiveTimetableCardProps) {
  const [source, setSource] = useState<LiveTransitSource>('auto');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LiveTransitResult | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [appliedId, setAppliedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setAppliedId(null);

    fetchLiveRailDepartures(fromNode, toNode, travelDate, departureTime, source).then((res) => {
      if (!cancelled) {
        setResult(res);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [fromNode.id, toNode.id, travelDate, departureTime, source, reloadTick]);

  const handleApply = (conn: LiveDepartureConnection) => {
    if (conn.departTime && conn.departTime !== '--:--') {
      setAppliedId(conn.id);
      onApplyDepartureTime(conn.departTime);
    }
  };

  return (
    <div className="live-panel" aria-label="Live-Fahrplan Europa und SBB">
      <div className="live-panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Radio size={14} color="var(--pine-600)" />
          <strong style={{ fontSize: '0.82rem' }}>Live-Fahrplan (Europa &amp; SBB)</strong>
        </div>
        <button
          type="button"
          className="icon-btn"
          style={{ padding: '4px 8px', fontSize: '0.72rem' }}
          disabled={loading}
          onClick={() => setReloadTick((t) => t + 1)}
          title="Live-Abfahrten aktualisieren"
        >
          <RefreshCw size={12} />
          <span>{loading ? 'Lädt …' : 'Aktualisieren'}</span>
        </button>
      </div>

      <div className="live-source-row">
        <span style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
          {fromNode.short_name} → {toNode.short_name}
        </span>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'sbb-opendata', label: 'SBB (CH)' },
              { id: 'db-transitous', label: 'Europa-ÖV (Transitous)' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`preset-chip${source === opt.id ? ' preset-chip--active' : ''}`}
              style={{ padding: '2px 8px', fontSize: '0.69rem' }}
              onClick={() => setSource(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {result?.error && (
        <div role="alert" className="alert-banner alert-banner--warning">
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{result.error}</span>
        </div>
      )}

      {!loading && result && !result.error && result.connections.length === 0 && (
        <div className="leg-note">
          Keine Live-Zugabfahrten für diese Quelle gefunden – wechsle oben auf „SBB (CH)“ oder
          „Europa-ÖV (Transitous)“.
        </div>
      )}

      {result && result.connections.length > 0 && (
        <div className="live-dep-list">
          {result.connections.map((conn) => {
            const isApplied = appliedId === conn.id;
            return (
              <div key={conn.id} className="live-dep-row">
                <div className="live-dep-main">
                  <div className="live-dep-top">
                    <span className="live-dep-time">
                      {conn.departTime} → {conn.arriveTime}
                    </span>
                    <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                      {conn.durationMin} Min.
                      {conn.transfers > 0 ? ` · ${conn.transfers}× Umstieg` : ' · Direkt'}
                    </span>
                  </div>

                  <div className="live-dep-badges">
                    {conn.products.slice(0, 3).map((prod, idx) => (
                      <span key={`${prod}-${idx}`} className="badge badge--rail">
                        {prod}
                      </span>
                    ))}
                    {conn.platform && (
                      <span className="badge badge--neutral">Gleis {conn.platform}</span>
                    )}
                    {typeof conn.delayMin === 'number' && (
                      <span
                        className={`badge ${
                          conn.delayMin > 0 ? 'badge--bus' : 'badge--walk'
                        }`}
                      >
                        <Clock size={10} />
                        {conn.delayMin > 0 ? `+${conn.delayMin} Min.` : 'Pünktlich'}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className="icon-btn"
                  style={{ padding: '5px 8px', fontSize: '0.71rem', flexShrink: 0 }}
                  onClick={() => handleApply(conn)}
                  title="Abfahrtszeit in intermodale Route übernehmen"
                >
                  {isApplied ? (
                    <>
                      <Check size={12} /> Aktiv
                    </>
                  ) : (
                    'Übernehmen'
                  )}
                </button>
              </div>
            );
          })}
          <div style={{ fontSize: '0.68rem', color: 'var(--ink-muted)' }}>
            Quelle: {result.sourceLabel}
          </div>
        </div>
      )}
    </div>
  );
}
