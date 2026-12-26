import type { CountryCode, KnowledgeNode } from '../types/graph';

interface RawEventEntry {
  id: string;
  name: string;
  type: string;
  date_start: string;
  date_end?: string;
  location: string;
  country: CountryCode;
  nearest_hub_id: string;
  coordinates: [number, number];
  coord_precision?: string;
  bike_access?: string;
  notes?: string;
  source_url?: string;
}

interface RawStayEntry {
  id: string;
  name: string;
  type: string;
  location: string;
  country: CountryCode;
  nearest_hub_id: string;
  coordinates: [number, number];
  coord_precision?: string;
  bike_friendly_tags?: string[];
  source_url?: string;
}

interface EventsStaysDataset {
  events?: RawEventEntry[];
  accommodations?: RawStayEntry[];
}

const EVENT_TYPE_LABELS: Record<string, string> = {
  festival: 'Festival',
  expo: 'Messe',
  'car-free-ride': 'Autofreier Radtag',
  'race-mtb': 'MTB-Rennen',
  'community-trip': 'Gruppenausfahrt',
};

const STAY_TYPE_LABELS: Record<string, string> = {
  camping: 'Camping',
  hotel: 'Hotel',
  apartment: 'Ferienwohnung',
};

function formatDateDe(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatDateRange(start: string, end?: string): string {
  if (!end || end === start) return formatDateDe(start);
  return `${formatDateDe(start)} – ${formatDateDe(end)}`;
}

function shortName(name: string): string {
  return name.length > 24 ? `${name.slice(0, 22)}…` : name;
}

/**
 * Loads `data/events_stays_2027.json` (served from `./data/events_stays_2027.json`)
 * and maps its slim entries onto `KnowledgeNode` records linked via `nearest_hub_id`.
 */
export async function loadEventsStays2027(): Promise<KnowledgeNode[]> {
  try {
    const res = await fetch('./data/events_stays_2027.json', { cache: 'no-cache' });
    if (!res.ok) return [];
    const data = (await res.json()) as EventsStaysDataset;
    const nodes: KnowledgeNode[] = [];

    for (const evt of data.events || []) {
      if (!evt?.id || !evt.name || !Array.isArray(evt.coordinates) || evt.coordinates.length !== 2) {
        continue;
      }
      const category = EVENT_TYPE_LABELS[evt.type] || 'Event';
      nodes.push({
        id: evt.id,
        type: 'event',
        is_core_hub: false,
        name: evt.name,
        short_name: shortName(evt.name),
        region_label: evt.location,
        country: evt.country,
        coordinates: evt.coordinates,
        elevation_m: 0,
        available_modes: ['rail', 'bus', 'bike'],
        accessibility_notes: evt.notes || `${category} in ${evt.location}.`,
        elevator_status: 'operational',
        elevator_notes: evt.bike_access || `Anreise über Hub ${evt.nearest_hub_id}.`,
        bike_transfer_rating: 4.3,
        recommended_transfer_min: { walk: 0, bike: 0, accessible: 0 },
        bike_infrastructure: evt.bike_access ? [evt.bike_access] : [],
        community_notes:
          evt.coord_precision && evt.coord_precision !== 'exact'
            ? [`Koordinaten-Genauigkeit: ${evt.coord_precision}`]
            : [],
        last_verified_at: '2026-12-26',
        event_date: evt.date_start,
        event_date_label: formatDateRange(evt.date_start, evt.date_end),
        event_url: evt.source_url,
        event_category: category,
        nearest_hub_id: evt.nearest_hub_id,
        placeholders: {
          community_feedback_count: 0,
          linked_accommodations: [],
          linked_events: [],
        },
      });
    }

    for (const stay of data.accommodations || []) {
      if (
        !stay?.id ||
        !stay.name ||
        !Array.isArray(stay.coordinates) ||
        stay.coordinates.length !== 2
      ) {
        continue;
      }
      const stayType = STAY_TYPE_LABELS[stay.type] || 'Unterkunft';
      const tags = Array.isArray(stay.bike_friendly_tags) ? stay.bike_friendly_tags : [];
      nodes.push({
        id: stay.id,
        type: 'accommodation',
        is_core_hub: false,
        name: stay.name,
        short_name: shortName(stay.name),
        region_label: stay.location,
        country: stay.country,
        coordinates: stay.coordinates,
        elevation_m: 0,
        available_modes: ['rail', 'bus', 'bike'],
        accessibility_notes: `${stayType} in ${stay.location}.`,
        elevator_status: 'operational',
        elevator_notes:
          tags.length > 0
            ? `Merkmale: ${tags.join(' · ')}`
            : `Radfreundliche Unterkunft nahe Hub ${stay.nearest_hub_id}.`,
        bike_transfer_rating: 4.4,
        recommended_transfer_min: { walk: 0, bike: 0, accessible: 0 },
        bike_infrastructure: tags,
        community_notes:
          stay.coord_precision === 'verify'
            ? ['Koordinaten bitte vor Anreise kurz prüfen (markiert als „verify“).']
            : [],
        last_verified_at: '2026-12-26',
        event_url: stay.source_url,
        nearest_hub_id: stay.nearest_hub_id,
        placeholders: {
          community_feedback_count: 0,
          linked_accommodations: [],
          linked_events: [],
        },
      });
    }

    return nodes;
  } catch {
    return [];
  }
}
