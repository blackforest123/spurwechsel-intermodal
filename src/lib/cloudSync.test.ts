import { describe, expect, it } from 'vitest';
import catalogData from '../../public/data/modum-catalog-2027.json';
import type { CatalogEntry } from '../types/catalog';
import type { ComputedRoute, KnowledgeNode } from '../types/graph';
import type { StorageLike } from './catalogStore';
import {
  buildUserAccountExportJson,
  catalogEntryToFirestorePayload,
  categoryDefToFirestorePayload,
  isValidPrivateRoute,
  mergePublicCatalogWithLive,
  privatePlaceToFirestorePayload,
  privateRouteFromComputedRoute,
} from './cloudSync';
import {
  clearCloudConsent,
  hasCloudConsent,
  isAdminUser,
  setCloudConsent,
} from './firebase';
import { getDefaultPersonalProfile } from './personalProfile';

function createMemoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      m.set(k, v);
    },
    removeItem: (k) => {
      m.delete(k);
    },
  };
}

function makeRoute(): ComputedRoute {
  return {
    id: 'test-route',
    label: 'Freiburg → Colmar',
    subtitle: 'Intermodal',
    legs: [
      {
        edgeId: 'l1',
        fromNodeId: 'freiburg-hbf',
        toNodeId: 'colmar',
        fromLabelOverride: 'Freiburg Hbf',
        toLabelOverride: 'Colmar',
        mode: 'rail',
        lineName: 'RE7',
        operator: 'DB',
        durationMin: 60,
        distanceKm: 65,
        elevationGainM: 0,
        departTime: '09:00',
        arriveTime: '10:00',
        bikeCarriage: { allowed: true, rating: 'good', cost: 'frei', notes: 'Mehrzweck' },
        accessibility: 'Aufzug',
        bookingProvider: 'db',
        geometry: [
          [7.8414, 47.9977],
          [7.3477, 48.0734],
        ],
      },
    ],
    totalDurationMin: 60,
    totalDistanceKm: 65,
    totalElevationGainM: 0,
    transferCount: 0,
    bikeDistanceKm: 0,
    railDistanceKm: 65,
    busDistanceKm: 0,
    walkDistanceKm: 0,
    departTime: '09:00',
    arriveTime: '10:00',
    co2TripKg: 2.0,
    co2CarKg: 10.0,
    co2SavedKg: 8.0,
    crossBorder: true,
    countries: ['DE', 'FR'],
    bikeFriendlyScore: 'hoch',
    warnings: [],
  };
}

describe('cloudSync & privacy/admin guards', () => {
  it('allows admin access ONLY for verified matching anonymous UID', () => {
    expect(isAdminUser({ uid: 'admin-uid-xyz', emailVerified: true }, 'admin-uid-xyz')).toBe(true);
    expect(isAdminUser({ uid: 'admin-uid-xyz', emailVerified: false }, 'admin-uid-xyz')).toBe(false);
    expect(isAdminUser({ uid: 'other-uid', emailVerified: true }, 'admin-uid-xyz')).toBe(false);
    expect(isAdminUser({ uid: 'admin-uid-xyz', emailVerified: true }, '')).toBe(false);
    expect(isAdminUser(null, 'admin-uid-xyz')).toBe(false);
  });

  it('tracks explicit opt-in cloud consent cleanly in storage', () => {
    const storage = createMemoryStorage();
    expect(hasCloudConsent(storage)).toBe(false);
    setCloudConsent(true, storage);
    expect(hasCloudConsent(storage)).toBe(true);
    clearCloudConsent(storage);
    expect(hasCloudConsent(storage)).toBe(false);
  });

  it('merges static modum-catalog-2027.json with live Firestore overrides and drops invalid live items', () => {
    const override: CatalogEntry = {
      ...(catalogData.items[0] as CatalogEntry),
      name: 'ARA Breisgau 600 km Ventoux I (Live Updated)',
      needsCoordCheck: false,
    };
    const merged = mergePublicCatalogWithLive(catalogData.items, [override, { broken: true }]);
    expect(merged).toHaveLength(catalogData.items.length);
    const updated = merged.find((i) => i.id === override.id);
    expect(updated?.name).toContain('Live Updated');
    expect(updated?.needsCoordCheck).toBe(false);

    // Offline fallback when live list is empty
    expect(mergePublicCatalogWithLive(catalogData.items, [])).toHaveLength(
      catalogData.items.length
    );

    // Admin hide override removes even static items from public catalog, but keeps them for admin
    const hiddenOverride: CatalogEntry = { ...override, hidden: true };
    const publicAfterHide = mergePublicCatalogWithLive(catalogData.items, [hiddenOverride]);
    expect(publicAfterHide).toHaveLength(catalogData.items.length - 1);
    expect(publicAfterHide.some((i) => i.id === hiddenOverride.id)).toBe(false);

    const adminAfterHide = mergePublicCatalogWithLive(catalogData.items, [hiddenOverride], {
      includeHidden: true,
    });
    expect(adminAfterHide).toHaveLength(catalogData.items.length);
    expect(adminAfterHide.find((i) => i.id === hiddenOverride.id)?.hidden).toBe(true);
  });

  it('builds and validates CloudPrivateRoute and DSGVO Art. 20 account export', () => {
    const profile = getDefaultPersonalProfile();
    const route = privateRouteFromComputedRoute(
      makeRoute(),
      new Map<string, KnowledgeNode>(),
      '2027-06-12',
      profile,
      'uid-123',
      { id: 'fr-colmar-test', status: 'favorite', notes: 'Top Strecke' }
    );
    expect(isValidPrivateRoute(route)).toBe(true);
    expect(route.ownerId).toBe('uid-123');
    expect(route.status).toBe('favorite');
    expect(isValidPrivateRoute({ ...route, ownerId: '' })).toBe(false);
    expect(isValidPrivateRoute({ ...route, tripJson: 'x'.repeat(70000) })).toBe(false);

    const place = catalogData.items[0] as CatalogEntry;
    const catPayload = catalogEntryToFirestorePayload(place, 'admin-uid', '2027-01-02T10:00:00Z');
    expect(catPayload.updatedByUid).toBe('admin-uid');
    expect(catPayload.source).toBe('curated');
    expect(Object.values(catPayload).includes(undefined)).toBe(false);

    const privPayload = privatePlaceToFirestorePayload(place, 'uid-123', '2027-01-02T10:00:00Z');
    expect(privPayload.ownerId).toBe('uid-123');

    const exported = buildUserAccountExportJson('uid-123', profile, [route], [place], '2027-01-02T10:00:00Z');
    expect(exported.format).toBe('modum-account-export');
    expect(exported.schemaVersion).toBe(1);
    expect(exported.privateRoutes).toHaveLength(1);
    expect(exported.privatePlaces).toHaveLength(1);
  });

  it('validates dynamic catalog category Firestore payloads', () => {
    const payload = categoryDefToFirestorePayload(
      { id: 'ebike_ladepunkt', label: '  E-Bike Ladepunkt  ' },
      'admin-uid',
      '2027-01-02T10:00:00Z'
    );
    expect(payload).toEqual({
      id: 'ebike_ladepunkt',
      label: 'E-Bike Ladepunkt',
      updatedAt: '2027-01-02T10:00:00Z',
      updatedByUid: 'admin-uid',
    });
    expect(() =>
      categoryDefToFirestorePayload({ id: 'BAD ID!', label: 'Test' }, 'admin-uid')
    ).toThrow();
    expect(() =>
      categoryDefToFirestorePayload({ id: 'valid_id', label: '   ' }, 'admin-uid')
    ).toThrow();
  });
});
