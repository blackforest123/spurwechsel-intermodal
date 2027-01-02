import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { CatalogCategoryDef, CatalogEntry } from '../types/catalog';
import type { CloudAccountExport, CloudPrivateRoute, PrivateRouteStatus } from '../types/cloud';
import type { ComputedRoute, KnowledgeNode, PersonalProfile } from '../types/graph';
import {
  CATEGORY_SLUG_RE,
  isValidCatalogCategoryDef,
  isValidCatalogEntry,
  sanitizeCatalogEntries,
} from './catalogStore';
import { buildModumTripJson } from './exporters';
import { OperationType, getFirebaseServices, handleFirestoreError } from './firebase';

const VALID_ROUTE_STATUSES = new Set<string>(['planned', 'done', 'favorite']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ROUTE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,95}$/;

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function sanitizeRouteId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 72);
  const stamp = Date.now().toString(36);
  const base = cleaned.length >= 2 ? cleaned : 'route';
  return `${base}-${stamp}`.slice(0, 96);
}

/**
 * Merges static `modum-catalog-2027.json` items (offline baseline) with live Firestore `/catalog` items.
 * Valid live items override static entries with the same `id`; invalid live items are discarded.
 * Items marked `hidden: true` are excluded from the public catalog unless `includeHidden` is true.
 */
export function mergePublicCatalogWithLive(
  staticItems: unknown,
  liveItems: unknown,
  options?: { includeHidden?: boolean }
): CatalogEntry[] {
  const cleanStatic = sanitizeCatalogEntries(staticItems, 'curated').valid;
  const cleanLive = sanitizeCatalogEntries(liveItems, 'curated').valid;
  const map = new Map<string, CatalogEntry>();
  for (const item of cleanStatic) map.set(item.id, item);
  for (const item of cleanLive) map.set(item.id, item);
  const merged = Array.from(map.values());
  return options?.includeHidden ? merged : merged.filter((item) => item.hidden !== true);
}

/**
 * Runtime Type-Guard matching `firestore.rules` for `/users/{userId}/routes/{routeId}`.
 */
export function isValidPrivateRoute(raw: unknown): raw is CloudPrivateRoute {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !ROUTE_ID_RE.test(r.id)) return false;
  if (typeof r.ownerId !== 'string' || !r.ownerId.trim() || r.ownerId.length > 128) return false;
  if (typeof r.label !== 'string' || !r.label.trim() || r.label.length > 200) return false;
  if (typeof r.subtitle !== 'string' || r.subtitle.length > 300) return false;
  if (typeof r.travelDate !== 'string' || !ISO_DATE_RE.test(r.travelDate)) return false;
  if (typeof r.departTime !== 'string' || r.departTime.length > 10) return false;
  if (typeof r.status !== 'string' || !VALID_ROUTE_STATUSES.has(r.status)) return false;
  if (typeof r.notes !== 'string' || r.notes.length > 1000) return false;
  if (typeof r.tripJson !== 'string' || !r.tripJson.trim() || r.tripJson.length > 65536) return false;
  if (typeof r.createdAt !== 'string' || r.createdAt.length > 40) return false;
  if (typeof r.updatedAt !== 'string' || r.updatedAt.length > 40) return false;
  return true;
}

/**
 * Validates and formats a `CatalogEntry` for Firestore `/catalog/{itemId}` writes.
 */
export function catalogEntryToFirestorePayload(
  entry: CatalogEntry,
  adminUid: string,
  nowIso = new Date().toISOString()
): Record<string, unknown> {
  const entryId = entry.id || 'ohne ID';
  if (!isValidCatalogEntry(entry)) {
    throw new Error(`Ungültiger Katalog-Eintrag (${entryId}).`);
  }
  return stripUndefined({
    id: entry.id,
    kind: entry.kind,
    category: entry.category,
    country: entry.country,
    name: entry.name.trim().slice(0, 200),
    coords: [entry.coords[0], entry.coords[1]],
    railAccess: entry.railAccess.trim().slice(0, 1000),
    bikeNotes: entry.bikeNotes.trim().slice(0, 1500),
    sourceUrl: entry.sourceUrl.trim().slice(0, 2048),
    verifiedAt: entry.verifiedAt,
    startDate: entry.startDate,
    endDate: entry.endDate,
    seasonality: entry.seasonality,
    seasonNote: entry.seasonNote?.trim().slice(0, 600) || undefined,
    nearestHubId: entry.nearestHubId?.trim().slice(0, 100) || undefined,
    regionLabel: entry.regionLabel?.trim().slice(0, 120) || undefined,
    source: 'curated',
    needsCoordCheck: entry.needsCoordCheck,
    hidden: entry.hidden,
    updatedAt: nowIso.slice(0, 40),
    updatedByUid: adminUid.slice(0, 128),
  });
}

/**
 * Formats a `CatalogEntry` for Firestore `/users/{userId}/places/{placeId}` writes.
 */
export function privatePlaceToFirestorePayload(
  entry: CatalogEntry,
  ownerId: string,
  nowIso = new Date().toISOString(),
  existingCreatedAt?: string
): Record<string, unknown> {
  const entryId = entry.id || 'ohne ID';
  if (!isValidCatalogEntry(entry)) {
    throw new Error(`Ungültiger Orts-Eintrag (${entryId}).`);
  }
  return stripUndefined({
    id: entry.id,
    ownerId: ownerId.slice(0, 128),
    kind: entry.kind,
    category: entry.category,
    country: entry.country,
    name: entry.name.trim().slice(0, 200),
    coords: [entry.coords[0], entry.coords[1]],
    railAccess: entry.railAccess.trim().slice(0, 1000),
    bikeNotes: entry.bikeNotes.trim().slice(0, 1500),
    sourceUrl: entry.sourceUrl.trim().slice(0, 2048),
    verifiedAt: entry.verifiedAt,
    startDate: entry.startDate,
    endDate: entry.endDate,
    seasonality: entry.seasonality,
    seasonNote: entry.seasonNote?.trim().slice(0, 600) || undefined,
    nearestHubId: entry.nearestHubId?.trim().slice(0, 100) || undefined,
    regionLabel: entry.regionLabel?.trim().slice(0, 120) || undefined,
    needsCoordCheck: entry.needsCoordCheck,
    hidden: entry.hidden,
    createdAt: (existingCreatedAt || nowIso).slice(0, 40),
    updatedAt: nowIso.slice(0, 40),
  });
}

/**
 * Builds a compact validated `CloudPrivateRoute` from the active computed route.
 */
export function privateRouteFromComputedRoute(
  route: ComputedRoute,
  nodeMap: Map<string, KnowledgeNode>,
  travelDate: string,
  profile: PersonalProfile,
  ownerId: string,
  options?: {
    id?: string;
    status?: PrivateRouteStatus;
    notes?: string;
    nowIso?: string;
    existingCreatedAt?: string;
  }
): CloudPrivateRoute {
  const nowIso = (options?.nowIso || new Date().toISOString()).slice(0, 40);
  const createdAt = (options?.existingCreatedAt || nowIso).slice(0, 40);
  const trip = buildModumTripJson(route, nodeMap, travelDate, profile);
  const tripJson = JSON.stringify(trip);
  if (tripJson.length > 65536) {
    throw new Error('Route ist für die Cloud-Speicherung zu groß (Limit: 64 KB).');
  }
  const safeDate = ISO_DATE_RE.test(travelDate) ? travelDate : nowIso.slice(0, 10);
  const id = options?.id && ROUTE_ID_RE.test(options.id) ? options.id : sanitizeRouteId(route.label);
  const built: CloudPrivateRoute = {
    id,
    ownerId: ownerId.slice(0, 128),
    label: (route.label || 'Gespeicherte Route').trim().slice(0, 200),
    subtitle: (route.subtitle || `${route.totalDistanceKm} km · ${route.totalDurationMin} Min.`)
      .trim()
      .slice(0, 300),
    travelDate: safeDate,
    departTime: (route.departTime || '09:00').slice(0, 10),
    status: options?.status || 'planned',
    notes: (options?.notes || '').trim().slice(0, 1000),
    tripJson,
    createdAt,
    updatedAt: nowIso,
  };
  if (!isValidPrivateRoute(built)) {
    throw new Error('Route konnte nicht für die Cloud validiert werden.');
  }
  return built;
}

export function buildUserAccountExportJson(
  uid: string,
  personalProfile: PersonalProfile,
  privateRoutes: CloudPrivateRoute[],
  privatePlaces: CatalogEntry[],
  nowIso = new Date().toISOString()
): CloudAccountExport {
  return {
    schemaVersion: 1,
    format: 'modum-account-export',
    exportedAt: nowIso,
    uid,
    personalProfile,
    privateRoutes,
    privatePlaces,
  };
}

export function downloadUserAccountExportJson(exportData: CloudAccountExport): void {
  const blob = new Blob([JSON.stringify(exportData, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `modum-account-export-${exportData.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Firestore Live Subscriptions & CRUD (consent-gated) ----------

export function subscribePublicCatalog(
  onData: (items: CatalogEntry[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe | null {
  const services = getFirebaseServices(false);
  if (!services) return null;
  return onSnapshot(
    collection(services.db, 'catalog'),
    (snap) => {
      const rawItems = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      onData(sanitizeCatalogEntries(rawItems, 'curated').valid);
    },
    (err) => {
      if (onError) onError(err);
      else console.warn('Public catalog listener error:', err);
    }
  );
}

export async function upsertCatalogItem(entry: CatalogEntry, adminUid: string): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  const path = `catalog/${entry.id}`;
  try {
    const payload = catalogEntryToFirestorePayload(entry, adminUid);
    await setDoc(doc(services.db, 'catalog', entry.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCatalogItem(itemId: string): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  const path = `catalog/${itemId}`;
  try {
    await deleteDoc(doc(services.db, 'catalog', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function seedCatalogFromStatic(
  staticItems: CatalogEntry[],
  adminUid: string,
  existingLiveIds: Set<string>
): Promise<{ uploaded: number; skipped: number }> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  let uploaded = 0;
  let skipped = 0;
  for (const item of staticItems) {
    if (existingLiveIds.has(item.id)) {
      skipped += 1;
      continue;
    }
    await upsertCatalogItem(item, adminUid);
    uploaded += 1;
  }
  return { uploaded, skipped };
}

/**
 * Validates and formats a `CatalogCategoryDef` for Firestore `/catalog_categories/{categoryId}` writes.
 */
export function categoryDefToFirestorePayload(
  cat: CatalogCategoryDef,
  adminUid: string,
  nowIso = new Date().toISOString()
): Record<string, unknown> {
  const id = (cat.id || '').trim();
  const label = (cat.label || '').trim();
  if (!CATEGORY_SLUG_RE.test(id)) {
    throw new Error(`Ungültige Kategorie-ID (${id || 'leer'}) – erlaubt: 2–40 Zeichen (a-z, 0-9, -, _).`);
  }
  if (label.length < 1 || label.length > 80) {
    throw new Error('Kategorie-Bezeichnung muss 1–80 Zeichen lang sein.');
  }
  return {
    id,
    label,
    updatedAt: nowIso.slice(0, 40),
    updatedByUid: adminUid.slice(0, 128),
  };
}

export function subscribeCatalogCategories(
  onData: (categories: CatalogCategoryDef[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe | null {
  const services = getFirebaseServices(false);
  if (!services) return null;
  return onSnapshot(
    collection(services.db, 'catalog_categories'),
    (snap) => {
      const rawItems = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      onData(rawItems.filter(isValidCatalogCategoryDef));
    },
    (err) => {
      if (onError) onError(err);
      else console.warn('Public catalog categories listener error:', err);
    }
  );
}

export async function upsertCatalogCategory(
  cat: CatalogCategoryDef,
  adminUid: string
): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  const path = `catalog_categories/${cat.id}`;
  try {
    const payload = categoryDefToFirestorePayload(cat, adminUid);
    await setDoc(doc(services.db, 'catalog_categories', String(payload.id)), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCatalogCategory(categoryId: string): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  const path = `catalog_categories/${categoryId}`;
  try {
    await deleteDoc(doc(services.db, 'catalog_categories', categoryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadCloudProfile(uid: string): Promise<PersonalProfile | null> {
  const services = getFirebaseServices(false);
  if (!services) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(services.db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as { personalProfile?: unknown };
    if (data.personalProfile && typeof data.personalProfile === 'object') {
      return data.personalProfile as PersonalProfile;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveCloudProfile(uid: string, profile: PersonalProfile): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  const path = `users/${uid}`;
  try {
    await setDoc(doc(services.db, 'users', uid), {
      uid,
      schemaVersion: 1,
      updatedAt: new Date().toISOString().slice(0, 40),
      personalProfile: stripUndefined({ ...profile }),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribePrivateRoutes(
  uid: string,
  onData: (routes: CloudPrivateRoute[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe | null {
  const services = getFirebaseServices(false);
  if (!services) return null;
  const path = `users/${uid}/routes`;
  return onSnapshot(
    collection(services.db, 'users', uid, 'routes'),
    (snap) => {
      const routes = snap.docs
        .map((d) => ({ ...d.data(), id: d.id }))
        .filter(isValidPrivateRoute)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onData(routes);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function savePrivateRoute(uid: string, route: CloudPrivateRoute): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  if (!isValidPrivateRoute(route)) {
    throw new Error('Ungültige private Route.');
  }
  const path = `users/${uid}/routes/${route.id}`;
  try {
    await setDoc(doc(services.db, 'users', uid, 'routes', route.id), { ...route });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deletePrivateRoute(uid: string, routeId: string): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  const path = `users/${uid}/routes/${routeId}`;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'routes', routeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribePrivatePlaces(
  uid: string,
  onData: (places: CatalogEntry[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe | null {
  const services = getFirebaseServices(false);
  if (!services) return null;
  const path = `users/${uid}/places`;
  return onSnapshot(
    collection(services.db, 'users', uid, 'places'),
    (snap) => {
      const raw = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      onData(sanitizeCatalogEntries(raw, 'user').valid);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function savePrivatePlace(
  uid: string,
  entry: CatalogEntry,
  existingCreatedAt?: string
): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  const path = `users/${uid}/places/${entry.id}`;
  try {
    const payload = privatePlaceToFirestorePayload(entry, uid, new Date().toISOString(), existingCreatedAt);
    await setDoc(doc(services.db, 'users', uid, 'places', entry.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deletePrivatePlace(uid: string, placeId: string): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');
  const path = `users/${uid}/places/${placeId}`;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'places', placeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Deletes all user cloud documents under `/users/{uid}/routes`, `/users/{uid}/places`,
 * and `/users/{uid}` (DSGVO Art. 17 right to erasure).
 */
export async function deleteAllUserCloudData(uid: string): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) throw new Error('Firebase ist nicht initialisiert.');

  const routesPath = `users/${uid}/routes`;
  const placesPath = `users/${uid}/places`;
  try {
    const routeSnap = await getDocs(collection(services.db, 'users', uid, 'routes'));
    for (const d of routeSnap.docs) {
      await deleteDoc(d.ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, routesPath);
  }

  try {
    const placeSnap = await getDocs(collection(services.db, 'users', uid, 'places'));
    for (const d of placeSnap.docs) {
      await deleteDoc(d.ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, placesPath);
  }

  try {
    await deleteDoc(doc(services.db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
}
