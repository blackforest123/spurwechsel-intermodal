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
  Download,
  ExternalLink,
  FileJson,
  Link2,
  LocateFixed,
  Map as MapIcon,
  RefreshCw,
  Share2,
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
  buildShareableTripUrl,
  downloadModumTripJson,
  downloadSingleBikeLegGpx,
  exportSingleBikeLegGpx,
  getOsmAndLegDirectUrl,
  getPerLegBookingHandoffs,
} from '../lib/exporters';
import { formatSnapshotTimestampDe } from '../lib/lastTourCache';
import type { ResolvedRouteBookingStations } from '../lib/stationIdLookup';
import {
  buildTransferAccessChips,
  evaluateHubProximity,
  evaluateLocalTravelPace,
  evaluateTransferBuffer,
  getLiveStepPhaseMeta,
  selectTransferPlanB,
  type HubProximityResult,
  type LiveStepPhase,
  type TransferAccessChip,
  type TransferBufferAssessment,
  type TransferPlanB,
} from '../lib/journeyMode';
import ContextFeedbackCard from './ContextFeedbackCard';

export interface LiveMapFocusTarget {
  coordinates?: [number, number];
  bounds?: [number, number][];
}

interface JourneyModeModalProps {
  route: ComputedRoute;
  nodeMap: Map<string, KnowledgeNode>;
  personalProfile?: PersonalProfile;
  travelProfile?: TravelProfile;
  travelDate?: string;
  resolvedStations?: ResolvedRouteBookingStations | null;
  snapshotSavedAt?: number | null;
  onClose: () => void;
  onAddComment: (input: NewCommentInput) => void;
  onFocusMapTarget?: (target: LiveMapFocusTarget) => void;
  onTriggerPlanBNextConnection?: (nextDepartTime: string, hubName: string) => void;
  onTriggerPlanBEarlierExit?: (hub: {
    hubId: string;
    hubName: string;
    coordinates: [number, number];
  }) => void;
}

interface JourneyStep {
  kind: 'leg' | 'transfer' | 'post_transfer_feedback';
  phase: LiveStepPhase;
  phaseLabel: string;
  title: string;
  timeWindow: string;
  headline: string;
  detail: string;
  extra?: string;
  feedbackPrompt?: ContextFeedbackPrompt;
  bufferAssessment?: TransferBufferAssessment;
  accessChips?: [TransferAccessChip, TransferAccessChip, TransferAccessChip];
  planB?: TransferPlanB | null;
  leg?: RouteLeg;
  legIndex?: number;
  followingTransfer?: NonNullable<RouteLeg['transferBefore']>;
  nextLeg?: RouteLeg;
  nextLegIndex?: number;
  mapTarget?: LiveMapFocusTarget;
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
  resolvedStations = null,
  snapshotSavedAt = null,
  onClose,
  onAddComment,
  onFocusMapTarget,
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

  // Per-leg operator deep-links & 1-tap copy texts
  const perLegHandoffByIdx = useMemo(() => {
    const list = getPerLegBookingHandoffs(
      route,
      nodeMap,
      effectiveDate,
      travelProfile === 'bike',
      resolvedStations
    );
    const map = new Map<number, (typeof list)[number]>();
    for (const item of list) map.set(item.legIndex, item);
    return map;
  }, [route, nodeMap, effectiveDate, travelProfile, resolvedStations]);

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

  // Accessible copy feedback for 1-tap chips & share-link (live region + VoiceOver dedup)
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyStatusText, setCopyStatusText] = useState('');
  const lastAnnouncementRef = useRef('');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyText = async (id: string, text: string, label: string) => {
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
    setCopiedId(ok ? id : null);
    let message = ok ? `${label} kopiert` : 'Kopieren fehlgeschlagen';
    if (message === lastAnnouncementRef.current) message += '\u00A0';
    lastAnnouncementRef.current = message;
    setCopyStatusText(message);

    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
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
        const hubCoords: [number, number] =
          hubNode?.coordinates || leg.geometry[0] || [7.8414, 47.9977];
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
        const meta = getLiveStepPhaseMeta('transfer', leg);

        built.push({
          kind: 'transfer',
          phase: meta.phase,
          phaseLabel: meta.label,
          title: `Umstieg · ${leg.transferBefore.hubName}`,
          timeWindow: `${leg.transferBefore.bufferMin} Min. Puffer`,
          headline: 'Ruhiger Live-Umstieg (kein Feedback während Umstieg)',
          detail: leg.transferBefore.elevatorNotes,
          extra: `Rad-Umstiegsbewertung: ${leg.transferBefore.bikeRating.toFixed(1)} / 5.0`,
          bufferAssessment,
          accessChips,
          planB,
          nextLeg: leg,
          nextLegIndex: index,
          mapTarget: { coordinates: hubCoords },
        });
      }

      const legMeta = getLiveStepPhaseMeta('leg', leg);
      const legBounds = leg.geometry.length >= 2 ? leg.geometry : undefined;
      const legCenter = leg.geometry[0] || nodeMap.get(leg.fromNodeId)?.coordinates;

      built.push({
        kind: 'leg',
        phase: legMeta.phase,
        phaseLabel: legMeta.label,
        title: `${legMeta.label} · ${fromName} → ${toName}`,
        timeWindow: `${leg.departTime} – ${leg.arriveTime} (${leg.durationMin} Min.)`,
        headline: leg.lineName,
        detail: `${leg.bikeCarriage.cost} · ${leg.bikeCarriage.notes}`,
        extra: leg.accessibility,
        leg,
        legIndex: index,
        followingTransfer: route.legs[index + 1]?.transferBefore,
        mapTarget: legBounds ? { bounds: legBounds } : legCenter ? { coordinates: legCenter } : undefined,
      });

      if (leg.transferBefore) {
        const hubNode = nodeMap.get(leg.transferBefore.hubId);
        const isLastTransferLeg = index === route.legs.length - 1;
        const fbMeta = getLiveStepPhaseMeta('post_transfer_feedback', leg, isLastTransferLeg);
        const hubCoords: [number, number] =
          hubNode?.coordinates || leg.geometry[0] || [7.8414, 47.9977];
        built.push({
          kind: 'post_transfer_feedback',
          phase: fbMeta.phase,
          phaseLabel: fbMeta.label,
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
            coordinates: hubCoords,
            country: hubNode?.country || fallbackCountry,
            kicker: isLastTransferLeg
              ? 'Nach Abschluss · 1-Klick-Feedback'
              : 'Im Zug · 1-Klick-Feedback',
            question: `Wie lief der Umstieg in ${leg.transferBefore.hubName}?`,
          },
          mapTarget: { coordinates: hubCoords },
        });
      }
    });

    if (!built.some((s) => s.kind === 'post_transfer_feedback')) {
      const lastLeg = route.legs[route.legs.length - 1];
      const destNode = nodeMap.get(lastLeg?.toNodeId || '');
      const destName = lastLeg?.toLabelOverride || destNode?.short_name || 'Ziel';
      const destCoords: [number, number] =
        destNode?.coordinates ||
        lastLeg?.geometry[lastLeg.geometry.length - 1] ||
        [7.8414, 47.9977];
      const fbMeta = getLiveStepPhaseMeta('post_transfer_feedback', lastLeg, true);
      built.push({
        kind: 'post_transfer_feedback',
        phase: fbMeta.phase,
        phaseLabel: fbMeta.label,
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
          coordinates: destCoords,
          country: destNode?.country || fallbackCountry,
          kicker: 'Nach Abschluss · 1-Klick-Feedback',
          question: `Wie war die Rad- & Bahnanbindung in ${destName}?`,
        },
        mapTarget: { coordinates: destCoords },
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

  const renderLegHandoffBar = (leg: RouteLeg, legIndex: number, followingTransfer?: NonNullable<RouteLeg['transferBefore']>) => {
    if (leg.mode === 'bike') {
      const osmUrl = getOsmAndLegDirectUrl(leg, nodeMap, 'end', 'navigate');
      return (
        <div className="live-handoff-bar" aria-label="Übergabe Rad-Etappe">
          <div className="live-handoff-meta">
            Rad-Etappe: <strong>{leg.distanceKm} km</strong>
            {leg.elevationGainM > 0 ? ` · ↗ ${leg.elevationGainM} hm` : ''}
          </div>
          <div className="live-handoff-chips">
            {leg.geometry.length >= 2 && (
              <>
                <button
                  type="button"
                  className="preset-chip preset-chip--active"
                  onClick={() => exportSingleBikeLegGpx(leg, nodeMap, 'share')}
                >
                  <Share2 size={12} aria-hidden="true" /> GPX teilen
                </button>
                <button
                  type="button"
                  className="preset-chip"
                  onClick={() => downloadSingleBikeLegGpx(leg, nodeMap)}
                >
                  <Download size={12} aria-hidden="true" /> In Dateien sichern
                </button>
              </>
            )}
            {osmUrl && (
              <a
                className="preset-chip"
                href={osmUrl}
                title="Öffnet OsmAnd Maps separat direkt am Ziel dieser Rad-Etappe"
              >
                <ExternalLink size={12} aria-hidden="true" /> Ziel in OsmAnd
              </a>
            )}
          </div>
          <p className="gpx-ios-hint">
            Falls OsmAnd nicht im Share-Menü liegt: „In Dateien sichern“ → in OsmAnd öffnen.
          </p>
        </div>
      );
    }

    if (leg.mode === 'walk') {
      return (
        <div className="live-handoff-bar" aria-label="Info Fußweg">
          <div className="live-handoff-meta">
            Fußweg: <strong>{leg.distanceKm} km</strong> · {leg.durationMin} Min.
          </div>
        </div>
      );
    }

    const handoff = perLegHandoffByIdx.get(legIndex);
    const legCopyKey = `leg-copy:${legIndex}`;
    const isCopied = copiedId === legCopyKey;
    return (
      <div className="live-handoff-bar" aria-label="Übergabe Bahn-Etappe">
        <div className="live-handoff-meta">
          Rad: <strong>{leg.bikeCarriage.cost}</strong>
          {followingTransfer && (
            <> · Danach: <strong>{followingTransfer.bufferMin} Min.</strong> in {followingTransfer.hubName}</>
          )}
        </div>
        {handoff && (
          <div className="live-handoff-chips">
            {handoff.links.map((link) => (
              <a
                key={`${legIndex}-${link.label}`}
                className="preset-chip"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                title={link.scope}
              >
                <ExternalLink size={12} aria-hidden="true" /> {link.label}
              </a>
            ))}
            <button
              type="button"
              className={`preset-chip${handoff.preferCopyOverDeepLink ? ' preset-chip--active' : ''}`}
              data-copied={isCopied ? '' : undefined}
              onClick={() => handleCopyText(legCopyKey, handoff.copyText, handoff.copyTargetLabel)}
            >
              {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}{' '}
              {isCopied ? 'Kopiert' : handoff.copyTargetLabel}
            </button>
          </div>
        )}
      </div>
    );
  };

  const handleShareRouteLink = () => {
    const url = buildShareableTripUrl(route, nodeMap, effectiveDate, effectiveProfile);
    handleCopyText('route-share-link', url, 'Share-Link');
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Live-Modus · Unterwegs-Begleiter"
      onClick={onClose}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="inspector-header">
          <div>
            <span className="badge badge--walk">Live · Unterwegs-Begleiter</span>
            <h2>
              {route.legs[0]?.fromLabelOverride || nodeMap.get(route.legs[0].fromNodeId)?.short_name}{' '}
              →{' '}
              {route.legs[route.legs.length - 1]?.toLabelOverride ||
                nodeMap.get(route.legs[route.legs.length - 1].toNodeId)?.short_name}
            </h2>
          </div>
          <div className="live-header-actions">
            {onFocusMapTarget && (
              <button
                type="button"
                className="live-header-map-btn"
                onClick={() => onFocusMapTarget(current.mapTarget || {})}
              >
                <MapIcon size={14} aria-hidden="true" />
                <span>Karte</span>
              </button>
            )}
            <button type="button" className="close-btn" onClick={onClose} aria-label="Schließen">
              <X size={16} />
            </button>
          </div>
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

        <div className="journey-step-pills" role="tablist" aria-label="Live-Phasen">
          {steps.map((step, i) => (
            <button
              key={`${step.kind}-${i}`}
              type="button"
              role="tab"
              aria-selected={i === safeStepIdx}
              className={`preset-chip${i === safeStepIdx ? ' preset-chip--active' : ''}`}
              onClick={() => setStepIdx(i)}
            >
              {i + 1}. {step.phaseLabel}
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
            {current.phase === 'transfer' ? (
              <BellOff size={20} aria-hidden="true" />
            ) : current.phase === 'bike_stage' ? (
              <Bike size={20} aria-hidden="true" />
            ) : current.phase === 'ride' ? (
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
                      const isCopied = copiedId === chipKey;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          className={`journey-access-chip journey-access-chip--${chip.tone}`}
                          data-copied={isCopied ? '' : undefined}
                          aria-label={`${chip.categoryLabel}: ${chip.shortValue}. Hinweis kopieren`}
                          onClick={() =>
                            handleCopyText(chipKey, chip.copyText, chip.categoryLabel)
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

              {current.nextLeg &&
                current.nextLegIndex !== undefined &&
                renderLegHandoffBar(current.nextLeg, current.nextLegIndex)}
            </div>
          )}

          {current.kind !== 'transfer' && (
            <p className="journey-focus-detail">{current.detail}</p>
          )}

          {current.kind === 'leg' &&
            current.leg &&
            current.legIndex !== undefined &&
            renderLegHandoffBar(current.leg, current.legIndex, current.followingTransfer)}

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

          <span className="journey-copy-status" role="status">
            {copyStatusText}
          </span>
        </div>

        {/* Route-wide compact export & offline snapshot bar */}
        <section className="live-route-export-bar" aria-label="Route exportieren und Offline-Stand">
          <div className="live-route-export-head">
            <span className="live-route-export-label">Route gesamt</span>
            <span className="live-snapshot-stamp">
              Offline-Snapshot:{' '}
              {snapshotSavedAt ? formatSnapshotTimestampDe(snapshotSavedAt) : 'Noch kein Snapshot'}
            </span>
          </div>
          <div className="live-handoff-chips">
            <button
              type="button"
              className="preset-chip"
              onClick={() => downloadModumTripJson(route, nodeMap, effectiveDate, effectiveProfile)}
            >
              <FileJson size={12} aria-hidden="true" /> modum-trip.json
            </button>
            <button
              type="button"
              className="preset-chip"
              data-copied={copiedId === 'route-share-link' ? '' : undefined}
              onClick={handleShareRouteLink}
            >
              {copiedId === 'route-share-link' ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Link2 size={12} aria-hidden="true" />
              )}{' '}
              {copiedId === 'route-share-link' ? 'Kopiert' : 'Share-Link'}
            </button>
          </div>
        </section>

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
