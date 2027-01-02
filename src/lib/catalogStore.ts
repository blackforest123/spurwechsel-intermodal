import type {
  CatalogCategory,
  CatalogEntry,
  CatalogKind,
  CatalogSeasonality,
  CatalogSource,
  ModumCatalogFile,
} from '../types/catalog';
import type { CountryCode, KnowledgeNode } from '../types/graph';

export const USER_CATALOG_STORAGE_KEY = 'modum:user-catalog:v1';
export const MODUM_CATALOG_URL = './data/modum-catalog.json';

export const PILOT_CORRIDOR_BOUNDS = {
  minLat: 42.2,
  maxLat: 55.2,
  minLon: -5.5,
  maxLon: 17.5,
} as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const VALID_KINDS = new Set<string>(['event', 'camp', 'shelter', 'hub']);
const VALID_CATEGORIES = new Set<string>([
  'brevet',
  'gravel',
  'mtb',
  'postfossil',
  'camp_bike',
  'alt_place',
]);
const VALID_COUNTRIES = new Set<string>(['DE', 'FR', 'CH', 'AT', 'IT']);
const VALID_SEASONALITIES = new Set<string>(['year_round', 'seasonal', 'unconfirmed']);
const VALID_SOURCES = new Set<string>(['curated', 'user']);

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,95}$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const CATEGORY_LABELS: Record<CatalogCategory, string> = {
  brevet: 'Brevet',
  gravel: 'Gravel',
  mtb: 'MTB',
  postfossil: 'Postfossil',
  camp_bike: 'Rad-Camping',
  alt_place: 'Alternativer Platz',
};

const SEASONALITY_LABELS: Record<CatalogSeasonality, string> = {
  year_round: 'Ganzjährig',
  seasonal: 'Saisonal',
  unconfirmed: 'Termin/Status unbestätigt',
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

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

function isValidHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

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

function formatDateRange(start?: string, end?: string): string | undefined {
  if (!start) return undefined;
  if (!end || end === start) return formatDateDe(start);
  return `${formatDateDe(start)} – ${formatDateDe(end)}`;
}

/**
 * Strict runtime Type-Guard mirroring `scripts/validate-catalog.mjs`.
 * Validates required fields, enums, pilot-corridor `[lat, lon]` bounds,
 * calendar dates (`endDate >= startDate`), and `http(s)` `sourceUrl`.
 */
export function isValidCatalogEntry(raw: unknown): raw is CatalogEntry {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const entry = raw as Record<string, unknown>;

  if (!isNonEmptyString(entry.id) || !ID_RE.test(entry.id)) return false;
  if (typeof entry.kind !== 'string' || !VALID_KINDS.has(entry.kind)) return false;
  if (typeof entry.category !== 'string' || !VALID_CATEGORIES.has(entry.category)) return false;
  if (typeof entry.country !== 'string' || !VALID_COUNTRIES.has(entry.country)) return false;

  if (!isNonEmptyString(entry.name)) return false;
  if (!isNonEmptyString(entry.railAccess)) return false;
  if (!isNonEmptyString(entry.bikeNotes)) return false;
  if (!isValidHttpUrl(entry.sourceUrl)) return false;
  if (!isValidIsoDate(entry.verifiedAt)) return false;

  if (
    !Array.isArray(entry.coords) ||
    entry.coords.length !== 2 ||
    typeof entry.coords[0] !== 'number' ||
    typeof entry.coords[1] !== 'number' ||
    !Number.isFinite(entry.coords[0]) ||
    !Number.isFinite(entry.coords[1])
  ) {
    return false;
  }
  const [lat, lon] = entry.coords;
  if (
    lat < PILOT_CORRIDOR_BOUNDS.minLat ||
    lat > PILOT_CORRIDOR_BOUNDS.maxLat ||
    lon < PILOT_CORRIDOR_BOUNDS.minLon ||
    lon > PILOT_CORRIDOR_BOUNDS.maxLon
  ) {
    return false;
  }

  if (entry.startDate !== undefined && !isValidIsoDate(entry.startDate)) return false;
  if (entry.endDate !== undefined) {
    if (!isValidIsoDate(entry.endDate)) return false;
    if (entry.startDate === undefined) return false;
    if (entry.endDate < entry.startDate) return false;
  }

  if (
    entry.seasonality !== undefined &&
    (typeof entry.seasonality !== 'string' || !VALID_SEASONALITIES.has(entry.seasonality))
  ) {
    return false;
  }

  if (
    entry.source !== undefined &&
    (typeof entry.source !== 'string' || !VALID_SOURCES.has(entry.source))
  ) {
    return false;
  }

  if (entry.seasonNote !== undefined && typeof entry.seasonNote !== 'string') return false;
  if (entry.nearestHubId !== undefined && typeof entry.nearestHubId !== 'string') return false;
  if (entry.regionLabel !== undefined && typeof entry.regionLabel !== 'string') return false;

  return true;
}

export function sanitizeCatalogEntries(
  rawList: unknown,
  forceSource?: CatalogSource
): { valid: CatalogEntry[]; dropped: number } {
  if (!Array.isArray(rawList)) {
    return { valid: [], dropped: 0 };
  }
  const valid: CatalogEntry[] = [];
  const seenIds = new Set<string>();
  let dropped = 0;

  for (const item of rawList) {
    if (!isValidCatalogEntry(item)) {
      dropped += 1;
      continue;
    }
    if (seenIds.has(item.id)) {
      dropped += 1;
      continue;
    }
    seenIds.add(item.id);
    valid.push({
      ...item,
      coords: [item.coords[0], item.coords[1]],
      source: forceSource ?? item.source ?? 'curated',
    });
  }

  return { valid, dropped };
}

/**
 * Merges curated catalog entries with locally stored user entries (`source: 'user'`).
 * Invalid items on either side are discarded. Valid user entries always survive
 * curated catalog updates (and override matching IDs).
 */
export function mergeCatalogWithUserEntries(
  curated: unknown,
  userEntries: unknown
): { entries: CatalogEntry[]; droppedCurated: number; droppedUser: number } {
  const cleanCurated = sanitizeCatalogEntries(curated, 'curated');
  const cleanUser = sanitizeCatalogEntries(userEntries, 'user');

  const mergedById = new Map<string, CatalogEntry>();
  for (const entry of cleanCurated.valid) {
    mergedById.set(entry.id, entry);
  }
  for (const entry of cleanUser.valid) {
    mergedById.set(entry.id, { ...entry, source: 'user' });
  }

  return {
    entries: Array.from(mergedById.values()),
    droppedCurated: cleanCurated.dropped,
    droppedUser: cleanUser.dropped,
  };
}

export function loadUserCatalogEntries(storage: StorageLike | null = getDefaultStorage()): CatalogEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(USER_CATALOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeCatalogEntries(parsed, 'user').valid;
  } catch {
    return [];
  }
}

export function saveUserCatalogEntries(
  entries: CatalogEntry[],
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage) return false;
  try {
    const { valid } = sanitizeCatalogEntries(entries, 'user');
    storage.setItem(USER_CATALOG_STORAGE_KEY, JSON.stringify(valid));
    return true;
  } catch {
    // QuotaExceededError or private browsing
    return false;
  }
}

export function clearUserCatalogEntries(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(USER_CATALOG_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function loadModumCatalog(): Promise<CatalogEntry[]> {
  try {
    const res = await fetch(MODUM_CATALOG_URL, { cache: 'no-cache' });
    if (!res.ok) return [];
    const data = (await res.json()) as Partial<ModumCatalogFile>;
    if (!data || typeof data !== 'object' || data.schemaVersion !== 1) return [];
    if (data.coordOrder !== undefined && data.coordOrder !== 'lat,lon') return [];
    return sanitizeCatalogEntries(data.entries, 'curated').valid;
  } catch {
    return [];
  }
}

function isCatalogLikeObject(item: unknown): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const rec = item as Record<string, unknown>;
  return 'kind' in rec && 'category' in rec && 'coords' in rec;
}

/**
 * Recognizes an imported catalog JSON (`{ schemaVersion: 1, entries: [...] }`
 * or an array of catalog-like objects) and sanitizes it as `source: 'user'`.
 * Returns `{ ok: false }` for non-catalog JSON so `modum-trip.json` imports stay intact.
 */
export function parseImportedCatalogJson(
  rawText: string
): { ok: true; entries: CatalogEntry[]; dropped: number } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Ungültige JSON-Syntax.' };
  }

  let candidateList: unknown[] | null = null;
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rec = parsed as Record<string, unknown>;
    if (rec.schemaVersion === 1 && Array.isArray(rec.entries)) {
      if (rec.coordOrder !== undefined && rec.coordOrder !== 'lat,lon') {
        return {
          ok: false,
          error: 'Katalog-Koordinatenreihenfolge muss "lat,lon" sein.',
        };
      }
      candidateList = rec.entries;
    }
  } else if (Array.isArray(parsed) && parsed.length > 0 && parsed.some(isCatalogLikeObject)) {
    candidateList = parsed;
  }

  if (!candidateList) {
    return { ok: false, error: 'Keine MODUM-Katalogdatei erkannt.' };
  }

  const { valid, dropped } = sanitizeCatalogEntries(candidateList, 'user');
  if (valid.length === 0) {
    return {
      ok: false,
      error: `Katalogdatei enthielt keine gültigen Einträge (${dropped} verworfen).`,
    };
  }

  return { ok: true, entries: valid, dropped };
}

function mapCatalogKindToNodeType(kind: CatalogKind): KnowledgeNode['type'] {
  if (kind === 'event') return 'event';
  if (kind === 'hub') return 'hub';
  return 'accommodation';
}

function shortLabel(name: string): string {
  return name.length > 24 ? `${name.slice(0, 22)}…` : name;
}

/**
 * Converts a validated `CatalogEntry` (`coords: [lat, lon]`) into a `KnowledgeNode`
 * (`coordinates: [lon, lat]` GeoJSON order for MapLibre / routing).
 */
export function catalogEntryToNode(entry: CatalogEntry): KnowledgeNode {
  const [lat, lon] = entry.coords;
  const categoryLabel = CATEGORY_LABELS[entry.category] || entry.category;
  const dateLabel =
    formatDateRange(entry.startDate, entry.endDate) ||
    (entry.seasonality === 'unconfirmed' ? 'Termin noch offen' : undefined);

  const communityNotes: string[] = [];
  if (entry.seasonality && entry.seasonality !== 'year_round') {
    const prefix = SEASONALITY_LABELS[entry.seasonality];
    communityNotes.push(entry.seasonNote ? `${prefix}: ${entry.seasonNote}` : prefix);
  } else if (entry.seasonNote) {
    communityNotes.push(entry.seasonNote);
  }
  if (entry.source === 'user') {
    communityNotes.push('Eigener Katalog-Eintrag (lokal gespeichert).');
  }

  return {
    id: entry.id,
    type: mapCatalogKindToNodeType(entry.kind),
    is_core_hub: entry.kind === 'hub',
    name: entry.name,
    short_name: shortLabel(entry.name),
    region_label: entry.regionLabel || `${categoryLabel} · ${entry.country}`,
    country: entry.country as CountryCode,
    coordinates: [lon, lat],
    elevation_m: 0,
    available_modes: ['rail', 'bus', 'bike', 'walk'],
    accessibility_notes: entry.bikeNotes,
    elevator_status: 'operational',
    elevator_notes: entry.railAccess,
    bike_transfer_rating: entry.kind === 'hub' ? 4.2 : 4.3,
    recommended_transfer_min: { walk: 0, bike: 0, accessible: 0 },
    bike_infrastructure: [
      categoryLabel,
      ...(entry.seasonality ? [SEASONALITY_LABELS[entry.seasonality]] : []),
    ],
    community_notes: communityNotes,
    last_verified_at: entry.verifiedAt,
    event_date: entry.startDate,
    event_date_label: dateLabel,
    event_url: entry.sourceUrl,
    event_category: categoryLabel,
    nearest_hub_id: entry.nearestHubId,
    placeholders: {
      community_feedback_count: 0,
      linked_accommodations: [],
      linked_events: [],
    },
  };
}
