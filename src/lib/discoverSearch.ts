import type {
  KnowledgeGraph,
  KnowledgeNode,
  NodeComment,
  WeekendTour,
} from '../types/graph';
import { haversineKm } from './freeRouting';
import {
  addDaysToIso,
  ensureTourSequences,
  getNextFridayIso,
} from './weekendTourStore';

export type DiscoverCategory = 'all' | 'event' | 'region' | 'accommodation' | 'weekend';
export type DiscoverCountryFilter = 'ALL' | 'DE' | 'FR' | 'CH';

export interface DiscoverItem {
  id: string;
  category: Exclude<DiscoverCategory, 'all'>;
  title: string;
  subtitle: string;
  description: string;
  countries: Array<'DE' | 'FR' | 'CH'>;
  coordinates: [number, number];
  tags: string[];
  dateLabel?: string;
  dateIso?: string;
  url?: string;
  metricsLabel?: string;
  commentCount: number;
  node?: KnowledgeNode;
  tour?: WeekendTour;
  searchText: string;
}

function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u');
}

export function buildDiscoverCatalog(
  graph: KnowledgeGraph,
  weekendTours: WeekendTour[],
  customDestinationNodes: KnowledgeNode[],
  comments: NodeComment[]
): DiscoverItem[] {
  const commentsByTarget = new Map<string, NodeComment[]>();
  for (const c of comments) {
    const arr = commentsByTarget.get(c.targetId) || [];
    arr.push(c);
    commentsByTarget.set(c.targetId, arr);
  }

  const items: DiscoverItem[] = [];

  // 1. Events 2027, Regions, Accommodations (plus user custom destinations as regions/spots)
  const allNodes = [...graph.nodes, ...customDestinationNodes];
  for (const node of allNodes) {
    if (
      node.type !== 'event' &&
      node.type !== 'region' &&
      node.type !== 'accommodation' &&
      node.type !== 'custom_destination'
    ) {
      continue;
    }

    const category: DiscoverItem['category'] =
      node.type === 'event'
        ? 'event'
        : node.type === 'accommodation'
          ? 'accommodation'
          : 'region';

    const nodeComments = commentsByTarget.get(node.id) || [];
    const commentText = nodeComments.map((c) => `${c.text} ${c.tags.join(' ')}`).join(' ');

    const tags: string[] = [];
    if (node.event_category) tags.push(node.event_category);
    if (node.type === 'custom_destination') tags.push('Community-Ziel');
    for (const infra of node.bike_infrastructure.slice(0, 3)) {
      tags.push(infra);
    }

    const description =
      node.community_notes[0] ||
      node.accessibility_notes ||
      node.elevator_notes ||
      '';

    const rawSearch = [
      node.name,
      node.short_name,
      node.region_label,
      node.country,
      node.event_category || '',
      node.event_date_label || '',
      node.event_date || '',
      description,
      node.accessibility_notes,
      node.bike_infrastructure.join(' '),
      node.community_notes.join(' '),
      commentText,
      category === 'accommodation' ? 'unterkunft huette camping gite uebernachtung bett' : '',
      category === 'region' ? 'zielregion region gebiet pass tal berg' : '',
      category === 'event' ? 'event radevent rennen 2027 veranstaltung' : '',
    ].join(' ');

    items.push({
      id: `node:${node.id}`,
      category,
      title: node.name,
      subtitle: node.region_label,
      description,
      countries: [node.country],
      coordinates: node.coordinates,
      tags,
      dateLabel: node.event_date_label,
      dateIso: node.event_date,
      url: node.event_url,
      metricsLabel: node.elevation_m ? `${node.elevation_m} m ü. NHN` : undefined,
      commentCount: nodeComments.length,
      node,
      searchText: normalizeSearch(rawSearch),
    });
  }

  // 2. Weekend Tours (curated + custom)
  for (const tour of weekendTours) {
    const seqs = ensureTourSequences(tour);
    const bikeSeqs = seqs.filter((s) => s.kind === 'bike_stage');
    const totalKm = Math.round(bikeSeqs.reduce((sum, s) => sum + (s.distance_km || 0), 0));
    const totalElev = Math.round(bikeSeqs.reduce((sum, s) => sum + (s.elevation_gain_m || 0), 0));
    const seqText = seqs
      .map((s) => `${s.title} ${s.summary} ${s.location_name || ''} ${s.from_name || ''} ${s.to_name || ''}`)
      .join(' ');

    const rawSearch = [
      tour.title,
      tour.region,
      tour.countries.join(' '),
      tour.bike_type,
      tour.difficulty,
      tour.summary,
      tour.rail_tip,
      tour.start_station.name,
      tour.end_station.name,
      seqText,
      'wochenende wochenendtour 3 tage mehrtagestour huette camping gite',
    ].join(' ');

    items.push({
      id: `weekend:${tour.id}`,
      category: 'weekend',
      title: tour.title,
      subtitle: tour.region,
      description: tour.summary,
      countries: tour.countries,
      coordinates: tour.start_station.coordinates,
      tags: [tour.difficulty, tour.bike_type, `${seqs.length} Sequenzen`],
      metricsLabel: `${totalKm} km · ↗ ${totalElev} hm`,
      commentCount: 0,
      tour,
      searchText: normalizeSearch(rawSearch),
    });
  }

  return items;
}

export function searchDiscoverCatalog(
  catalog: DiscoverItem[],
  query: string,
  category: DiscoverCategory,
  country: DiscoverCountryFilter
): DiscoverItem[] {
  const tokens = normalizeSearch(query)
    .split(/\s+/)
    .filter((t) => t.length > 0);

  const filtered = catalog.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (country !== 'ALL' && !item.countries.includes(country)) return false;
    if (tokens.length === 0) return true;
    return tokens.every((tok) => item.searchText.includes(tok));
  });

  if (tokens.length === 0) {
    // Clean default order: events chronologically, then weekends, accommodations, regions
    const rank: Record<DiscoverItem['category'], number> = {
      weekend: 0,
      event: 1,
      accommodation: 2,
      region: 3,
    };
    return [...filtered].sort((a, b) => {
      if (a.category !== b.category) return rank[a.category] - rank[b.category];
      if (a.category === 'event' && b.category === 'event') {
        return (a.dateIso || '').localeCompare(b.dateIso || '');
      }
      return a.title.localeCompare(b.title, 'de');
    });
  }

  // Relevance scoring: title match > subtitle match > full-text match
  const scoreItem = (item: DiscoverItem): number => {
    const normTitle = normalizeSearch(item.title);
    const normSub = normalizeSearch(item.subtitle);
    let score = 0;
    for (const tok of tokens) {
      if (normTitle.startsWith(tok)) score += 30;
      else if (normTitle.includes(tok)) score += 18;
      if (normSub.includes(tok)) score += 10;
      else score += 4;
    }
    return score;
  };

  return [...filtered].sort((a, b) => scoreItem(b) - scoreItem(a));
}

function getFridayForDateIso(dateIso?: string): string {
  if (!dateIso) return getNextFridayIso();
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return getNextFridayIso();
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=Sun..5=Fri..6=Sat
  const offsetToFriday = dow === 5 ? 0 : dow === 6 ? -1 : dow === 0 ? -2 : 5 - dow;
  return addDaysToIso(dateIso, offsetToFriday);
}

/**
 * Generates a ready-to-edit 7-sequence weekend tour centered on a discovered Event, Region, or Accommodation.
 */
export function createWeekendTourFromDiscoverItem(
  item: DiscoverItem,
  graph: KnowledgeGraph
): WeekendTour {
  const hubs = graph.nodes.filter((n) => n.type === 'hub');
  const nearestHub =
    [...hubs].sort(
      (a, b) => haversineKm(a.coordinates, item.coordinates) - haversineKm(b.coordinates, item.coordinates)
    )[0] || hubs[0];

  const freiburg = graph.nodes.find((n) => n.id === 'freiburg-hbf') || nearestHub;
  const startFriday = getFridayForDateIso(item.dateIso);
  const distToHub = Math.max(
    8,
    Math.round(haversineKm(nearestHub.coordinates, item.coordinates) * 1.25)
  );
  const id = `wknd-discover-${Date.now().toString(36)}`;
  const primaryCountry = item.countries[0] || 'DE';
  const countries = Array.from(
    new Set<'DE' | 'FR' | 'CH'>(['DE', nearestHub.country, primaryCountry])
  );

  // Build an authentic second waypoint offset slightly from the main spot for Saturday loop
  const satWaypoint: [number, number] = [
    Number((item.coordinates[0] + (nearestHub.coordinates[0] - item.coordinates[0]) * 0.35 + 0.05).toFixed(4)),
    Number((item.coordinates[1] + (nearestHub.coordinates[1] - item.coordinates[1]) * 0.35 - 0.04).toFixed(4)),
  ];

  const isEvent = item.category === 'event';
  const isAccommodation = item.category === 'accommodation';

  const overnight1Name = isAccommodation
    ? item.title
    : isEvent
      ? `Basis-Unterkunft bei ${item.title}`
      : `Hütte / Basis in ${item.title}`;

  const overnight1Type: 'Hütte / Refuge' | 'Camping' | 'Gîte / Gasthof' =
    item.title.toLowerCase().includes('camping')
      ? 'Camping'
      : item.title.toLowerCase().includes('gîte') || item.title.toLowerCase().includes('gite')
        ? 'Gîte / Gasthof'
        : 'Hütte / Refuge';

  const tour: WeekendTour = {
    id,
    title: isEvent
      ? `Event-Wochenende: ${item.title}`
      : isAccommodation
        ? `Hütten-/Camping-Wochenende: ${item.title}`
        : `Wochenende ${item.title}`,
    region: item.subtitle,
    countries,
    bike_type: isEvent && item.tags[0] ? item.tags[0] : 'Gravel / Bikepacking',
    difficulty: 'Mittel',
    summary: `Automatisch zusammengestelltes 7-Sequenzen-Wochenende rund um ${item.title}. Alle Etappen, Live-Züge & Übernachtungen lassen sich direkt im Detail anpassen.`,
    rail_tip: `An- und Rückreise über den nächstgelegenen Hub ${nearestHub.name}. Prüfe die Live-Züge direkt in Sequenz 1 und 7.`,
    start_date: startFriday,
    is_custom: true,
    updated_at: new Date().toISOString(),
    start_station: {
      name: nearestHub.name,
      short_name: nearestHub.short_name,
      country: nearestHub.country,
      coordinates: nearestHub.coordinates,
      node_id: nearestHub.id,
    },
    end_station: {
      name: nearestHub.name,
      short_name: nearestHub.short_name,
      country: nearestHub.country,
      coordinates: nearestHub.coordinates,
      node_id: nearestHub.id,
    },
    days: [
      {
        day_label: 'Freitag',
        stage_title: `Anfahrt ab ${nearestHub.short_name} → ${item.title}`,
        train_summary: `Bahn bis ${nearestHub.short_name}`,
        bike_duration_h: Number(Math.max(1, distToHub / 14).toFixed(1)),
        distance_km: distToHub,
        elevation_gain_m: 380,
        overnight: {
          name: overnight1Name,
          type: overnight1Type,
          notes: item.description || 'Details im Sequenz-Editor ergänzen.',
        },
        waypoint: item.coordinates,
      },
      {
        day_label: 'Samstag',
        stage_title: isEvent
          ? `Event-Tag / Hauptrunde ${item.title}`
          : `Hauptetappe rund um ${item.title}`,
        bike_duration_h: 5,
        distance_km: 65,
        elevation_gain_m: 920,
        overnight: {
          name: `Camping / Gîte Etappe 2 (${item.subtitle})`,
          type: 'Camping',
          notes: 'Punkt auf der Karte wählen & Unterkunft festlegen.',
        },
        waypoint: satWaypoint,
      },
      {
        day_label: 'Sonntag',
        stage_title: `Abschlussetappe zurück zum Bahnhof ${nearestHub.short_name}`,
        train_summary: `Heimreise ab ${nearestHub.short_name}`,
        bike_duration_h: 3.5,
        distance_km: Math.max(25, Math.round(distToHub * 1.4)),
        elevation_gain_m: 280,
        overnight: {
          name: `Rückfahrt ab ${nearestHub.short_name}`,
          type: 'Heimreise',
          notes: 'Live-Verbindungen in Sequenz 7 prüfen.',
        },
        waypoint: nearestHub.coordinates,
      },
    ],
    geometry: [nearestHub.coordinates, item.coordinates, satWaypoint, nearestHub.coordinates],
    sequences: [
      {
        id: `${id}-seq-1`,
        order: 1,
        day_label: 'Freitag',
        kind: 'transit',
        title: `Bahnanreise ${freiburg.short_name} → ${nearestHub.short_name}`,
        status: 'planned',
        summary: `Anreise per Bahn zum Einstiegs-Hub ${nearestHub.name}.`,
        notes: nearestHub.accessibility_notes || '',
        from_name: freiburg.name,
        from_coordinates: freiburg.coordinates,
        from_node_id: freiburg.id,
        to_name: nearestHub.name,
        to_coordinates: nearestHub.coordinates,
        to_node_id: nearestHub.id,
        train_duration_h: 2,
        departure_time: '13:15',
        bike_carriage_note: 'Radmitnahme & Live-Verbindung direkt prüfen.',
        transfer_buffer_min: 15,
      },
      {
        id: `${id}-seq-2`,
        order: 2,
        day_label: 'Freitag',
        kind: 'bike_stage',
        title: `Einrollen: ${nearestHub.short_name} → ${item.title}`,
        status: 'planned',
        summary: `Anfahrt per Rad vom Bahnhof ${nearestHub.short_name} direkt nach ${item.title}.`,
        notes: 'Klicke „OSM-Strecke berechnen“ für metergenaue Route & Höhenmeter.',
        from_name: nearestHub.name,
        from_coordinates: nearestHub.coordinates,
        from_node_id: nearestHub.id,
        to_name: item.title,
        to_coordinates: item.coordinates,
        bike_duration_h: Number(Math.max(1, distToHub / 14).toFixed(1)),
        distance_km: distToHub,
        elevation_gain_m: 380,
        bike_profile: 'gravel',
        bailout_station: nearestHub.name,
        geometry: [nearestHub.coordinates, item.coordinates],
      },
      {
        id: `${id}-seq-3`,
        order: 3,
        day_label: 'Freitag',
        kind: 'overnight',
        title: `Übernachtung 1: ${overnight1Name}`,
        status: 'planned',
        summary: item.description || `Übernachtung direkt bei ${item.title}.`,
        notes: isEvent && item.dateLabel ? `Event-Termin: ${item.dateLabel}` : '',
        location_name: overnight1Name,
        location_coordinates: item.coordinates,
        overnight_type: overnight1Type,
        checkin_note: 'Check-in-Zeiten vorab prüfen',
        bike_storage_note: 'Radstellplatz & Laden abklären',
        booking_url: item.url,
      },
      {
        id: `${id}-seq-4`,
        order: 4,
        day_label: 'Samstag',
        kind: 'bike_stage',
        title: isEvent
          ? `Event-Etappe: ${item.title}`
          : `Hauptetappe: Rundtour ab ${item.title}`,
        status: 'planned',
        summary: isEvent
          ? `Haupttag beim Event ${item.title} (${item.dateLabel || '2027'}).`
          : `Ausgedehnte Samstags-Tour in der Region ${item.subtitle}.`,
        notes: '',
        from_name: item.title,
        from_coordinates: item.coordinates,
        to_name: `Etappenziel Samstag (${item.subtitle})`,
        to_coordinates: satWaypoint,
        bike_duration_h: 5,
        distance_km: 65,
        elevation_gain_m: 920,
        bike_profile: 'gravel',
        bailout_station: nearestHub.name,
        geometry: [item.coordinates, satWaypoint],
      },
      {
        id: `${id}-seq-5`,
        order: 5,
        day_label: 'Samstag',
        kind: 'overnight',
        title: `Übernachtung 2: Camping / Gîte (${item.subtitle})`,
        status: 'planned',
        summary: 'Zweite Übernachtung entlang der Rückroute (Standort per Kartenklick anpassbar).',
        notes: '',
        location_name: `Camping / Gîte (${item.subtitle})`,
        location_coordinates: satWaypoint,
        overnight_type: 'Camping',
        checkin_note: 'Check-in bis 20:00 Uhr',
        bike_storage_note: 'Zeltwiese / Fahrradraum',
      },
      {
        id: `${id}-seq-6`,
        order: 6,
        day_label: 'Sonntag',
        kind: 'bike_stage',
        title: `Ausrollen zurück nach ${nearestHub.short_name}`,
        status: 'planned',
        summary: `Sonntags-Abschlussetappe zurück zum Bahnhof ${nearestHub.name}.`,
        notes: 'Genug Zeitpuffer vor der Rückfahrt einplanen.',
        from_name: `Camping / Gîte (${item.subtitle})`,
        from_coordinates: satWaypoint,
        to_name: nearestHub.name,
        to_coordinates: nearestHub.coordinates,
        to_node_id: nearestHub.id,
        bike_duration_h: 3.5,
        distance_km: Math.max(25, Math.round(distToHub * 1.4)),
        elevation_gain_m: 280,
        bike_profile: 'trekking',
        bailout_station: nearestHub.name,
        geometry: [satWaypoint, nearestHub.coordinates],
      },
      {
        id: `${id}-seq-7`,
        order: 7,
        day_label: 'Sonntag',
        kind: 'transit',
        title: `Bahnrückreise ${nearestHub.short_name} → ${freiburg.short_name}`,
        status: 'planned',
        summary: `Rückfahrt per Zug ab ${nearestHub.name} nach ${freiburg.name}.`,
        notes: '',
        from_name: nearestHub.name,
        from_coordinates: nearestHub.coordinates,
        from_node_id: nearestHub.id,
        to_name: freiburg.name,
        to_coordinates: freiburg.coordinates,
        to_node_id: freiburg.id,
        train_duration_h: 2,
        departure_time: '16:00',
        bike_carriage_note: 'Live-Verbindung & letzte Züge mit Radmitnahme prüfen.',
        transfer_buffer_min: 15,
      },
    ],
  };

  return tour;
}
