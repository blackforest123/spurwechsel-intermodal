import type { CountryCode, KnowledgeNode } from '../types/graph';
import { inferCountryFromCoords, isWithinPilotRegion, searchRegionalPlaces } from './freeRouting';

const STORAGE_KEY = 'spurwechsel_custom_events_v1';
const EXTRA_EVENTS_URL = './data/events-extra.json';

/** Minimal, JSON-friendly event description (also the format of public/data/events-extra.json). */
export interface EventInput {
  id?: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  category?: string;
  url?: string;
  notes?: string;
  coordinates: [number, number]; // [lng, lat]
  country?: CountryCode;
  region_label?: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
}

function formatDateLabel(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return dateIso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('de-DE', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function isCustomEventId(id: string): boolean {
  return id.startsWith('evt-custom-');
}

export function eventInputToNode(input: EventInput): KnowledgeNode {
  const country =
    input.country || inferCountryFromCoords(input.coordinates[0], input.coordinates[1]);
  const id = input.id || `evt-custom-${slugify(input.name)}-${input.date}`;
  return {
    id,
    type: 'event',
    is_core_hub: false,
    name: input.name,
    short_name: input.name.length > 24 ? `${input.name.slice(0, 22)}…` : input.name,
    region_label: input.region_label || 'Eigener Event-Eintrag',
    country,
    coordinates: input.coordinates,
    elevation_m: 0,
    available_modes: ['rail', 'bus', 'bike', 'walk'],
    accessibility_notes: input.notes || 'Von dir oder der Community eingetragenes Event.',
    elevator_status: 'operational',
    elevator_notes:
      'Anreise: nächsten Bahnhof wählen – MODUM berechnet Bahn + Rad/Fuß bis zum Eventort.',
    bike_transfer_rating: 3.5,
    recommended_transfer_min: { walk: 0, bike: 0, accessible: 0 },
    bike_infrastructure: [],
    community_notes: [],
    last_verified_at: new Date().toISOString().slice(0, 10),
    event_date: input.date,
    event_date_label: formatDateLabel(input.date),
    event_url: input.url || undefined,
    event_category: input.category || 'Event',
    placeholders: {
      community_feedback_count: 0,
      linked_accommodations: [],
      linked_events: [],
    },
  };
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VALID_COUNTRIES = new Set<string>(['DE', 'FR', 'CH', 'AT', 'IT']);

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function isValidOptionalHttpUrl(value: unknown): boolean {
  if (value === undefined || value === '') return true;
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Runtime Type-Guard for localStorage and `events-extra.json` event entries.
 * Coordinates use GeoJSON `[lng, lat]` order within the pilot corridor.
 */
export function isValidEventInput(raw: unknown): raw is EventInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.name !== 'string' || rec.name.trim().length === 0) return false;
  if (!isValidIsoDate(rec.date)) return false;
  if (
    !Array.isArray(rec.coordinates) ||
    rec.coordinates.length !== 2 ||
    typeof rec.coordinates[0] !== 'number' ||
    typeof rec.coordinates[1] !== 'number' ||
    !Number.isFinite(rec.coordinates[0]) ||
    !Number.isFinite(rec.coordinates[1])
  ) {
    return false;
  }
  if (!isWithinPilotRegion(rec.coordinates[0], rec.coordinates[1])) return false;
  if (rec.id !== undefined && (typeof rec.id !== 'string' || rec.id.trim().length === 0)) {
    return false;
  }
  if (rec.category !== undefined && typeof rec.category !== 'string') return false;
  if (rec.notes !== undefined && typeof rec.notes !== 'string') return false;
  if (rec.region_label !== undefined && typeof rec.region_label !== 'string') return false;
  if (rec.country !== undefined && (typeof rec.country !== 'string' || !VALID_COUNTRIES.has(rec.country))) {
    return false;
  }
  if (!isValidOptionalHttpUrl(rec.url)) return false;
  return true;
}

export function loadCustomEvents(): EventInput[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter(isValidEventInput) : [];
  } catch {
    return [];
  }
}

function saveCustomEvents(events: EventInput[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  } catch {
    // quota / private mode
  }
}

export function addCustomEvents(newEvents: EventInput[]): EventInput[] {
  const existing = loadCustomEvents();
  const next = [...existing];
  for (const ev of newEvents) {
    if (!isValidEventInput(ev)) continue;
    const withId: EventInput = { ...ev, id: ev.id || eventInputToNode(ev).id };
    const idx = next.findIndex((e) => e.id === withId.id);
    if (idx >= 0) next[idx] = withId;
    else next.push(withId);
  }
  saveCustomEvents(next);
  return next;
}

export function deleteCustomEvent(id: string): EventInput[] {
  const next = loadCustomEvents().filter((e) => e.id !== id);
  saveCustomEvents(next);
  return next;
}

/** Admin path: events committed to public/data/events-extra.json (no code change needed). */
export async function loadStaticExtraEvents(): Promise<EventInput[]> {
  try {
    const res = await fetch(EXTRA_EVENTS_URL, { cache: 'no-cache' });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) return [];
    return data.filter(isValidEventInput);
  } catch {
    return [];
  }
}

function unfoldIcs(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

function unescapeIcs(value: string): string {
  return value.replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

export interface IcsImportResult {
  events: EventInput[];
  skippedNoLocation: number;
  skippedOutsideRegion: number;
}

/** Parses an .ics file, geocodes LOCATION (open Transitous geocoder) and returns importable events. */
export async function parseIcsEvents(text: string): Promise<IcsImportResult> {
  const lines = unfoldIcs(text);
  const raw: Array<Record<string, string>> = [];
  let cur: Record<string, string> | null = null;
  for (const line of lines) {
    if (line.startsWith('BEGIN:VEVENT')) cur = {};
    else if (line.startsWith('END:VEVENT')) {
      if (cur) raw.push(cur);
      cur = null;
    } else if (cur) {
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const key = line.slice(0, idx).split(';')[0].toUpperCase();
      cur[key] = unescapeIcs(line.slice(idx + 1));
    }
  }

  const events: EventInput[] = [];
  let skippedNoLocation = 0;
  let skippedOutsideRegion = 0;
  const today = new Date().toISOString().slice(0, 10);

  for (const item of raw.slice(0, 40)) {
    const name = item.SUMMARY?.trim();
    const dt = item.DTSTART?.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!name || !dt) continue;
    const date = `${dt[1]}-${dt[2]}-${dt[3]}`;
    if (date < today) continue;

    let coordinates: [number, number] | null = null;
    let regionLabel = item.LOCATION?.trim() || '';
    const geo = item.GEO?.split(';').map(Number);
    if (geo && geo.length === 2 && geo.every(Number.isFinite)) {
      coordinates = [geo[1], geo[0]];
    } else if (regionLabel) {
      const found = await searchRegionalPlaces(regionLabel, [], []);
      const hit = found.find((f) => f.kind === 'custom');
      if (hit) {
        coordinates = hit.coordinates;
        regionLabel = regionLabel || hit.name;
      }
    }
    if (!coordinates) {
      skippedNoLocation += 1;
      continue;
    }
    if (!isWithinPilotRegion(coordinates[0], coordinates[1])) {
      skippedOutsideRegion += 1;
      continue;
    }
    events.push({
      name,
      date,
      url: item.URL?.trim() || undefined,
      notes: item.DESCRIPTION?.trim().slice(0, 240) || undefined,
      category: 'Import (.ics)',
      coordinates,
      region_label: regionLabel || undefined,
    });
  }

  return { events, skippedNoLocation, skippedOutsideRegion };
}
