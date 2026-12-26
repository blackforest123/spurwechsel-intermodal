import { useState } from 'react';
import {
  Accessibility,
  BellOff,
  Bike,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  TrainFront,
  X,
} from 'lucide-react';
import type { ComputedRoute, KnowledgeNode } from '../types/graph';
import type { NewCommentInput } from '../lib/commentStore';

interface JourneyModeModalProps {
  route: ComputedRoute;
  nodeMap: Map<string, KnowledgeNode>;
  onClose: () => void;
  onAddComment: (input: NewCommentInput) => void;
}

interface JourneyStep {
  kind: 'leg' | 'transfer' | 'post_transfer_feedback';
  title: string;
  timeWindow: string;
  headline: string;
  detail: string;
  extra?: string;
  feedbackHub?: KnowledgeNode;
}

const QUICK_TRANSFER_CHIPS = [
  'Aufzug frei',
  'Viel Platz im Radabteil',
  'Eng / Treppe nötig',
  'Entspannter Umstieg',
];

export default function JourneyModeModal({
  route,
  nodeMap,
  onClose,
  onAddComment,
}: JourneyModeModalProps) {
  const steps: JourneyStep[] = [];

  route.legs.forEach((leg, index) => {
    const fromName = leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.short_name || leg.fromNodeId;
    const toName = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.short_name || leg.toNodeId;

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

    if (leg.transferBefore) {
      const hubNode = nodeMap.get(leg.transferBefore.hubId);
      steps.push({
        kind: 'post_transfer_feedback',
        title: `Entspannt im Zug · +8 Min. nach ${leg.transferBefore.hubName}`,
        timeWindow: 'Kontextsensitive 1-Tap-Rückfrage',
        headline: `„Wie lief der Umstieg in ${leg.transferBefore.hubName}?“`,
        detail:
          'Erst wenn du ruhig unterwegs bist, fragt die App kurz nach – deine Rückmeldung wird direkt als Kommentar am Hub gespeichert.',
        feedbackHub: hubNode,
      });
    }
  });

  if (!steps.some((s) => s.kind === 'post_transfer_feedback')) {
    const destNode = nodeMap.get(route.legs[route.legs.length - 1]?.toNodeId || '');
    steps.push({
      kind: 'post_transfer_feedback',
      title: 'Nach Ankunft · Wissensgraph-Moment',
      timeWindow: 'Kontextsensitive 1-Tap-Rückfrage',
      headline: `„Wie war die Strecke / das Ziel ${
        route.legs[route.legs.length - 1]?.toLabelOverride || destNode?.short_name || ''
      }?“`,
      detail:
        'Tippe einen kurzen Hinweis an, um deinen persönlichen Wissensgraphen zu ergänzen.',
      feedbackHub: destNode,
    });
  }

  const [stepIdx, setStepIdx] = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const current = steps[stepIdx];

  const handleSaveFeedback = () => {
    if (selectedTags.length === 0 && !note.trim()) return;
    const lastLeg = route.legs[route.legs.length - 1];
    const hub = current.feedbackHub;
    const fallbackCoord = lastLeg.geometry[lastLeg.geometry.length - 1] || [7.8414, 47.9977];

    onAddComment({
      targetId: hub ? hub.id : lastLeg.toNodeId,
      targetType: hub
        ? hub.type === 'hub'
          ? 'hub'
          : hub.type === 'region'
            ? 'region'
            : 'poi'
        : 'custom_destination',
      targetName: hub ? hub.name : lastLeg.toLabelOverride || 'Zielpunkt',
      targetCoordinates: hub ? hub.coordinates : fallbackCoord,
      targetCountry: hub ? hub.country : route.countries[route.countries.length - 1] || 'DE',
      category: hub?.type === 'hub' ? 'transfer' : 'tip',
      tags: selectedTags,
      text: note.trim() || selectedTags.join(' · '),
      authorLabel: 'Reise-Feedback',
    });

    setSelectedTags([]);
    setNote('');
    setSavedNotice(true);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Umstiegs-Modus"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="inspector-header">
          <div>
            <span className="badge badge--walk">Reise- &amp; Umstiegs-Modus</span>
            <h2>
              {route.legs[0]?.fromLabelOverride || nodeMap.get(route.legs[0].fromNodeId)?.short_name}{' '}
              →{' '}
              {route.legs[route.legs.length - 1]?.toLabelOverride ||
                nodeMap.get(route.legs[route.legs.length - 1].toNodeId)?.short_name}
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
              onClick={() => {
                setStepIdx(i);
                setSavedNotice(false);
              }}
            >
              {i + 1}.{' '}
              {step.kind === 'transfer' ? 'Umstieg' : step.kind === 'leg' ? 'Etappe' : 'Im Zug'}
            </button>
          ))}
        </div>

        <div
          className={`journey-focus-box${
            current.kind === 'post_transfer_feedback' ? ' journey-focus-box--quiet' : ''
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
              <CheckCircle2 size={20} color="var(--color-eco-emerald)" />
            )}
            <strong style={{ fontSize: '1.04rem', lineHeight: 1.3 }}>{current.headline}</strong>
          </div>

          <p style={{ margin: '4px 0 0', fontSize: '0.85rem', lineHeight: 1.5, opacity: 0.95 }}>
            {current.detail}
          </p>

          {current.kind === 'post_transfer_feedback' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
              <div className="context-feedback-actions">
                <button
                  type="button"
                  className={`btn context-feedback-thumb${selectedTags.includes('Entspannter Umstieg') ? ' btn--primary' : ''}`}
                  onClick={() => {
                    setSavedNotice(false);
                    setSelectedTags(['Entspannter Umstieg']);
                  }}
                >
                  👍 Entspannt
                </button>
                <button
                  type="button"
                  className={`btn context-feedback-thumb${selectedTags.includes('Eng / Treppe nötig') ? ' btn--primary' : ''}`}
                  onClick={() => {
                    setSavedNotice(false);
                    setSelectedTags(['Eng / Treppe nötig']);
                  }}
                >
                  👎 Eng / Problem
                </button>
              </div>

              <div className="presets-bar">
                {QUICK_TRANSFER_CHIPS.map((chip) => {
                  const active = selectedTags.includes(chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      className={`preset-chip${active ? ' preset-chip--active' : ''}`}
                      onClick={() => {
                        setSavedNotice(false);
                        setSelectedTags((prev) =>
                          prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip]
                        );
                      }}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                className="comment-author-input"
                placeholder="Optionaler Kurzkommentar …"
                value={note}
                onChange={(e) => {
                  setSavedNotice(false);
                  setNote(e.target.value);
                }}
              />

              <button
                type="button"
                className="btn btn--primary"
                disabled={selectedTags.length === 0 && !note.trim()}
                onClick={handleSaveFeedback}
              >
                {savedNotice ? (
                  <>
                    <Check size={15} /> Im Wissensgraphen gespeichert!
                  </>
                ) : (
                  '1-Klick-Feedback speichern'
                )}
              </button>
            </div>
          )}

          {current.extra && (
            <div
              style={{
                marginTop: 6,
                paddingTop: 8,
                borderTop: '1px solid color-mix(in srgb, var(--color-surface-white) 24%, transparent)',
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
            onClick={() => {
              setStepIdx((i) => Math.max(0, i - 1));
              setSavedNotice(false);
            }}
          >
            <ChevronLeft size={16} /> Vorheriger Schritt
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={stepIdx === steps.length - 1}
            onClick={() => {
              setStepIdx((i) => Math.min(steps.length - 1, i + 1));
              setSavedNotice(false);
            }}
          >
            Nächster Schritt <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
