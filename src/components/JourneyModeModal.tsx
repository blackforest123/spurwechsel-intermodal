import { useState } from 'react';
import {
  Accessibility,
  BellOff,
  Bike,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  TrainFront,
  X,
} from 'lucide-react';
import type { ComputedRoute, KnowledgeNode } from '../types/graph';

interface JourneyModeModalProps {
  route: ComputedRoute;
  nodeMap: Map<string, KnowledgeNode>;
  onClose: () => void;
}

interface JourneyStep {
  kind: 'leg' | 'transfer' | 'post_transfer_preview';
  title: string;
  timeWindow: string;
  headline: string;
  detail: string;
  extra?: string;
}

export default function JourneyModeModal({
  route,
  nodeMap,
  onClose,
}: JourneyModeModalProps) {
  const steps: JourneyStep[] = [];

  route.legs.forEach((leg, index) => {
    const fromName = nodeMap.get(leg.fromNodeId)?.short_name || leg.fromNodeId;
    const toName = nodeMap.get(leg.toNodeId)?.short_name || leg.toNodeId;

    if (leg.transferBefore) {
      steps.push({
        kind: 'transfer',
        title: `Umstieg · ${leg.transferBefore.hubName}`,
        timeWindow: `${leg.transferBefore.bufferMin} Min. Umstiegspuffer`,
        headline: 'Ruhiger Umstiegs-Modus aktiv (keine Rückfragen)',
        detail: leg.transferBefore.elevatorNotes,
        extra: `Rad-Umstiegsbewertung: ${leg.transferBefore.bikeRating.toFixed(1)} / 5.0`,
      });
    }

    steps.push({
      kind: 'leg',
      title: `Etappe ${index + 1} · ${fromName} → ${toName}`,
      timeWindow: `${leg.departTime} – ${leg.arriveTime} (${leg.durationMin} Min.)`,
      headline: leg.lineName,
      detail: `${leg.bikeCarriage.cost} · ${leg.bikeCarriage.notes}`,
      extra: leg.accessibility,
    });

    if (leg.transferBefore && (leg.mode === 'rail' || leg.mode === 'sbahn')) {
      steps.push({
        kind: 'post_transfer_preview',
        title: `Entspannt im Zug · +8 Min. nach ${leg.transferBefore.hubName}`,
        timeWindow: 'Kontextsensitiver Moment (Vorschau Sprint 2)',
        headline: `„Wie lief der Umstieg mit Rad in ${leg.transferBefore.hubName}?“`,
        detail:
          'Erst wenn du laut Fahrplan ruhig im Anschlusszug sitzt, fragt die App per 1-Tap nach Aufzug, Rampe oder Platz im Radabteil – nie während des Umstiegs.',
        extra:
          'In Sprint 2 werden diese anonymisierten 1-Tap-Meldungen direkt im Wissensgraphen gespeichert.',
      });
    }
  });

  if (!steps.some((s) => s.kind === 'post_transfer_preview')) {
    steps.push({
      kind: 'post_transfer_preview',
      title: 'Nach Ankunft · Wissensgraph-Moment',
      timeWindow: 'Kontextsensitiver Moment (Vorschau Sprint 2)',
      headline: '„Wie war die Fahrradmitnahme auf dieser Strecke?“',
      detail:
        'Nach Abschluss der Fahrt schlägt die App eine kurze, optionale Rückmeldung ohne GPS-Tracking vor, damit der Wissensgraph für alle besser wird.',
      extra: 'Persistente Speicherung folgt im nächsten Ausbauschritt (Sprint 2).',
    });
  }

  const [stepIdx, setStepIdx] = useState(0);
  const current = steps[stepIdx];

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Umstiegs-Modus">
      <div className="modal-card">
        <div className="inspector-header">
          <div>
            <span className="badge badge--walk">Reise- &amp; Umstiegs-Modus</span>
            <h2>
              {nodeMap.get(route.legs[0].fromNodeId)?.short_name} →{' '}
              {nodeMap.get(route.legs[route.legs.length - 1].toNodeId)?.short_name}
            </h2>
          </div>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Schließen">
            <X size={16} />
          </button>
        </div>

        <div className="journey-step-pills">
          {steps.map((step, i) => (
            <button
              key={`${step.kind}-${i}`}
              type="button"
              className={`preset-chip${i === stepIdx ? ' preset-chip--active' : ''}`}
              onClick={() => setStepIdx(i)}
            >
              {i + 1}. {step.kind === 'transfer' ? 'Umstieg' : step.kind === 'leg' ? 'Etappe' : 'Im Zug'}
            </button>
          ))}
        </div>

        <div
          className={`journey-focus-box${
            current.kind === 'post_transfer_preview' ? ' journey-focus-box--quiet' : ''
          }`}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, opacity: 0.9 }}>
              {current.title}
            </span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', opacity: 0.9 }}>
              {current.timeWindow}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
            {current.kind === 'transfer' ? (
              <BellOff size={20} />
            ) : current.kind === 'leg' ? (
              <TrainFront size={20} />
            ) : (
              <CheckCircle2 size={20} color="#2d6a4f" />
            )}
            <strong style={{ fontSize: '1.05rem', lineHeight: 1.3 }}>{current.headline}</strong>
          </div>

          <p style={{ margin: '4px 0 0', fontSize: '0.86rem', lineHeight: 1.5, opacity: 0.95 }}>
            {current.detail}
          </p>

          {current.extra && (
            <div
              style={{
                marginTop: 6,
                paddingTop: 8,
                borderTop:
                  current.kind === 'post_transfer_preview'
                    ? '1px solid var(--border-subtle)'
                    : '1px solid rgba(255,255,255,0.2)',
                fontSize: '0.78rem',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {current.kind === 'transfer' ? (
                <Accessibility size={14} />
              ) : current.kind === 'leg' ? (
                <Bike size={14} />
              ) : (
                <Clock size={14} />
              )}
              <span>{current.extra}</span>
            </div>
          )}
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
          >
            <ChevronLeft size={16} /> Vorheriger Schritt
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={stepIdx === steps.length - 1}
            onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
          >
            Nächster Schritt <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
