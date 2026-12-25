import {
  Bike,
  Download,
  Map as MapIcon,
  Mountain,
  Route,
  Tent,
  TrainFront,
} from 'lucide-react';
import type { WeekendTour } from '../types/graph';

interface WeekendToursPanelProps {
  tours: WeekendTour[];
  activeTourId: string | null;
  onSelectTour: (tour: WeekendTour) => void;
  onPlanArrival: (tour: WeekendTour) => void;
  onDownloadGpx: (tour: WeekendTour) => void;
}

export default function WeekendToursPanel({
  tours,
  activeTourId,
  onSelectTour,
  onPlanArrival,
  onDownloadGpx,
}: WeekendToursPanelProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="alert-banner alert-banner--info">
        <Tent size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          <strong>Autofreie 3-Tage-Pakete (Fr–So):</strong> Anreise per Bahn (~2–3 Std.), Hütte /
          Camping / Gîte entlang der Route und bequeme Rückfahrt per Zug.
        </span>
      </div>

      {tours.map((tour) => {
        const isActive = tour.id === activeTourId;
        const totalKm = tour.days.reduce((s, d) => s + d.distance_km, 0);
        const totalElev = tour.days.reduce((s, d) => s + d.elevation_gain_m, 0);

        return (
          <article
            key={tour.id}
            className={`itinerary-card${isActive ? ' weekend-card--active' : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() => onSelectTour(tour)}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 4 }}>
                  <span className="badge badge--walk">{tour.difficulty}</span>
                  <span className="badge badge--bike">{tour.bike_type}</span>
                  <span className="badge badge--neutral">{tour.countries.join(' / ')}</span>
                </div>
                <h2 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800 }}>{tour.title}</h2>
                <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>{tour.region}</span>
              </div>
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  color: 'var(--pine-700)',
                  whiteSpace: 'nowrap',
                }}
              >
                {totalKm} km · ↗ {totalElev} hm
              </span>
            </div>

            <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.48, color: 'var(--ink-secondary)' }}>
              {tour.summary}
            </p>

            {/* 3-Day Fr / Sa / So Breakdown */}
            <div className="weekend-days">
              {tour.days.map((day) => (
                <div key={day.day_label} className="weekend-day-row">
                  <div className="weekend-day-top">
                    <span className="badge badge--rail">{day.day_label}</span>
                    <strong style={{ fontSize: '0.79rem', flex: 1 }}>{day.stage_title}</strong>
                  </div>

                  <div className="route-meta-row" style={{ fontSize: '0.73rem' }}>
                    {day.train_summary && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <TrainFront size={12} color="var(--rail-700)" /> {day.train_summary}
                      </span>
                    )}
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Bike size={12} color="var(--trail-600)" /> ~{day.bike_duration_h} Std. ({day.distance_km} km)
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Mountain size={12} /> ↗ {day.elevation_gain_m} hm
                    </span>
                  </div>

                  {day.overnight && (
                    <div className="leg-note" style={{ marginTop: 2 }}>
                      <strong>{day.overnight.type}:</strong> {day.overnight.name} – {day.overnight.notes}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="leg-note" style={{ background: 'var(--rail-100)', color: 'var(--rail-700)' }}>
              <strong>Bahn- &amp; Rad-Tipp:</strong> {tour.rail_tip}
            </div>

            <div
              className="action-row"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => onPlanArrival(tour)}
              >
                <Route size={14} /> Anreise planen
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onDownloadGpx(tour)}
              >
                <Download size={14} /> Tour-GPX laden
              </button>
            </div>

            {!isActive && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', color: 'var(--pine-600)', fontWeight: 600 }}>
                <MapIcon size={12} /> Anklicken für 3-Tage-Route auf der Karte
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
