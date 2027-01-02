import type {
  CatalogCategoryDef,
  CatalogEntry,
  CatalogKind,
  CatalogSeasonality,
  CatalogSource,
  ModumCatalogFile,
} from '../types/catalog';
import type { CountryCode, KnowledgeNode } from '../types/graph';

export const USER_CATALOG_STORAGE_KEY = 'modum:user-catalog:v1';
export const MODUM_CATALOG_URL = './data/modum-catalog-2027.json';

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

export type CatalogImportResult =
  | {
      ok: true;
      isCatalog: true;
      entries: CatalogEntry[];
      dropped: number;
      errors: string[];
    }
  | {
      ok: false;
      isCatalog: boolean;
      error: string;
      errors: string[];
    };

export const CATEGORY_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/;

export const BUILT_IN_CATALOG_CATEGORIES: readonly CatalogCategoryDef[] = [
  { id: 'brevet', label: 'Brevet', builtIn: true },
  { id: 'gravel', label: 'Gravel', builtIn: true },
  { id: 'mtb', label: 'MTB', builtIn: true },
  { id: 'postfossil', label: 'Postfossil', builtIn: true },
  { id: 'camp_bike', label: 'Rad-Camping', builtIn: true },
  { id: 'alt_place', label: 'Alternativer Platz', builtIn: true },
];

const BUILT_IN_CATEGORY_MAP = new Map<string, CatalogCategoryDef>(
  BUILT_IN_CATALOG_CATEGORIES.map((c) => [c.id, c])
);

const VALID_KINDS = new Set<string>(['event', 'camp', 'shelter', 'hub']);
const VALID_COUNTRIES = new Set<string>(['DE', 'FR', 'CH', 'AT', 'IT']);
const VALID_SEASONALITIES = new Set<string>(['year_round', 'seasonal', 'unconfirmed']);
const VALID_SOURCES = new Set<string>(['curated', 'user']);

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,95}$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const SEASONALITY_LABELS: Record<CatalogSeasonality, string> = {
  year_round: 'Ganzjährig',
  seasonal: 'Saisonal',
  unconfirmed: 'Termin/Status unbestätigt',
};

export function slugifyCategoryId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 40);
}

export function isValidCatalogCategoryDef(raw: unknown): raw is CatalogCategoryDef {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !CATEGORY_SLUG_RE.test(obj.id)) return false;
  if (typeof obj.label !== 'string') return false;
  const trimmed = obj.label.trim();
  if (trimmed.length < 1 || trimmed.length > 80) return false;
  return true;
}

export function mergeCatalogCategories(liveCustom: unknown): CatalogCategoryDef[] {
  const byId = new Map<string, CatalogCategoryDef>();
  for (const def of BUILT_IN_CATALOG_CATEGORIES) {
    byId.set(def.id, { ...def });
  }
  const extra: CatalogCategoryDef[] = [];
  if (Array.isArray(liveCustom)) {
    const seenExtra = new Set<string>();
    for (const raw of liveCustom) {
      if (!isValidCatalogCategoryDef(raw)) continue;
      const label = raw.label.trim();
      if (byId.has(raw.id)) {
        byId.set(raw.id, {
          id: raw.id,
          label,
          builtIn: true,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
        });
      } else if (!seenExtra.has(raw.id)) {
        seenExtra.add(raw.id);
        extra.push({
          id: raw.id,
          label,
          builtIn: false,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
        });
      }
    }
  }
  extra.sort((a, b) => a.label.localeCompare(b.label, 'de'));
  return [...Array.from(byId.values()), ...extra];
}

export function getCategoryLabel(
  categoryId: string,
  categories?: readonly CatalogCategoryDef[]
): string {
  if (categories) {
    const hit = categories.find((c) => c.id === categoryId);
    if (hit) return hit.label;
  }
  const builtIn = BUILT_IN_CATEGORY_MAP.get(categoryId);
  if (builtIn) return builtIn.label;
  const pretty = categoryId.replace(/[_-]+/g, ' ').trim();
  return pretty ? pretty.charAt(0).toUpperCase() + pretty.slice(1) : categoryId;
}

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
 * Detailed validator returning human-readable German errors for each violated constraint.
 * Mirrors `scripts/validate-catalog.mjs`.
 */
export function validateCatalogEntryDetailed(
  raw: unknown,
  labelPrefix = 'Eintrag'
): { valid: true; entry: CatalogEntry } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: [`${labelPrefix}: muss ein JSON-Objekt sein.`] };
  }
  const entry = raw as Record<string, unknown>;
  const label = isNonEmptyString(entry.id) ? `${labelPrefix} (${entry.id})` : labelPrefix;

  if (!isNonEmptyString(entry.id) || !ID_RE.test(entry.id)) {
    errors.push(`${label}: id fehlt oder ist ungültig (erlaubt: a-z, 0-9, -, _).`);
  }
  if (typeof entry.kind !== 'string' || !VALID_KINDS.has(entry.kind)) {
    errors.push(`${label}: ungültiges kind (${String(entry.kind)}).`);
  }
  if (typeof entry.category !== 'string' || !CATEGORY_SLUG_RE.test(entry.category)) {
    errors.push(
      `${label}: ungültige category (${String(entry.category)}) – erlaubt: 2–40 Zeichen (a-z, 0-9, -, _).`
    );
  }
  if (typeof entry.country !== 'string' || !VALID_COUNTRIES.has(entry.country)) {
    errors.push(`${label}: ungültiges country (${String(entry.country)}).`);
  }
  for (const field of ['name', 'railAccess', 'bikeNotes'] as const) {
    if (!isNonEmptyString(entry[field])) {
      errors.push(`${label}: Pflichtfeld "${field}" fehlt oder ist leer.`);
    }
  }
  if (!isValidHttpUrl(entry.sourceUrl)) {
    errors.push(`${label}: sourceUrl muss eine gültige http(s)-URL sein.`);
  }
  if (!isValidIsoDate(entry.verifiedAt)) {
    errors.push(`${label}: verifiedAt muss YYYY-MM-DD sein.`);
  }

  if (
    !Array.isArray(entry.coords) ||
    entry.coords.length !== 2 ||
    typeof entry.coords[0] !== 'number' ||
    typeof entry.coords[1] !== 'number' ||
    !Number.isFinite(entry.coords[0]) ||
    !Number.isFinite(entry.coords[1])
  ) {
    errors.push(`${label}: coords muss ein [lat, lon]-Zahlenpaar sein.`);
  } else {
    const [lat, lon] = entry.coords;
    if (
      lat < PILOT_CORRIDOR_BOUNDS.minLat ||
      lat > PILOT_CORRIDOR_BOUNDS.maxLat ||
      lon < PILOT_CORRIDOR_BOUNDS.minLon ||
      lon > PILOT_CORRIDOR_BOUNDS.maxLon
    ) {
      errors.push(
        `${label}: coords [${lat}, ${lon}] außerhalb des Korridors ` +
          `(${PILOT_CORRIDOR_BOUNDS.minLat}..${PILOT_CORRIDOR_BOUNDS.maxLat}, ` +
          `${PILOT_CORRIDOR_BOUNDS.minLon}..${PILOT_CORRIDOR_BOUNDS.maxLon}) – evtl. [lon, lat] vertauscht?`
      );
    }
  }

  if (entry.startDate !== undefined && !isValidIsoDate(entry.startDate)) {
    errors.push(`${label}: startDate muss YYYY-MM-DD sein.`);
  }
  if (entry.endDate !== undefined) {
    if (!isValidIsoDate(entry.endDate)) {
      errors.push(`${label}: endDate muss YYYY-MM-DD sein.`);
    } else if (entry.startDate === undefined) {
      errors.push(`${label}: endDate darf nicht ohne startDate gesetzt sein.`);
    } else if (isValidIsoDate(entry.startDate) && entry.endDate < entry.startDate) {
      errors.push(`${label}: endDate (${entry.endDate}) liegt vor startDate (${entry.startDate}).`);
    }
  }

  if (
    entry.seasonality !== undefined &&
    (typeof entry.seasonality !== 'string' || !VALID_SEASONALITIES.has(entry.seasonality))
  ) {
    errors.push(`${label}: ungültige seasonality (${String(entry.seasonality)}).`);
  }
  if (
    entry.source !== undefined &&
    (typeof entry.source !== 'string' || !VALID_SOURCES.has(entry.source))
  ) {
    errors.push(`${label}: ungültige source (${String(entry.source)}).`);
  }
  if (entry.seasonNote !== undefined && typeof entry.seasonNote !== 'string') {
    errors.push(`${label}: seasonNote muss ein String sein.`);
  }
  if (entry.nearestHubId !== undefined && typeof entry.nearestHubId !== 'string') {
    errors.push(`${label}: nearestHubId muss ein String sein.`);
  }
  if (entry.regionLabel !== undefined && typeof entry.regionLabel !== 'string') {
    errors.push(`${label}: regionLabel muss ein String sein.`);
  }
  if (entry.needsCoordCheck !== undefined && typeof entry.needsCoordCheck !== 'boolean') {
    errors.push(`${label}: needsCoordCheck muss boolean sein.`);
  }
  if (entry.hidden !== undefined && typeof entry.hidden !== 'boolean') {
    errors.push(`${label}: hidden muss boolean sein.`);
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true, entry: raw as CatalogEntry };
}

/**
 * Strict runtime Type-Guard mirroring `scripts/validate-catalog.mjs`.
 */
export function isValidCatalogEntry(raw: unknown): raw is CatalogEntry {
  return validateCatalogEntryDetailed(raw).valid;
}

export function sanitizeCatalogEntries(
  rawList: unknown,
  forceSource?: CatalogSource
): { valid: CatalogEntry[]; dropped: number; errors: string[] } {
  if (!Array.isArray(rawList)) {
    return { valid: [], dropped: 0, errors: ['Katalogliste ist kein Array.'] };
  }
  const valid: CatalogEntry[] = [];
  const seenIds = new Set<string>();
  const errors: string[] = [];
  let dropped = 0;

  rawList.forEach((item, index) => {
    const check = validateCatalogEntryDetailed(item, `items[${index}]`);
    if (!check.valid) {
      dropped += 1;
      errors.push(...check.errors);
      return;
    }
    if (seenIds.has(check.entry.id)) {
      dropped += 1;
      errors.push(`items[${index}] (${check.entry.id}): doppelte id "${check.entry.id}".`);
      return;
    }
    seenIds.add(check.entry.id);
    valid.push({
      ...check.entry,
      coords: [check.entry.coords[0], check.entry.coords[1]],
      source: forceSource ?? check.entry.source ?? 'curated',
    });
  });

  return { valid, dropped, errors };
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
    const data = (await res.json()) as Partial<ModumCatalogFile> & { entries?: unknown };
    if (!data || typeof data !== 'object' || data.schemaVersion !== 1) return [];
    if (
      data.coordOrder !== undefined &&
      data.coordOrder !== 'lat-lon' &&
      (data.coordOrder as string) !== 'lat,lon'
    ) {
      return [];
    }
    const list = Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.entries)
        ? data.entries
        : null;
    if (!list) return [];
    return sanitizeCatalogEntries(list, 'curated').valid;
  } catch {
    return [];
  }
}

function isCatalogLikeObject(item: unknown): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const rec = item as Record<string, unknown>;
  return 'kind' in rec || 'category' in rec || 'coords' in rec;
}

/**
 * Recognizes and validates an imported MODUM catalog JSON (`items[]`, legacy `entries[]`,
 * or an array of catalog-like objects) as `source: 'user'`.
 * Returns `isCatalog: true` with explicit German error messages when a catalog file fails
 * validation (never silent), and `isCatalog: false` for non-catalog JSON like `modum-trip.json`.
 */
export function parseImportedCatalogJson(
  rawText: string,
  fileName?: string
): CatalogImportResult {
  const looksLikeCatalogName = typeof fileName === 'string' && /catalog/i.test(fileName);

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Syntaxfehler';
    return {
      ok: false,
      isCatalog: looksLikeCatalogName,
      error: `Katalog-Import fehlgeschlagen: Ungültige JSON-Syntax (${detail}).`,
      errors: [detail],
    };
  }

  let candidateList: unknown[] | null = null;
  let isCatalog = looksLikeCatalogName;

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rec = parsed as Record<string, unknown>;
    if (rec.format === 'modum-trip') {
      return {
        ok: false,
        isCatalog: false,
        error: 'Keine MODUM-Katalogdatei erkannt.',
        errors: [],
      };
    }

    const hasCatalogKeys =
      'items' in rec || 'entries' in rec || 'corridor' in rec || 'coordOrder' in rec;
    if (hasCatalogKeys) {
      isCatalog = true;
      if (rec.schemaVersion !== undefined && rec.schemaVersion !== 1) {
        const msg = `Katalog-Import fehlgeschlagen: schemaVersion muss 1 sein (gefunden: ${JSON.stringify(rec.schemaVersion)}).`;
        return { ok: false, isCatalog: true, error: msg, errors: [msg] };
      }
      if (
        rec.coordOrder !== undefined &&
        rec.coordOrder !== 'lat-lon' &&
        rec.coordOrder !== 'lat,lon'
      ) {
        const msg = `Katalog-Import fehlgeschlagen: coordOrder muss "lat-lon" sein (gefunden: ${JSON.stringify(rec.coordOrder)}).`;
        return { ok: false, isCatalog: true, error: msg, errors: [msg] };
      }
      if (Array.isArray(rec.items)) {
        candidateList = rec.items;
      } else if (Array.isArray(rec.entries)) {
        candidateList = rec.entries;
      } else {
        const msg = 'Katalog-Import fehlgeschlagen: "items" muss ein Array sein.';
        return { ok: false, isCatalog: true, error: msg, errors: [msg] };
      }
    } else if (looksLikeCatalogName) {
      const msg = 'Katalog-Import fehlgeschlagen: Erwartetes Feld "items" fehlt.';
      return { ok: false, isCatalog: true, error: msg, errors: [msg] };
    }
  } else if (Array.isArray(parsed) && (looksLikeCatalogName || parsed.some(isCatalogLikeObject))) {
    isCatalog = true;
    candidateList = parsed;
  }

  if (!isCatalog || !candidateList) {
    return {
      ok: false,
      isCatalog: false,
      error: 'Keine MODUM-Katalogdatei erkannt.',
      errors: [],
    };
  }

  const { valid, dropped, errors } = sanitizeCatalogEntries(candidateList, 'user');
  if (valid.length === 0) {
    const sample = errors.slice(0, 2).join(' | ');
    const error = sample
      ? `Katalog-Import fehlgeschlagen (0 gültig, ${dropped} verworfen): ${sample}`
      : `Katalog-Import fehlgeschlagen: Keine gültigen Einträge enthalten (${dropped} verworfen).`;
    return { ok: false, isCatalog: true, error, errors };
  }

  return { ok: true, isCatalog: true, entries: valid, dropped, errors };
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
export function catalogEntryToNode(
  entry: CatalogEntry,
  categoryLabels?: ReadonlyMap<string, string>
): KnowledgeNode {
  const [lat, lon] = entry.coords;
  const categoryLabel = categoryLabels?.get(entry.category) || getCategoryLabel(entry.category);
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
  if (entry.needsCoordCheck || entry.bikeNotes.includes('needsCoordCheck: true')) {
    communityNotes.push('Koordinaten noch nicht vor Ort verifiziert (needsCoordCheck).');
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
