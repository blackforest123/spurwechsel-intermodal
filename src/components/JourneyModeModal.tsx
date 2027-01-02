import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  AlertTriangle,
  ArrowRight,
  BellOff,
  Bike,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  LocateFixed,
  RefreshCw,
  TrainFront,
  X,
} from 'lucide-react';
import type {
  ComputedRoute,
  KnowledgeNode,
  PersonalProfile,
  RouteLeg,
  TravelProfile,
} from '../types/graph';
import type { NewCommentInput } from '../lib/commentStore';
import { getDefaultPersonalProfile } from '../lib/personalProfile';
import type { ContextFeedbackPrompt } from '../lib/transferContext';
import {
  buildTransferAccessChips,
  evaluateHubProximity,
  evaluateLocalTravelPace,
  evaluateTransferBuffer,
  selectTransferPlanB,
  type HubProximityResult,
  type TransferAccessChip,
  type TransferBufferAssessment,
  type TransferPlanB,
} from '../lib/journeyMode';
import ContextFeedbackCard from './ContextFeedbackCard';

interface JourneyModeModalProps {
  route: ComputedRoute;
  nodeMap: Map<string, KnowledgeNode>;
  personalProfile?: PersonalProfile;
  travelProfile?: TravelProfile;
  travelDate?: string;
  onClose: () => void;
  onAddComment: (input: NewCommentInput) => void;
  onTriggerPlanBNextConnection?: (nextDepartTime: string, hubName: string) => void;
  onTriggerPlanBEarlierExit?: (hub: {
    hubId: string;
    hubName: string;
    coordinates: [number, number];
  }) => void;
}

interface JourneyStep {
  kind: 'leg' | 'transfer' | 'post_transfer_feedback';
  title: string;
  timeWindow: string;
  headline: string;
  detail: string;
  extra?: string;
  feedbackPrompt?: ContextFeedbackPrompt;
  bufferAssessment?: TransferBufferAssessment;
  accessChips?: [TransferAccessChip, TransferAccessChip, TransferAccessChip];
  planB?: TransferPlanB | null;
  nextLeg?: RouteLeg;
}

function todayIsoFallback(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function legacyCopyText(text: string): boolean {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.top = '0';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

export default function JourneyModeModal({
  route,
  nodeMap,
  personalProfile,
  travelProfile = 'bike',
  travelDate,
  onClose,
  onAddComment,
  onTriggerPlanBNextConnection,
  onTriggerPlanBEarlierExit,
}: JourneyModeModalProps) {
  const effectiveProfile = useMemo(
    () => personalProfile || getDefaultPersonalProfile(),
    [personalProfile]
  );
  const effectiveDate = travelDate || todayIsoFallback();

  // Battery-friendly local clock tick: active only while modal is open & tab is visible
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    let timerId: number | null = null;
    const syncClock = () => {
      if (!document.hidden) setNowMs(Date.now());
    };
    const restart = () => {
      if (timerId !== null) window.clearInterval(timerId);
      if (!document.hidden) {
        timerId = window.setInterval(syncClock, 30_000);
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      } else {
        syncClock();
        restart();
      }
    };
    restart();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timerId !== null) window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const travelPace = useMemo(
    () => evaluateLocalTravelPace(route, effectiveDate, nowMs, effectiveProfile, nodeMap),
    [route, effectiveDate, nowMs, effectiveProfile, nodeMap]
  );

  // Optional, opt-in one-shot location check for next transfer hub (default OFF, no watchPosition)
  const [locationCheckEnabled, setLocationCheckEnabled] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationResult, setLocationResult] = useState<HubProximityResult | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);

  const runLocationCheck = useCallback(() => {
    const target = travelPace.nextTransfer;
    if (!target) {
      setLocationResult(null);
      setLocationError('Kein bevorstehender Umstiegs-Hub in dieser Route.');
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationError('Standort-API auf diesem Gerät nicht verfügbar.');
      return;
    }
    setLocationBusy(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationBusy(false);
        const coords: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        setLocationResult(evaluateHubProximity(coords, target.hubCoords, target.hubName));
      },
      () => {
        setLocationBusy(false);
        setLocationError('Standort nicht freigegeben oder aktuell nicht ermittelbar.');
      },
      {
        enableHighAccuracy: false,
        maximumAge: 60_000,
        timeout: 6000,
      }
    );
  }, [travelPace.nextTransfer]);

  const handleToggleLocationCheck = () => {
    if (locationCheckEnabled) {
      setLocationCheckEnabled(false);
      setLocationResult(null);
      setLocationError(null);
      return;
    }
    setLocationCheckEnabled(true);
    runLocationCheck();
  };

  // Accessible copy feedback for 1-tap hub chips (modern-web-guidance: live region + VoiceOver dedup)
  const [copiedChipId, setCopiedChipId] = useState<string | null>(null);
  const [copyStatusText, setCopyStatusText] = useState('');
  const lastAnnouncementRef = useRef('');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyChip = async (chipKey: string, text: string, label: string) => {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        ok = legacyCopyText(text);
      }
    } catch {
      ok = legacyCopyText(text);
    }

    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    setCopiedChipId(ok ? chipKey : null);
    let message = ok ? `${label} kopiert` : `Kopieren fehlgeschlagen`;
    if (message === lastAnnouncementRef.current) message += '\u00A0';
    lastAnnouncementRef.current = message;
    setCopyStatusText(message);

    copyTimerRef.current = window.setTimeout(() => {
      setCopiedChipId(null);
      setCopyStatusText('');
    }, 2200);
  };

  const steps: JourneyStep[] = useMemo(() => {
    const built: JourneyStep[] = [];
    const fallbackCountry = route.countries[route.countries.length - 1] || 'DE';

    route.legs.forEach((leg, index) => {
      const fromName = leg.fromLabelOverride || nodeMap.get(leg.fromNodeId)?.short_name || leg.fromNodeId;
      const toName = leg.toLabelOverride || nodeMap.get(leg.toNodeId)?.short_name || leg.toNodeId;

      if (leg.transferBefore) {
        const hubNode = nodeMap.get(leg.transferBefore.hubId);
        const bufferAssessment = evaluateTransferBuffer(
          leg.transferBefore.bufferMin,
          effectiveProfile,
          leg.transferBefore.elevatorStatus
        );
        const accessChips = buildTransferAccessChips(
          leg.transferBefore,
          leg,
          hubNode,
          effectiveProfile
        );
        const planB = selectTransferPlanB({
          route,
          legIndex: index,
          nodeMap,
          personalProfile: effectiveProfile,
          travelProfile,
          travelDate: effectiveDate,
          includeBike: travelProfile === 'bike',
        });

        built.push({
          kind: 'transfer',
          title: `Umstieg · ${leg.transferBefore.hubName}`,
          timeWindow: `${leg.transferBefore.bufferMin} Min. Puffer`,
          headline: 'Ruhiger Umstiegs-Modus aktiv (kein Feedback während Umstieg)',
          detail: leg.transferBefore.elevatorNotes,
          extra: `Rad-Umstiegsbewertung: ${leg.transferBefore.bikeRating.toFixed(1)} / 5.0`,
          bufferAssessment,
          accessChips,
          planB,
          nextLeg: leg,
        });
      }

      built.push({
        kind: 'leg',
        title: `Etappe ${index + 1} · ${fromName} → ${toName}`,
        timeWindow: `${leg.departTime} – ${leg.arriveTime} (${leg.durationMin} Min.)`,
        headline: leg.lineName,
        detail: `${leg.bikeCarriage.cost} · ${leg.bikeCarriage.notes}`,
        extra: leg.accessibility,
      });

      if (leg.transferBefore) {
        const hubNode = nodeMap.get(leg.transferBefore.hubId);
        const isLastTransferLeg = index === route.legs.length - 1;
        built.push({
          kind: 'post_transfer_feedback',
          title: isLastTransferLeg
            ? `Nach Abschluss · ${leg.transferBefore.hubName}`
            : `Entspannt im Zug · nach ${leg.transferBefore.hubName}`,
          timeWindow: 'Kontext-Feedback (optional)',
          headline: `Wie lief der Umstieg in ${leg.transferBefore.hubName}?`,
          detail:
            'Erst entspannt im Zug oder nach Abschluss blendet MODUM diese optionale 1-Klick-Karte ein.',
          feedbackPrompt: {
            silent: false,
            phase: isLastTransferLeg ? 'post_trip' : 'in_transit',
            hubId: leg.transferBefore.hubId,
            hubName: leg.transferBefore.hubName,
            hubNode,
            coordinates: hubNode?.coordinates || leg.geometry[0] || [7.8414, 47.9977],
            country: hubNode?.country || fallbackCountry,
            kicker: isLastTransferLeg
              ? 'Nach Abschluss · 1-Klick-Feedback'
              : 'Im Zug · 1-Klick-Feedback',
            question: `Wie lief der Umstieg in ${leg.transferBefore.hubName}?`,
          },
        });
      }
    });

    if (!built.some((s) => s.kind === 'post_transfer_feedback')) {
      const lastLeg = route.legs[route.legs.length - 1];
      const destNode = nodeMap.get(lastLeg?.toNodeId || '');
      const destName = lastLeg?.toLabelOverride || destNode?.short_name || 'Ziel';
      built.push({
        kind: 'post_transfer_feedback',
        title: 'Nach Abschluss · Wissensgraph-Moment',
        timeWindow: 'Kontext-Feedback (optional)',
        headline: `Wie war die Strecke nach ${destName}?`,
        detail:
          'Tippe erst nach Ankunft optional einen kurzen Hinweis an, um deinen lokalen Wissensgraphen zu ergänzen.',
        feedbackPrompt: {
          silent: false,
          phase: 'post_trip',
          hubId: destNode?.id || lastLeg?.toNodeId || 'destination',
          hubName: destName,
          hubNode: destNode,
          coordinates:
            destNode?.coordinates ||
            lastLeg?.geometry[lastLeg.geometry.length - 1] ||
            [7.8414, 47.9977],
          country: destNode?.country || fallbackCountry,
          kicker: 'Nach Abschluss · 1-Klick-Feedback',
          question: `Wie war die Rad- & Bahnanbindung in ${destName}?`,
        },
      });
    }

    return built;
  }, [route, nodeMap, effectiveProfile, travelProfile, effectiveDate]);

  const [stepIdx, setStepIdx] = useState(0);
  const safeStepIdx = Math.min(stepIdx, Math.max(0, steps.length - 1));
  const current = steps[safeStepIdx];

  const handlePlanBAction = (planB: TransferPlanB) => {
    if (planB.kind === 'earlier_exit') {
      if (onTriggerPlanBEarlierExit) {
        onTriggerPlanBEarlierExit({
          hubId: planB.hubId,
          hubName: planB.hubName,
          coordinates: planB.hubCoordinates,
        });
        onClose();
      }
      return;
    }

    if (planB.suggestedDepartureTime && onTriggerPlanBNextConnection) {
      onTriggerPlanBNextConnection(planB.suggestedDepartureTime, planB.hubName);
      onClose();
      return;
    }
    if (planB.bookingUrl) {
      window.open(planB.bookingUrl, '_blank', 'noopener,noreferrer');
    }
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

        {/* Local, push-free travel pace & optional opt-in location check */}
        <section className={`journey-pace-bar journey-pace-bar--${travelPace.status}`} aria-label="Lokaler Reise-Takt">
          <div className="journey-pace-top">
            <div className="journey-pace-copy">
              <strong className="journey-pace-headline">
                <Clock size={14} aria-hidden="true" />
                <span>{travelPace.headline}</span>
              </strong>
              <span className="journey-pace-subline">{travelPace.subline}</span>
            </div>

            {travelPace.nextTransfer && (
              <div className="journey-location-controls">
                <button
                  type="button"
                  role="switch"
                  aria-checked={locationCheckEnabled}
                  className={`journey-location-toggle${locationCheckEnabled ? ' journey-location-toggle--on' : ''}`}
                  onClick={handleToggleLocationCheck}
                >
                  <LocateFixed size={13} aria-hidden="true" />
                  <span>{locationCheckEnabled ? 'Standort an' : 'Standort-Check'}</span>
                </button>
                {locationCheckEnabled && (
                  <button
                    type="button"
                    className="journey-location-refresh"
                    onClick={runLocationCheck}
                    disabled={locationBusy}
                    aria-label="Standort für nächsten Umstieg aktualisieren"
                  >
                    <RefreshCw size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>

          {locationCheckEnabled && (
            <div className="journey-location-status" role="status">
              {locationBusy
                ? 'Prüfe Distanz zum nächsten Umstieg …'
                : locationError
                  ? locationError
                  : locationResult
                    ? locationResult.label
                    : 'Standort-Check ist bereit (kein Hintergrund-Tracking).'}
            </div>
          )}
        </section>

        <div className="journey-step-pills" role="tablist" aria-label="Reiseschritte">
          {steps.map((step, i) => (
            <button
              key={`${step.kind}-${i}`}
              type="button"
              role="tab"
              aria-selected={i === safeStepIdx}
              className={`preset-chip${i === safeStepIdx ? ' preset-chip--active' : ''}`}
              onClick={() => setStepIdx(i)}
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
          <div className="journey-focus-head">
            <span className="journey-focus-title">{current.title}</span>
            <span className="journey-focus-time">{current.timeWindow}</span>
          </div>

          <div className="journey-focus-headline-row">
            {current.kind === 'transfer' ? (
              <BellOff size={20} aria-hidden="true" />
            ) : current.kind === 'leg' ? (
              <TrainFront size={20} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={20} color="var(--color-eco-emerald)" aria-hidden="true" />
            )}
            <strong className="journey-focus-headline">{current.headline}</strong>
          </div>

          {/* Transfer Step: Buffer Traffic Light + 3 Copyable Access Chips + EXACTLY ONE Plan B */}
          {current.kind === 'transfer' && current.bufferAssessment && (
            <div className="journey-transfer-stack">
              <div
                className={`journey-buffer-pill journey-buffer-pill--${current.bufferAssessment.level}`}
                role="status"
              >
                <span className="journey-buffer-badge">
                  {current.bufferAssessment.level === 'tight' ? (
                    <AlertTriangle size={14} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={14} aria-hidden="true" />
                  )}
                  Puffer: {current.bufferAssessment.label} ({current.bufferAssessment.bufferMin} Min.)
                </span>
                <span className="journey-buffer-reason">{current.bufferAssessment.reason}</span>
              </div>

              {current.accessChips && (
                <div className="journey-access-wrap">
                  <div className="journey-access-chips" aria-label="Hub- und Zugangshinweise">
                    {current.accessChips.map((chip) => {
                      const chipKey = `${safeStepIdx}:${chip.id}`;
                      const isCopied = copiedChipId === chipKey;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          className={`journey-access-chip journey-access-chip--${chip.tone}`}
                          data-copied={isCopied ? '' : undefined}
                          aria-label={`${chip.categoryLabel}: ${chip.shortValue}. Hinweis kopieren`}
                          onClick={() =>
                            handleCopyChip(chipKey, chip.copyText, chip.categoryLabel)
                          }
                        >
                          <span className="journey-access-chip-cat">{chip.categoryLabel}</span>
                          <strong className="journey-access-chip-val">
                            <span>{chip.shortValue}</span>
                            {isCopied ? (
                              <Check size={13} aria-hidden="true" />
                            ) : (
                              <Copy size={12} aria-hidden="true" />
                            )}
                          </strong>
                        </button>
                      );
                    })}
                  </div>
                  <span className="journey-copy-status" role="status">
                    {copyStatusText}
                  </span>
                </div>
              )}

              {current.planB && (
                <div className="journey-plan-b-card">
                  <div className="journey-plan-b-copy">
                    <span className="journey-plan-b-kicker">Einziger Plan B</span>
                    <p>{current.planB.description}</p>
                  </div>
                  <button
                    type="button"
                    className="btn journey-plan-b-btn"
                    onClick={() => handlePlanBAction(current.planB!)}
                  >
                    <span>{current.planB.label}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}

          {current.kind !== 'transfer' && (
            <p className="journey-focus-detail">{current.detail}</p>
          )}

          {/* Strictly ONLY on relaxed in_transit / post_trip steps — never on transfer or active leg */}
          {current.kind === 'post_transfer_feedback' && current.feedbackPrompt && (
            <div className="journey-feedback-embed">
              <ContextFeedbackCard
                prompt={current.feedbackPrompt}
                onSubmitFeedback={onAddComment}
              />
            </div>
          )}

          {current.extra && (
            <div className="journey-focus-extra">
              {current.kind === 'transfer' ? (
                <Accessibility size={14} aria-hidden="true" />
              ) : current.kind === 'leg' ? (
                <Bike size={14} aria-hidden="true" />
              ) : (
                <Clock size={14} aria-hidden="true" />
              )}
              <span>{current.extra}</span>
            </div>
          )}
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn"
            disabled={safeStepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
          >
            <ChevronLeft size={16} aria-hidden="true" /> Vorheriger Schritt
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={safeStepIdx === steps.length - 1}
            onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
          >
            Nächster Schritt <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
