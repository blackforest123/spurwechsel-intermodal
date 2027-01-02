import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PILOT_CORRIDOR_BOUNDS = {
  minLat: 42.2,
  maxLat: 55.2,
  minLon: -5.5,
  maxLon: 17.5,
};

const VALID_KINDS = new Set(['event', 'camp', 'shelter', 'hub']);
const CATEGORY_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/;
const VALID_COUNTRIES = new Set(['DE', 'FR', 'CH', 'AT', 'IT']);
const VALID_SEASONALITIES = new Set(['year_round', 'seasonal', 'unconfirmed']);
const VALID_SOURCES = new Set(['curated', 'user']);

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,95}$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidIsoDate(value) {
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

function isValidHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Validates parsed MODUM 2027 catalog JSON without external dependencies.
 * Expected schema: `{ schemaVersion: 1, exportedAt, corridor, coordOrder: "lat-lon", items: [...] }`.
 */
export function validateCatalogData(data) {
  const errors = [];
  const countsByKind = {};
  const countsByCountry = {};
  let needsCoordCheckCount = 0;

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      valid: false,
      errors: ['Katalog-Root muss ein JSON-Objekt sein.'],
      stats: { total: 0, countsByKind, countsByCountry, needsCoordCheckCount },
    };
  }

  if (data.schemaVersion !== 1) {
    errors.push(`schemaVersion muss 1 sein (gefunden: ${JSON.stringify(data.schemaVersion)}).`);
  }
  if (!isValidIsoDate(data.exportedAt)) {
    errors.push(`exportedAt muss ein gültiges YYYY-MM-DD-Datum sein (gefunden: ${JSON.stringify(data.exportedAt)}).`);
  }
  if (!isNonEmptyString(data.corridor)) {
    errors.push(`corridor muss ein nicht-leerer String sein (gefunden: ${JSON.stringify(data.corridor)}).`);
  }
  if (data.coordOrder !== 'lat-lon') {
    errors.push(`coordOrder muss "lat-lon" sein (gefunden: ${JSON.stringify(data.coordOrder)}).`);
  }
  if (!Array.isArray(data.items) || data.items.length === 0) {
    errors.push('items muss ein nicht-leeres Array sein.');
    return {
      valid: false,
      errors,
      stats: { total: 0, countsByKind, countsByCountry, needsCoordCheckCount },
    };
  }

  const seenIds = new Set();

  data.items.forEach((item, index) => {
    const prefix = `items[${index}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`${prefix}: Eintrag muss ein Objekt sein.`);
      return;
    }

    const label = isNonEmptyString(item.id) ? `${prefix} (${item.id})` : prefix;

    if (!isNonEmptyString(item.id) || !ID_RE.test(item.id)) {
      errors.push(`${label}: id fehlt oder enthält ungültige Zeichen (erlaubt: a-z, 0-9, -, _).`);
    } else if (seenIds.has(item.id)) {
      errors.push(`${label}: doppelte id "${item.id}".`);
    } else {
      seenIds.add(item.id);
    }

    if (!VALID_KINDS.has(item.kind)) {
      errors.push(`${label}: ungültiges kind "${item.kind}".`);
    } else {
      countsByKind[item.kind] = (countsByKind[item.kind] || 0) + 1;
    }

    if (typeof item.category !== 'string' || !CATEGORY_SLUG_RE.test(item.category)) {
      errors.push(`${label}: ungültige category "${item.category}" (erlaubt: 2–40 Zeichen, a-z, 0-9, -, _).`);
    }

    if (!VALID_COUNTRIES.has(item.country)) {
      errors.push(`${label}: ungültiges country "${item.country}".`);
    } else {
      countsByCountry[item.country] = (countsByCountry[item.country] || 0) + 1;
    }

    for (const field of ['name', 'railAccess', 'bikeNotes']) {
      if (!isNonEmptyString(item[field])) {
        errors.push(`${label}: Pflichtfeld "${field}" fehlt oder ist leer.`);
      }
    }

    if (
      !Array.isArray(item.coords) ||
      item.coords.length !== 2 ||
      typeof item.coords[0] !== 'number' ||
      typeof item.coords[1] !== 'number' ||
      !Number.isFinite(item.coords[0]) ||
      !Number.isFinite(item.coords[1])
    ) {
      errors.push(`${label}: coords muss ein [lat, lon]-Zahlenpaar sein.`);
    } else {
      const [lat, lon] = item.coords;
      if (
        lat < PILOT_CORRIDOR_BOUNDS.minLat ||
        lat > PILOT_CORRIDOR_BOUNDS.maxLat ||
        lon < PILOT_CORRIDOR_BOUNDS.minLon ||
        lon > PILOT_CORRIDOR_BOUNDS.maxLon
      ) {
        errors.push(
          `${label}: coords [${lat}, ${lon}] liegen außerhalb des Korridors ` +
            `(lat ${PILOT_CORRIDOR_BOUNDS.minLat}..${PILOT_CORRIDOR_BOUNDS.maxLat}, ` +
            `lon ${PILOT_CORRIDOR_BOUNDS.minLon}..${PILOT_CORRIDOR_BOUNDS.maxLon}). ` +
            `Wurde [lon, lat] vertauscht?`
        );
      }
    }

    if (!isValidIsoDate(item.verifiedAt)) {
      errors.push(`${label}: verifiedAt muss YYYY-MM-DD sein (gefunden: ${JSON.stringify(item.verifiedAt)}).`);
    }

    if (item.startDate !== undefined && !isValidIsoDate(item.startDate)) {
      errors.push(`${label}: startDate muss YYYY-MM-DD sein (gefunden: ${JSON.stringify(item.startDate)}).`);
    }

    if (item.endDate !== undefined) {
      if (!isValidIsoDate(item.endDate)) {
        errors.push(`${label}: endDate muss YYYY-MM-DD sein (gefunden: ${JSON.stringify(item.endDate)}).`);
      } else if (item.startDate === undefined) {
        errors.push(`${label}: endDate darf nicht ohne startDate gesetzt sein.`);
      } else if (isValidIsoDate(item.startDate) && item.endDate < item.startDate) {
        errors.push(`${label}: endDate (${item.endDate}) liegt vor startDate (${item.startDate}).`);
      }
    }

    if (!isValidHttpUrl(item.sourceUrl)) {
      errors.push(`${label}: sourceUrl muss eine gültige http(s)-URL sein (gefunden: ${JSON.stringify(item.sourceUrl)}).`);
    }

    if (item.seasonality !== undefined && !VALID_SEASONALITIES.has(item.seasonality)) {
      errors.push(`${label}: ungültige seasonality "${item.seasonality}".`);
    }

    if (item.source !== undefined && !VALID_SOURCES.has(item.source)) {
      errors.push(`${label}: ungültige source "${item.source}".`);
    }

    if (item.needsCoordCheck !== undefined && typeof item.needsCoordCheck !== 'boolean') {
      errors.push(`${label}: needsCoordCheck muss boolean sein.`);
    }
    if (item.hidden !== undefined && typeof item.hidden !== 'boolean') {
      errors.push(`${label}: hidden muss boolean sein.`);
    }
    if (
      item.needsCoordCheck === true ||
      (typeof item.bikeNotes === 'string' && item.bikeNotes.includes('needsCoordCheck: true'))
    ) {
      needsCoordCheckCount += 1;
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    stats: {
      total: data.items.length,
      countsByKind,
      countsByCountry,
      needsCoordCheckCount,
    },
  };
}

function runCli() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const defaultPath = path.resolve(scriptDir, '..', 'public', 'data', 'modum-catalog-2027.json');
  const targetPath = process.argv[2] ? path.resolve(process.cwd(), process.argv[2]) : defaultPath;

  let raw;
  try {
    raw = fs.readFileSync(targetPath, 'utf8');
  } catch (err) {
    console.error(`ERROR: Katalogdatei nicht lesbar (${targetPath}): ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`ERROR: Ungültige JSON-Syntax in ${targetPath}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  const result = validateCatalogData(parsed);
  if (!result.valid) {
    console.error(`ERROR: Katalog-Validierung fehlgeschlagen (${result.errors.length} Fehler in ${targetPath}):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const kindsSummary = Object.entries(result.stats.countsByKind)
    .map(([k, v]) => `${k}:${v}`)
    .join(', ');
  const countriesSummary = Object.entries(result.stats.countsByCountry)
    .map(([k, v]) => `${k}:${v}`)
    .join(', ');
  console.log(
    `OK: ${result.stats.total} Einträge validiert (${kindsSummary} | ${countriesSummary} | needsCoordCheck:${result.stats.needsCoordCheckCount}) – ${path.basename(targetPath)}`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli();
}
