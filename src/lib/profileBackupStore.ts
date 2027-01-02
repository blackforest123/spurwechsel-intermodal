import type {
  AssistLevel,
  BikeSharePreference,
  BikeSurfaceProfile,
  CountryCode,
  FitnessLevel,
  KnowledgeNode,
  NodeComment,
  PersonalProfile,
  TravelProfile,
  VehicleType,
} from '../types/graph';
import type { EventInput } from './customEventStore';
import { inferCountryFromCoords } from './freeRouting';
import {
  ASSIST_SPECS,
  BIKE_SHARE_SPECS,
  FITNESS_SPECS,
  VEHICLE_SPECS,
} from './personalProfile';
import type { QuickTrip } from './quickTripsStore';
import type { RouteRatingValue } from './routeRatingsStore';

export const FAVORITE_PLACES_STORAGE_KEY = 'modum_favorite_places_v1';

const VALID_COUNTRIES = new Set<CountryCode>(['DE', 'FR', 'CH', 'AT', 'IT']);
const VALID_BIKE_SURFACES = new Set<BikeSurfaceProfile>([
  'trekking',
  'gravel',
  'fastbike',
  'safety',
]);
const VALID_TRAVEL_PROFILES = new Set<TravelProfile>(['bike', 'walk', 'accessible']);

export interface FavoritePlace {
  id: string;
  name: string;
  shortName?: string;
  coordinates: [number, number]; // [lng, lat]
  country: CountryCode;
  tag?: string;
  notes?: string;
}

export interface ProfilePreferencesBackup {
  regionalOnly?: boolean;
  railLayer?: boolean;
  bikeLayer?: boolean;
  bikeSurfaceProfile?: BikeSurfaceProfile;
  profile?: TravelProfile;
}

export interface ModumProfileBundle {
  schemaVersion: 1;
  exportedAt: string;
  personalProfile?: Partial<PersonalProfile>;
  preferences?: ProfilePreferencesBackup;
  favoritePlaces?: FavoritePlace[];
  quickTrips?: QuickTrip[];
  routeRatings?: Record<string, RouteRatingValue>;
  customEvents?: EventInput[];
  comments?: NodeComment[];
}

function slugifyId(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 48) || `fav-${Date.now()}`
  );
}

function isValidCoordPair(val: unknown): val is [number, number] {
  if (!Array.isArray(val) || val.length !== 2) return false;
  const [lng, lat] = val;
  return (
    typeof lng === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

function isValidCountry(val: unknown): val is CountryCode {
  return typeof val === 'string' && VALID_COUNTRIES.has(val as CountryCode);
}

function sanitizeFavoritePlace(raw: unknown): FavoritePlace | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name || !isValidCoordPair(obj.coordinates)) return null;

  const [lng, lat] = obj.coordinates;
  const country = isValidCountry(obj.country)
    ? obj.country
    : inferCountryFromCoords(lng, lat);
  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim()
      : `fav-${slugifyId(name)}`;
  const shortName =
    typeof obj.shortName === 'string' && obj.shortName.trim()
      ? obj.shortName.trim()
      : undefined;
  const tag =
    typeof obj.tag === 'string' && obj.tag.trim() ? obj.tag.trim() : undefined;
  const notes =
    typeof obj.notes === 'string' && obj.notes.trim() ? obj.notes.trim() : undefined;

  return {
    id,
    name,
    shortName,
    coordinates: [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
    country,
    tag,
    notes,
  };
}

function sanitizePersonalProfilePatch(raw: unknown): Partial<PersonalProfile> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const patch: Partial<PersonalProfile> = {};

  if (typeof obj.vehicleType === 'string' && obj.vehicleType in VEHICLE_SPECS) {
    patch.vehicleType = obj.vehicleType as VehicleType;
  }
  if (typeof obj.fitnessLevel === 'string' && obj.fitnessLevel in FITNESS_SPECS) {
    patch.fitnessLevel = obj.fitnessLevel as FitnessLevel;
  }
  if (
    typeof obj.bikeSharePreference === 'string' &&
    obj.bikeSharePreference in BIKE_SHARE_SPECS
  ) {
    patch.bikeSharePreference = obj.bikeSharePreference as BikeSharePreference;
  }
  if (typeof obj.assistMode === 'string' && obj.assistMode in ASSIST_SPECS) {
    patch.assistMode = obj.assistMode as AssistLevel;
  }
  if (typeof obj.isElectric === 'boolean') patch.isElectric = obj.isElectric;
  if (typeof obj.dualBattery === 'boolean') patch.dualBattery = obj.dualBattery;

  const numBounds: Array<[keyof PersonalProfile, number, number]> = [
    ['humanPowerW', 30, 500],
    ['riderWeightKg', 30, 200],
    ['bikeWeightKg', 5, 100],
    ['luggageWeightKg', 0, 120],
    ['batteryWh', 100, 3000],
    ['startSocPct', 5, 100],
    ['reserveSocPct', 0, 80],
    ['chargerAmps', 1, 20],
    ['tempC', -25, 45],
  ];

  for (const [key, min, max] of numBounds) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      (patch as Record<string, unknown>)[key] = Math.min(max, Math.max(min, val));
    }
  }

  return Object.keys(patch).length > 0 ? patch : undefined;
}

function sanitizePreferences(raw: unknown): ProfilePreferencesBackup | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const prefs: ProfilePreferencesBackup = {};

  if (typeof obj.regionalOnly === 'boolean') prefs.regionalOnly = obj.regionalOnly;
  if (typeof obj.railLayer === 'boolean') prefs.railLayer = obj.railLayer;
  if (typeof obj.bikeLayer === 'boolean') prefs.bikeLayer = obj.bikeLayer;
  if (
    typeof obj.bikeSurfaceProfile === 'string' &&
    VALID_BIKE_SURFACES.has(obj.bikeSurfaceProfile as BikeSurfaceProfile)
  ) {
    prefs.bikeSurfaceProfile = obj.bikeSurfaceProfile as BikeSurfaceProfile;
  }
  if (
    typeof obj.profile === 'string' &&
    VALID_TRAVEL_PROFILES.has(obj.profile as TravelProfile)
  ) {
    prefs.profile = obj.profile as TravelProfile;
  }

  return Object.keys(prefs).length > 0 ? prefs : undefined;
}

function sanitizeQuickTrip(raw: unknown): QuickTrip | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.label !== 'string' || !obj.label.trim()) return null;
  const from = obj.from as Record<string, unknown> | undefined;
  const to = obj.to as Record<string, unknown> | undefined;
  if (!from || !to || !isValidCoordPair(from.coordinates) || !isValidCoordPair(to.coordinates)) {
    return null;
  }
  const travelProfile: TravelProfile =
    typeof obj.profile === 'string' &&
    VALID_TRAVEL_PROFILES.has(obj.profile as TravelProfile)
      ? (obj.profile as TravelProfile)
      : 'bike';

  return {
    id: obj.id.trim(),
    label: obj.label.trim(),
    from: {
      kind: from.kind === 'node' ? 'node' : 'custom',
      id: typeof from.id === 'string' && from.id.trim() ? from.id.trim() : slugifyId(String(from.name || 'start')),
      name: typeof from.name === 'string' && from.name.trim() ? from.name.trim() : 'Start',
      shortName:
        typeof from.shortName === 'string' && from.shortName.trim()
          ? from.shortName.trim()
          : typeof from.name === 'string' && from.name.trim()
            ? from.name.trim()
            : 'Start',
      subtitle: typeof from.subtitle === 'string' ? from.subtitle : '',
      country: isValidCountry(from.country)
        ? from.country
        : inferCountryFromCoords(from.coordinates[0], from.coordinates[1]),
      coordinates: [from.coordinates[0], from.coordinates[1]],
    },
    to: {
      kind: to.kind === 'node' ? 'node' : 'custom',
      id: typeof to.id === 'string' && to.id.trim() ? to.id.trim() : slugifyId(String(to.name || 'ziel')),
      name: typeof to.name === 'string' && to.name.trim() ? to.name.trim() : 'Ziel',
      shortName:
        typeof to.shortName === 'string' && to.shortName.trim()
          ? to.shortName.trim()
          : typeof to.name === 'string' && to.name.trim()
            ? to.name.trim()
            : 'Ziel',
      subtitle: typeof to.subtitle === 'string' ? to.subtitle : '',
      country: isValidCountry(to.country)
        ? to.country
        : inferCountryFromCoords(to.coordinates[0], to.coordinates[1]),
      coordinates: [to.coordinates[0], to.coordinates[1]],
    },
    profile: travelProfile,
  };
}

function sanitizeEventInput(raw: unknown): EventInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  if (typeof obj.date !== 'string' || !obj.date.trim()) return null;
  if (!isValidCoordPair(obj.coordinates)) return null;
  const [lng, lat] = obj.coordinates;
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : undefined,
    name: obj.name.trim(),
    date: obj.date.trim(),
    category: typeof obj.category === 'string' ? obj.category.trim() : undefined,
    url: typeof obj.url === 'string' ? obj.url.trim() : undefined,
    notes: typeof obj.notes === 'string' ? obj.notes.trim() : undefined,
    coordinates: [lng, lat],
    country: isValidCountry(obj.country) ? obj.country : inferCountryFromCoords(lng, lat),
    region_label: typeof obj.region_label === 'string' ? obj.region_label.trim() : undefined,
  };
}

function sanitizeComment(raw: unknown): NodeComment | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.targetId !== 'string' || !obj.targetId.trim()) return null;
  if (typeof obj.targetName !== 'string' || !obj.targetName.trim()) return null;
  if (typeof obj.text !== 'string') return null;
  if (!isValidCoordPair(obj.targetCoordinates)) return null;
  const validCategories = new Set(['accessibility', 'bike', 'transfer', 'tip']);
  const category =
    typeof obj.category === 'string' && validCategories.has(obj.category)
      ? (obj.category as NodeComment['category'])
      : 'tip';
  const targetType: NodeComment['targetType'] =
    obj.targetType === 'hub' ||
    obj.targetType === 'region' ||
    obj.targetType === 'poi' ||
    obj.targetType === 'custom_destination'
      ? obj.targetType
      : 'custom_destination';

  return {
    id: obj.id.trim(),
    targetId: obj.targetId.trim(),
    targetType,
    targetName: obj.targetName.trim(),
    targetCoordinates: [obj.targetCoordinates[0], obj.targetCoordinates[1]],
    targetCountry: isValidCountry(obj.targetCountry)
      ? obj.targetCountry
      : inferCountryFromCoords(obj.targetCoordinates[0], obj.targetCoordinates[1]),
    category,
    rating: typeof obj.rating === 'number' && Number.isFinite(obj.rating) ? obj.rating : undefined,
    tags: Array.isArray(obj.tags)
      ? obj.tags.filter((t): t is string => typeof t === 'string')
      : [],
    text: obj.text,
    authorLabel:
      typeof obj.authorLabel === 'string' && obj.authorLabel.trim()
        ? obj.authorLabel.trim()
        : 'Anonym',
    createdAt:
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt.trim()
        : new Date().toISOString(),
    storage: 'local_prototype',
  };
}

export function loadFavoritePlaces(): FavoritePlace[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FAVORITE_PLACES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeFavoritePlace)
      .filter((p): p is FavoritePlace => p !== null);
  } catch {
    return [];
  }
}

export function saveFavoritePlaces(places: FavoritePlace[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FAVORITE_PLACES_STORAGE_KEY, JSON.stringify(places));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function favoritePlaceToNode(place: FavoritePlace): KnowledgeNode {
  return {
    id: place.id,
    type: 'custom_destination',
    is_core_hub: false,
    name: place.name,
    short_name: place.shortName || place.name,
    region_label: place.tag ? `★ ${place.tag}` : '★ Lieblingsort',
    country: place.country,
    coordinates: place.coordinates,
    elevation_m: 300,
    available_modes: ['bike', 'walk'],
    accessibility_notes: place.notes || 'Gespeicherter Lieblingsort aus deinem Profil.',
    elevator_status: 'step_free',
    elevator_notes: 'Favorit für schnellen Start- oder Ziel-Zugriff.',
    bike_transfer_rating: 4.8,
    recommended_transfer_min: { walk: 3, bike: 5, accessible: 5 },
    bike_infrastructure: place.notes ? [place.notes] : ['Gespeicherter Lieblingsort'],
    community_notes: [],
    last_verified_at: new Date().toISOString().slice(0, 10),
    placeholders: {
      community_feedback_count: 0,
      linked_accommodations: [],
      linked_events: [],
    },
  };
}

export function buildProfileBackup(params: {
  personalProfile: PersonalProfile;
  preferences?: ProfilePreferencesBackup;
  favoritePlaces: FavoritePlace[];
  quickTrips: QuickTrip[];
  routeRatings: Record<string, RouteRatingValue>;
  customEvents: EventInput[];
  comments: NodeComment[];
}): ModumProfileBundle {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    personalProfile: params.personalProfile,
    preferences: params.preferences,
    favoritePlaces: params.favoritePlaces,
    quickTrips: params.quickTrips,
    routeRatings: params.routeRatings,
    customEvents: params.customEvents,
    comments: params.comments,
  };
}

export function buildTemplateProfileBackup(): ModumProfileBundle {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    personalProfile: {
      vehicleType: 'standard_bike',
      isElectric: false,
      fitnessLevel: 'moderat',
      bikeSharePreference: 'balanced',
      humanPowerW: 145,
      riderWeightKg: 75,
      bikeWeightKg: 14,
      luggageWeightKg: 6,
      batteryWh: 500,
      dualBattery: false,
      startSocPct: 100,
      reserveSocPct: 15,
      assistMode: 'tour',
      chargerAmps: 4,
      tempC: 15,
    },
    preferences: {
      regionalOnly: false,
      railLayer: true,
      bikeLayer: false,
      bikeSurfaceProfile: 'trekking',
      profile: 'bike',
    },
    favoritePlaces: [
      {
        id: 'fav-freiburg-hbf',
        name: 'Freiburg (Breisgau) Hbf',
        shortName: 'Freiburg Hbf',
        coordinates: [7.8414, 47.9977],
        country: 'DE',
        tag: 'Start',
        notes: 'Beispiel-Lieblingsort – frei bearbeitbar.',
      },
      {
        id: 'fav-titisee',
        name: 'Titisee Bahnhof',
        shortName: 'Titisee',
        coordinates: [8.1518, 47.9016],
        country: 'DE',
        tag: 'Tour-Ziel',
        notes: 'Guter Einstieg in den Hochschwarzwald.',
      },
    ],
    quickTrips: [],
    routeRatings: {},
    customEvents: [],
    comments: [],
  };
}

export function parseProfileBackupJson(
  rawText: string
): { ok: true; bundle: ModumProfileBundle; summary: string[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: 'Ungültiges JSON-Format. Bitte Syntax prüfen (z. B. fehlendes Komma oder Anführungszeichen).',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Die JSON-Datei muss ein Objekt ({ ... }) enthalten.',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const bundle: ModumProfileBundle = {
    schemaVersion: 1,
    exportedAt:
      typeof obj.exportedAt === 'string' && obj.exportedAt.trim()
        ? obj.exportedAt.trim()
        : new Date().toISOString(),
  };
  const summary: string[] = [];

  const personalProfile = sanitizePersonalProfilePatch(obj.personalProfile);
  if (personalProfile) {
    bundle.personalProfile = personalProfile;
    summary.push('Fahrerprofil');
  }

  const preferences = sanitizePreferences(obj.preferences);
  if (preferences) {
    bundle.preferences = preferences;
    summary.push('Präferenzen');
  }

  if (Array.isArray(obj.favoritePlaces)) {
    const favorites = obj.favoritePlaces
      .map(sanitizeFavoritePlace)
      .filter((p): p is FavoritePlace => p !== null);
    if (favorites.length > 0) {
      bundle.favoritePlaces = favorites;
      summary.push(
        favorites.length === 1 ? '1 Lieblingsort' : `${favorites.length} Lieblingsorte`
      );
    }
  }

  if (Array.isArray(obj.quickTrips)) {
    const trips = obj.quickTrips
      .map(sanitizeQuickTrip)
      .filter((t): t is QuickTrip => t !== null);
    if (trips.length > 0) {
      bundle.quickTrips = trips;
      summary.push(trips.length === 1 ? '1 Schnelltour' : `${trips.length} Schnelltouren`);
    }
  }

  if (obj.routeRatings && typeof obj.routeRatings === 'object' && !Array.isArray(obj.routeRatings)) {
    const ratings: Record<string, RouteRatingValue> = {};
    for (const [k, v] of Object.entries(obj.routeRatings as Record<string, unknown>)) {
      if ((v === 'up' || v === 'down') && k.trim()) {
        ratings[k] = v;
      }
    }
    const count = Object.keys(ratings).length;
    if (count > 0) {
      bundle.routeRatings = ratings;
      summary.push(count === 1 ? '1 Bewertung' : `${count} Bewertungen`);
    }
  }

  if (Array.isArray(obj.customEvents)) {
    const events = obj.customEvents
      .map(sanitizeEventInput)
      .filter((e): e is EventInput => e !== null);
    if (events.length > 0) {
      bundle.customEvents = events;
      summary.push(events.length === 1 ? '1 Event' : `${events.length} Events`);
    }
  }

  if (Array.isArray(obj.comments)) {
    const comments = obj.comments
      .map(sanitizeComment)
      .filter((c): c is NodeComment => c !== null);
    if (comments.length > 0) {
      bundle.comments = comments;
      summary.push(comments.length === 1 ? '1 Notiz' : `${comments.length} Notizen`);
    }
  }

  if (summary.length === 0) {
    return {
      ok: false,
      error:
        'Keine gültigen Profildaten gefunden (erwartet z. B. personalProfile, preferences oder favoritePlaces).',
    };
  }

  return { ok: true, bundle, summary };
}

export function downloadProfileBackupJson(
  bundle: ModumProfileBundle,
  filename = 'modum-profil.json'
): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
