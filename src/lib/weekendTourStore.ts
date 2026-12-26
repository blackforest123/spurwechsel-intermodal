import type {
  BikeSurfaceProfile,
  SequenceKind,
  TourSequence,
  WeekendTour,
} from '../types/graph';

const STORAGE_KEY_OVERRIDES = 'spurwechsel_weekend_overrides_v1';
const STORAGE_KEY_CUSTOM = 'spurwechsel_weekend_custom_v1';

const FREIBURG_DEFAULT: {
  name: string;
  short_name: string;
  country: 'DE';
  coordinates: [number, number];
  node_id: string;
} = {
  name: 'Freiburg (Breisgau) Hbf',
  short_name: 'Freiburg',
  country: 'DE',
  coordinates: [7.8414, 47.9977],
  node_id: 'freiburg-hbf',
};

export function getNextFridayIso(): string {
  const now = new Date();
  const day = now.getDay(); // 0=Sun .. 5=Fri .. 6=Sat
  const daysUntilFri = (5 - day + 7) % 7 || 7;
  const target = new Date(now.getTime() + daysUntilFri * 86400_000);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return dateIso;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getSequenceDateIso(tour: WeekendTour, seq: TourSequence): string {
  const baseFriday = tour.start_date || getNextFridayIso();
  if (seq.day_label === 'Samstag') return addDaysToIso(baseFriday, 1);
  if (seq.day_label === 'Sonntag') return addDaysToIso(baseFriday, 2);
  return baseFriday;
}

export function ensureTourSequences(tour: WeekendTour): TourSequence[] {
  if (Array.isArray(tour.sequences) && tour.sequences.length > 0) {
    return [...tour.sequences].sort((a, b) => a.order - b.order);
  }

  // Fallback builder if a tour only defines legacy `days`
  const fr = tour.days[0];
  const sa = tour.days[1];
  const so = tour.days[2];
  const frWp = fr?.waypoint || tour.start_station.coordinates;
  const saWp = sa?.waypoint || tour.end_station.coordinates;

  return [
    {
      id: `${tour.id}-seq-1`,
      order: 1,
      day_label: 'Freitag',
      kind: 'transit',
      title: `Bahnanreise → ${tour.start_station.short_name}`,
      status: 'planned',
      summary: fr?.train_summary || `Anreise zum Startbahnhof ${tour.start_station.name}`,
      notes: tour.rail_tip,
      from_name: FREIBURG_DEFAULT.name,
      from_coordinates: FREIBURG_DEFAULT.coordinates,
      from_node_id: FREIBURG_DEFAULT.node_id,
      to_name: tour.start_station.name,
      to_coordinates: tour.start_station.coordinates,
      to_node_id: tour.start_station.node_id,
      train_duration_h: 2.5,
      departure_time: '13:15',
      transfer_buffer_min: 15,
    },
    {
      id: `${tour.id}-seq-2`,
      order: 2,
      day_label: 'Freitag',
      kind: 'bike_stage',
      title: fr?.stage_title || 'Radetappe 1 zur Unterkunft',
      status: 'planned',
      summary: 'Erste Etappe nach der Bahnanreise.',
      notes: '',
      from_name: tour.start_station.name,
      from_coordinates: tour.start_station.coordinates,
      to_name: fr?.overnight?.name || 'Übernachtung 1',
      to_coordinates: frWp,
      bike_duration_h: fr?.bike_duration_h ?? 2,
      distance_km: fr?.distance_km ?? 22,
      elevation_gain_m: fr?.elevation_gain_m ?? 400,
      bike_profile: 'gravel',
      geometry: [tour.start_station.coordinates, frWp],
    },
    {
      id: `${tour.id}-seq-3`,
      order: 3,
      day_label: 'Freitag',
      kind: 'overnight',
      title: fr?.overnight?.name || 'Übernachtung 1 (Hütte / Refuge)',
      status: 'planned',
      summary: fr?.overnight?.notes || 'Übernachtung nach Etappe 1.',
      notes: '',
      location_name: fr?.overnight?.name || 'Übernachtung 1',
      location_coordinates: frWp,
      overnight_type:
        fr?.overnight?.type === 'Camping'
          ? 'Camping'
          : fr?.overnight?.type === 'Gîte / Gasthof'
            ? 'Gîte / Gasthof'
            : 'Hütte / Refuge',
    },
    {
      id: `${tour.id}-seq-4`,
      order: 4,
      day_label: 'Samstag',
      kind: 'bike_stage',
      title: sa?.stage_title || 'Samstags-Hauptetappe',
      status: 'planned',
      summary: 'Haupttag der Wochenendtour.',
      notes: '',
      from_name: fr?.overnight?.name || 'Übernachtung 1',
      from_coordinates: frWp,
      to_name: sa?.overnight?.name || 'Übernachtung 2',
      to_coordinates: saWp,
      bike_duration_h: sa?.bike_duration_h ?? 5,
      distance_km: sa?.distance_km ?? 65,
      elevation_gain_m: sa?.elevation_gain_m ?? 900,
      bike_profile: 'gravel',
      geometry: [frWp, saWp],
    },
    {
      id: `${tour.id}-seq-5`,
      order: 5,
      day_label: 'Samstag',
      kind: 'overnight',
      title: sa?.overnight?.name || 'Übernachtung 2 (Camping / Gîte)',
      status: 'planned',
      summary: sa?.overnight?.notes || 'Übernachtung nach der Hauptetappe.',
      notes: '',
      location_name: sa?.overnight?.name || 'Übernachtung 2',
      location_coordinates: saWp,
      overnight_type:
        sa?.overnight?.type === 'Hütte / Refuge'
          ? 'Hütte / Refuge'
          : sa?.overnight?.type === 'Gîte / Gasthof'
            ? 'Gîte / Gasthof'
            : 'Camping',
    },
    {
      id: `${tour.id}-seq-6`,
      order: 6,
      day_label: 'Sonntag',
      kind: 'bike_stage',
      title: so?.stage_title || `Abschlussetappe → ${tour.end_station.short_name}`,
      status: 'planned',
      summary: 'Abschlussfahrt zum Rückreise-Bahnhof.',
      notes: '',
      from_name: sa?.overnight?.name || 'Übernachtung 2',
      from_coordinates: saWp,
      to_name: tour.end_station.name,
      to_coordinates: tour.end_station.coordinates,
      bike_duration_h: so?.bike_duration_h ?? 4,
      distance_km: so?.distance_km ?? 50,
      elevation_gain_m: so?.elevation_gain_m ?? 300,
      bike_profile: 'trekking',
      geometry: [saWp, tour.end_station.coordinates],
    },
    {
      id: `${tour.id}-seq-7`,
      order: 7,
      day_label: 'Sonntag',
      kind: 'transit',
      title: `Bahnrückreise ${tour.end_station.short_name} → Freiburg`,
      status: 'planned',
      summary: so?.train_summary || `Heimreise ab ${tour.end_station.name}`,
      notes: tour.rail_tip,
      from_name: tour.end_station.name,
      from_coordinates: tour.end_station.coordinates,
      from_node_id: tour.end_station.node_id,
      to_name: FREIBURG_DEFAULT.name,
      to_coordinates: FREIBURG_DEFAULT.coordinates,
      to_node_id: FREIBURG_DEFAULT.node_id,
      train_duration_h: 2.5,
      departure_time: '15:45',
      transfer_buffer_min: 15,
    },
  ];
}

function readOverrides(): Record<string, WeekendTour> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_OVERRIDES);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeOverrides(map: Record<string, WeekendTour>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_OVERRIDES, JSON.stringify(map));
  } catch {
    // Ignore quota errors in restricted browsing modes
  }
}

function readCustomTours(): WeekendTour[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_CUSTOM);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCustomTours(tours: WeekendTour[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_CUSTOM, JSON.stringify(tours));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadMergedWeekendTours(curatedTours: WeekendTour[]): {
  tours: WeekendTour[];
  editedCuratedIds: Set<string>;
} {
  const overrides = readOverrides();
  const customTours = readCustomTours();
  const editedCuratedIds = new Set<string>();

  const mergedCurated = curatedTours.map((curated) => {
    const override = overrides[curated.id];
    if (override) {
      editedCuratedIds.add(curated.id);
      return {
        ...override,
        sequences: ensureTourSequences(override),
      };
    }
    return {
      ...curated,
      sequences: ensureTourSequences(curated),
    };
  });

  const normalizedCustom = customTours.map((t) => ({
    ...t,
    is_custom: true,
    sequences: ensureTourSequences(t),
  }));

  return {
    tours: [...normalizedCustom, ...mergedCurated],
    editedCuratedIds,
  };
}

export function saveWeekendTour(tour: WeekendTour): void {
  const stamped: WeekendTour = {
    ...tour,
    updated_at: new Date().toISOString(),
  };

  if (tour.is_custom) {
    const existing = readCustomTours();
    const idx = existing.findIndex((t) => t.id === tour.id);
    if (idx >= 0) {
      existing[idx] = stamped;
    } else {
      existing.unshift(stamped);
    }
    writeCustomTours(existing);
  } else {
    const overrides = readOverrides();
    overrides[tour.id] = stamped;
    writeOverrides(overrides);
  }
}

export function resetCuratedWeekendTour(tourId: string): void {
  const overrides = readOverrides();
  delete overrides[tourId];
  writeOverrides(overrides);
}

export function deleteCustomWeekendTour(tourId: string): void {
  const existing = readCustomTours().filter((t) => t.id !== tourId);
  writeCustomTours(existing);
}

export function createNewCustomWeekendTour(input: {
  title: string;
  region: string;
  startDate?: string;
  difficulty: WeekendTour['difficulty'];
  bikeType: string;
  startStationName: string;
  startCoords: [number, number];
  startCountry: 'DE' | 'FR' | 'CH';
  endStationName: string;
  endCoords: [number, number];
  endCountry: 'DE' | 'FR' | 'CH';
}): WeekendTour {
  const id = `wknd-custom-${Date.now().toString(36)}`;
  const mid1: [number, number] = [
    Number((input.startCoords[0] + (input.endCoords[0] - input.startCoords[0]) * 0.3).toFixed(4)),
    Number((input.startCoords[1] + (input.endCoords[1] - input.startCoords[1]) * 0.35 + 0.04).toFixed(4)),
  ];
  const mid2: [number, number] = [
    Number((input.startCoords[0] + (input.endCoords[0] - input.startCoords[0]) * 0.7).toFixed(4)),
    Number((input.startCoords[1] + (input.endCoords[1] - input.startCoords[1]) * 0.7 - 0.03).toFixed(4)),
  ];

  const startShort = input.startStationName.split('(')[0].trim().slice(0, 22) || 'Start';
  const endShort = input.endStationName.split('(')[0].trim().slice(0, 22) || 'Ziel';
  const countries = Array.from(
    new Set<'DE' | 'FR' | 'CH'>(['DE', input.startCountry, input.endCountry])
  );

  const tour: WeekendTour = {
    id,
    title: input.title.trim() || 'Eigene Wochenendtour',
    region: input.region.trim() || 'Freiburg · Schwarzwald · Elsass · Schweiz',
    countries,
    bike_type: input.bikeType.trim() || 'Gravel / Bikepacking',
    difficulty: input.difficulty,
    summary: 'Eigene 3-Tage-Tour in 7 ausarbeitbaren Sequenzen (Anreise, Etappen, Übernachtungen, Rückreise).',
    rail_tip: 'Prüfe pro Bahn-Sequenz direkt die Live-Verbindung und Radmitnahme-Regeln.',
    start_date: input.startDate || getNextFridayIso(),
    is_custom: true,
    updated_at: new Date().toISOString(),
    start_station: {
      name: input.startStationName,
      short_name: startShort,
      country: input.startCountry,
      coordinates: input.startCoords,
    },
    end_station: {
      name: input.endStationName,
      short_name: endShort,
      country: input.endCountry,
      coordinates: input.endCoords,
    },
    days: [
      {
        day_label: 'Freitag',
        stage_title: `Anfahrt ${startShort} → Hütte / Etappenziel 1`,
        train_summary: `Bahn bis ${startShort}`,
        bike_duration_h: 2,
        distance_km: 25,
        elevation_gain_m: 450,
        overnight: {
          name: 'Hütte / Unterkunft 1 (bitte anpassen)',
          type: 'Hütte / Refuge',
          notes: 'Punkt auf der Karte setzen & Unterkunft ausarbeiten.',
        },
        waypoint: mid1,
      },
      {
        day_label: 'Samstag',
        stage_title: 'Hauptetappe zu Camping / Gîte',
        bike_duration_h: 5,
        distance_km: 68,
        elevation_gain_m: 950,
        overnight: {
          name: 'Camping / Gîte 2 (bitte anpassen)',
          type: 'Camping',
          notes: 'Punkt auf der Karte setzen & Übernachtung ergänzen.',
        },
        waypoint: mid2,
      },
      {
        day_label: 'Sonntag',
        stage_title: `Abschlussetappe → ${endShort}`,
        train_summary: `Rückfahrt ab ${endShort}`,
        bike_duration_h: 4,
        distance_km: 50,
        elevation_gain_m: 300,
        overnight: {
          name: `Rückreise ab ${endShort}`,
          type: 'Heimreise',
          notes: 'Live-Verbindung im Detail-Editor prüfen.',
        },
        waypoint: input.endCoords,
      },
    ],
    geometry: [input.startCoords, mid1, mid2, input.endCoords],
  };

  tour.sequences = ensureTourSequences(tour);
  return tour;
}

export function createBlankSequence(
  kind: SequenceKind,
  dayLabel: TourSequence['day_label'],
  order: number,
  fallbackCoords: [number, number]
): TourSequence {
  const id = `seq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  if (kind === 'transit') {
    return {
      id,
      order,
      day_label: dayLabel,
      kind: 'transit',
      title: 'Neue Bahn- / Bus-Sequenz',
      status: 'planned',
      summary: 'ÖPNV-Verbindung mit Fahrradmitnahme.',
      notes: '',
      from_name: 'Startbahnhof',
      from_coordinates: fallbackCoords,
      to_name: 'Zielbahnhof',
      to_coordinates: fallbackCoords,
      train_duration_h: 1.5,
      departure_time: '12:00',
      bike_carriage_note: 'Radmitnahme & Reservation prüfen',
      transfer_buffer_min: 15,
    };
  }
  if (kind === 'overnight') {
    return {
      id,
      order,
      day_label: dayLabel,
      kind: 'overnight',
      title: 'Neue Übernachtung (Hütte / Camping / Gîte)',
      status: 'planned',
      summary: 'Unterkunft entlang der Route.',
      notes: '',
      location_name: 'Unterkunft (Punkt auf Karte wählen)',
      location_coordinates: fallbackCoords,
      overnight_type: 'Hütte / Refuge',
      checkin_note: 'Check-in-Zeiten prüfen',
      bike_storage_note: 'Radstellplatz / Laden abklären',
    };
  }
  return {
    id,
    order,
    day_label: dayLabel,
    kind: 'bike_stage',
    title: 'Neue Radetappe',
    status: 'planned',
    summary: 'Individuelle Radetappe – per OSM (BRouter) berechenbar.',
    notes: '',
    from_name: 'Etappenstart',
    from_coordinates: fallbackCoords,
    to_name: 'Etappenziel',
    to_coordinates: [Number((fallbackCoords[0] + 0.08).toFixed(4)), Number((fallbackCoords[1] + 0.04).toFixed(4))],
    bike_duration_h: 2.5,
    distance_km: 32,
    elevation_gain_m: 420,
    bike_profile: 'gravel',
    surface_note: '',
    bailout_station: '',
    geometry: [
      fallbackCoords,
      [Number((fallbackCoords[0] + 0.08).toFixed(4)), Number((fallbackCoords[1] + 0.04).toFixed(4))],
    ],
  };
}

export async function computeOsmRouteForSequence(
  fromCoords: [number, number],
  toCoords: [number, number],
  profile: BikeSurfaceProfile = 'trekking'
): Promise<{
  geometry: [number, number][];
  distance_km: number;
  elevation_gain_m: number;
  bike_duration_h: number;
}> {
  // Map UI bike profile to verified brouter.de profiles
  const brouterProfile =
    profile === 'fastbike' ? 'fastbike' : profile === 'gravel' ? 'trekking' : 'trekking';

  const url = `https://brouter.de/brouter?lonlats=${fromCoords[0]},${fromCoords[1]}|${toCoords[0]},${toCoords[1]}&profile=${brouterProfile}&alternativeidx=0&format=geojson`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    throw new Error(`BRouter antwortete mit HTTP ${res.status}`);
  }
  const geojson = await res.json();
  const feature = geojson?.features?.[0];
  const rawCoords = feature?.geometry?.coordinates;
  const props = feature?.properties || {};
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
    throw new Error('BRouter lieferte keine gültige Streckengeometrie.');
  }
  const geometry: [number, number][] = rawCoords.map((pt: number[]) => [
    Number(pt[0]),
    Number(pt[1]),
  ]);
  const distanceKm = Number(((Number(props['track-length']) || 0) / 1000).toFixed(1));
  const elevationGainM = Math.round(Number(props['filtered ascend']) || 0);
  const totalSec = Number(props['total-time']) || 0;
  // Slightly more realistic touring speed with bags
  const durationH = Number(Math.max(0.5, (totalSec / 3600) * 1.15).toFixed(1));

  return {
    geometry,
    distance_km: distanceKm,
    elevation_gain_m: elevationGainM,
    bike_duration_h: durationH,
  };
}
