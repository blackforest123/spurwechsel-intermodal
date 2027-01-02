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
const VALID_CATEGORIES = new Set([
  'brevet',
  'gravel',
  'mtb',
  'postfossil',
  'camp_bike',
  'alt_place',
]);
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
 * Validates parsed MODUM catalog JSON without external dependencies.
 * Returns `{ valid, errors, stats }`.
 */
export function validateCatalogData(data) {
  const errors = [];
  const countsByKind = {};
  const countsByCountry = {};

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      valid: false,
      errors: ['Katalog-Root muss ein JSON-Objekt sein.'],
      stats: { total: 0, countsByKind, countsByCountry },
    };
  }

  if (data.schemaVersion !== 1) {
    errors.push(`schemaVersion muss 1 sein (gefunden: ${JSON.stringify(data.schemaVersion)}).`);
  }
  if (data.coordOrder !== 'lat,lon') {
    errors.push(`coordOrder muss "lat,lon" sein (gefunden: ${JSON.stringify(data.coordOrder)}).`);
  }
  if (!isValidIsoDate(data.updatedAt)) {
    errors.push(`updatedAt muss ein gültiges YYYY-MM-DD-Datum sein (gefunden: ${JSON.stringify(data.updatedAt)}).`);
  }
  if (!Array.isArray(data.entries) || data.entries.length === 0) {
    errors.push('entries muss ein nicht-leeres Array sein.');
    return {
      valid: false,
      errors,
      stats: { total: 0, countsByKind, countsByCountry },
    };
  }

  const seenIds = new Set();

  data.entries.forEach((entry, index) => {
    const prefix = `entries[${index}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${prefix}: Eintrag muss ein Objekt sein.`);
      return;
    }

    const label = isNonEmptyString(entry.id) ? `${prefix} (${entry.id})` : prefix;

    if (!isNonEmptyString(entry.id) || !ID_RE.test(entry.id)) {
      errors.push(`${label}: id fehlt oder enthält ungültige Zeichen (erlaubt: a-z, 0-9, -, _).`);
    } else if (seenIds.has(entry.id)) {
      errors.push(`${label}: doppelte id "${entry.id}".`);
    } else {
      seenIds.add(entry.id);
    }

    if (!VALID_KINDS.has(entry.kind)) {
      errors.push(`${label}: ungültiges kind "${entry.kind}".`);
    } else {
      countsByKind[entry.kind] = (countsByKind[entry.kind] || 0) + 1;
    }

    if (!VALID_CATEGORIES.has(entry.category)) {
      errors.push(`${label}: ungültige category "${entry.category}".`);
    }

    if (!VALID_COUNTRIES.has(entry.country)) {
      errors.push(`${label}: ungültiges country "${entry.country}".`);
    } else {
      countsByCountry[entry.country] = (countsByCountry[entry.country] || 0) + 1;
    }

    for (const field of ['name', 'railAccess', 'bikeNotes']) {
      if (!isNonEmptyString(entry[field])) {
        errors.push(`${label}: Pflichtfeld "${field}" fehlt oder ist leer.`);
      }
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
          `${label}: coords [${lat}, ${lon}] liegen außerhalb des Pilot-Korridors ` +
            `(lat ${PILOT_CORRIDOR_BOUNDS.minLat}..${PILOT_CORRIDOR_BOUNDS.maxLat}, ` +
            `lon ${PILOT_CORRIDOR_BOUNDS.minLon}..${PILOT_CORRIDOR_BOUNDS.maxLon}). ` +
            `Wurde [lon, lat] vertauscht?`
        );
      }
    }

    if (!isValidIsoDate(entry.verifiedAt)) {
      errors.push(`${label}: verifiedAt muss YYYY-MM-DD sein (gefunden: ${JSON.stringify(entry.verifiedAt)}).`);
    }

    if (entry.startDate !== undefined && !isValidIsoDate(entry.startDate)) {
      errors.push(`${label}: startDate muss YYYY-MM-DD sein (gefunden: ${JSON.stringify(entry.startDate)}).`);
    }

    if (entry.endDate !== undefined) {
      if (!isValidIsoDate(entry.endDate)) {
        errors.push(`${label}: endDate muss YYYY-MM-DD sein (gefunden: ${JSON.stringify(entry.endDate)}).`);
      } else if (entry.startDate === undefined) {
        errors.push(`${label}: endDate darf nicht ohne startDate gesetzt sein.`);
      } else if (isValidIsoDate(entry.startDate) && entry.endDate < entry.startDate) {
        errors.push(`${label}: endDate (${entry.endDate}) liegt vor startDate (${entry.startDate}).`);
      }
    }

    if (!isValidHttpUrl(entry.sourceUrl)) {
      errors.push(`${label}: sourceUrl muss eine gültige http(s)-URL sein (gefunden: ${JSON.stringify(entry.sourceUrl)}).`);
    }

    if (entry.seasonality !== undefined && !VALID_SEASONALITIES.has(entry.seasonality)) {
      errors.push(`${label}: ungültige seasonality "${entry.seasonality}".`);
    }

    if (entry.source !== undefined && !VALID_SOURCES.has(entry.source)) {
      errors.push(`${label}: ungültige source "${entry.source}".`);
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    stats: {
      total: data.entries.length,
      countsByKind,
      countsByCountry,
    },
  };
}

function runCli() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const defaultPath = path.resolve(scriptDir, '..', 'public', 'data', 'modum-catalog.json');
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
    `OK: ${result.stats.total} Einträge validiert (${kindsSummary} | ${countriesSummary}) – ${path.basename(targetPath)}`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli();
}
