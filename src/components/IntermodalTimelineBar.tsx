import { Bike, Bus, ChevronRight, Footprints, TrainFront } from 'lucide-react';
import type { ComputedRoute, RouteLeg } from '../types/graph';

interface IntermodalTimelineBarProps {
  route: ComputedRoute;
  compact?: boolean;
}

function getLegShortLabel(leg: RouteLeg): string {
  if (leg.mode === 'bike') return 'Rad';
  if (leg.mode === 'walk') return 'Fuß';
  if (leg.mode === 'bus') return 'Bus';
  const raw = leg.lineName.split('(')[0].trim();
  const compact = raw.split('/')[0].trim();
  return compact.length > 10 ? `${compact.slice(0, 9)}…` : compact;
}

function getModeKey(mode: RouteLeg['mode']): 'rail' | 'bike' | 'walk' | 'bus' {
  if (mode === 'bike') return 'bike';
  if (mode === 'walk') return 'walk';
  if (mode === 'bus') return 'bus';
  return 'rail';
}

function renderLegIcon(mode: RouteLeg['mode'], size: number) {
  if (mode === 'bike') return <Bike size={size} aria-hidden="true" />;
  if (mode === 'walk') return <Footprints size={size} aria-hidden="true" />;
  if (mode === 'bus') return <Bus size={size} aria-hidden="true" />;
  return <TrainFront size={size} aria-hidden="true" />;
}

/**
 * Two-row overlap-proof timeline:
 * Row 1: proportional colored bar (never overflows on narrow mobile screens).
 * Row 2: wrapping compact leg chips with duration & transfer indicator.
 */
export default function IntermodalTimelineBar({
  route,
  compact = false,
}: IntermodalTimelineBarProps) {
  if (!route.legs.length) return null;

  // Hide tiny <= 4 min station-access walks when primary transit/bike legs exist
  const hasPrimaryLegs = route.legs.some((l) => l.mode !== 'walk');
  const displayLegs = hasPrimaryLegs
    ? route.legs.filter((l) => !(l.mode === 'walk' && l.durationMin <= 4))
    : route.legs;
  const legs = displayLegs.length > 0 ? displayLegs : route.legs;

  return (
    <div className={`intermodal-card${compact ? ' intermodal-card--compact' : ''}`}>
      {!compact && (
        <div className="intermodal-card-head">
          <strong>Nahtlos intermodal</strong>
          <span>Klare Zeiten · Akku-schonend</span>
        </div>
      )}

      {/* Row 1: Pure proportional color bar (100% width, zero clipping/overlap) */}
      <div className="im-bar-track" aria-hidden="true">
        {legs.map((leg, idx) => {
          const flexGrow = Math.max(4, Math.min(leg.durationMin, 180));
          const modeKey = getModeKey(leg.mode);
          return (
            <div
              key={`${leg.edgeId}-bar-${idx}`}
              className={`im-bar im-bar--${modeKey}`}
              style={{ flexGrow }}
            />
          );
        })}
      </div>

      {/* Row 2: Wrapping mode & duration chain (gracefully wraps on narrow phones) */}
      <div className="im-legs-summary" role="list" aria-label="Reisekette">
        {legs.map((leg, idx) => {
          const modeKey = getModeKey(leg.mode);
          const buffer = idx > 0 ? leg.transferBefore?.bufferMin : undefined;
          return (
            <span key={`${leg.edgeId}-chip-${idx}`} className="im-chip-group" role="listitem">
              {idx > 0 && (
                <span className="im-chip-sep" title={buffer ? `Umstieg ~${buffer} Min.` : 'Umstieg'}>
                  <ChevronRight size={11} aria-hidden="true" />
                  {buffer ? <span className="im-transfer-min">{buffer}&prime;</span> : null}
                </span>
              )}
              <span className={`im-chip im-chip--${modeKey}`}>
                {renderLegIcon(leg.mode, 11)}
                <span>{getLegShortLabel(leg)}</span>
                <span className="im-chip-dur">{leg.durationMin}&prime;</span>
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
