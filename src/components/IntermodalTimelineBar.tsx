import { Bus, ChevronRight, Footprints, Bike, TrainFront } from 'lucide-react';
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
  return compact.length > 9 ? `${compact.slice(0, 8)}…` : compact;
}

function renderLegIcon(mode: RouteLeg['mode'], size: number) {
  if (mode === 'bike') return <Bike size={size} aria-hidden="true" />;
  if (mode === 'walk') return <Footprints size={size} aria-hidden="true" />;
  if (mode === 'bus') return <Bus size={size} aria-hidden="true" />;
  return <TrainFront size={size} aria-hidden="true" />;
}

/**
 * Calm, proportional horizontal bar showing each leg's mode, duration,
 * and transfer buffers (inspired by the MODUM brand sheet).
 */
export default function IntermodalTimelineBar({
  route,
  compact = false,
}: IntermodalTimelineBarProps) {
  if (!route.legs.length) return null;

  return (
    <div className={`intermodal-card${compact ? ' intermodal-card--compact' : ''}`}>
      {!compact && (
        <div className="intermodal-card-head">
          <strong>Nahtlos intermodal</strong>
          <span>Klare Zeiten · Akku-schonend</span>
        </div>
      )}

      <div className="intermodal-timeline" role="list" aria-label="Reisekette">
        {route.legs.map((leg, idx) => {
          const flexGrow = Math.max(1, Math.min(leg.durationMin, 180));
          const modeClass =
            leg.mode === 'bike'
              ? 'bike'
              : leg.mode === 'walk'
                ? 'walk'
                : leg.mode === 'bus'
                  ? 'bus'
                  : 'rail';
          const buffer = idx > 0 ? leg.transferBefore?.bufferMin : undefined;

          return (
            <div
              key={`${leg.edgeId}-${idx}`}
              className="im-seg-wrap"
              style={{ flexGrow }}
              role="listitem"
            >
              {idx > 0 && (
                <div className="im-transfer" title={buffer ? `Umstiegspuffer ca. ${buffer} Min.` : 'Umstieg'}>
                  <ChevronRight size={11} aria-hidden="true" />
                  {buffer ? <span className="im-transfer-min">{buffer}&prime;</span> : null}
                </div>
              )}

              <div className="im-seg">
                <div className={`im-seg-label im-seg-label--${modeClass}`}>
                  {renderLegIcon(leg.mode, compact ? 11 : 12)}
                  <span>{getLegShortLabel(leg)}</span>
                </div>
                <div className={`im-bar im-bar--${modeClass}`} />
                <div className="im-seg-dur">{leg.durationMin} Min.</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
