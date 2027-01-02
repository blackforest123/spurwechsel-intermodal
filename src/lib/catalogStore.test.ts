import { describe, expect, it } from 'vitest';
import catalogData from '../../public/data/modum-catalog-2027.json';
import type { CatalogEntry } from '../types/catalog';
import {
  USER_CATALOG_STORAGE_KEY,
  catalogEntryToNode,
  clearUserCatalogEntries,
  getCategoryLabel,
  isValidCatalogEntry,
  loadUserCatalogEntries,
  mergeCatalogCategories,
  mergeCatalogWithUserEntries,
  parseImportedCatalogJson,
  sanitizeCatalogEntries,
  saveUserCatalogEntries,
  slugifyCategoryId,
  validateCatalogEntryDetailed,
  type StorageLike,
} from './catalogStore';
import { isValidEventInput } from './customEventStore';

function createMemoryStorage(options?: { throwOnSet?: boolean }): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      if (options?.throwOnSet) {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function makeEntry(overrides: Partial<CatalogEntry> = {}): CatalogEntry {
  return {
    id: 'cat-test-entry',
    kind: 'camp',
    category: 'camp_bike',
    country: 'DE',
    name: 'Test Radcamping',
    coords: [47.9921, 7.8739],
    railAccess: 'Ab Freiburg Hbf ca. 2,5 km.',
    bikeNotes: 'Radständer und Zeltwiese.',
    sourceUrl: 'https://example.org/camp',
    verifiedAt: '2027-01-02',
    ...overrides,
  };
}

describe('modum-catalog-2027.json schema & content', () => {
  it('matches v1 schema metadata and contains all 22 valid curated 2027 items', () => {
    expect(catalogData.schemaVersion).toBe(1);
    expect(catalogData.exportedAt).toBe('2027-01-02');
    expect(catalogData.corridor).toBe('upper-rhine-black-forest-alsace-basel-switzerland');
    expect(catalogData.coordOrder).toBe('lat-lon');
    expect(Array.isArray(catalogData.items)).toBe(true);
    expect(catalogData.items).toHaveLength(22);

    const ids = new Set<string>();
    for (const item of catalogData.items) {
      expect(isValidCatalogEntry(item)).toBe(true);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);
      expect(item.verifiedAt).toBe('2027-01-02');
      if (item.needsCoordCheck) {
        expect(item.bikeNotes).toContain('needsCoordCheck: true');
      }
    }

    const byNameAndDate = catalogData.items.map(
      (e) => `${e.name}|${'startDate' in e && e.startDate ? e.startDate : ''}`
    );
    const joined = byNameAndDate.join(' || ');

    for (const expected of [
      'ARA Breisgau 600 km Ventoux I|2027-03-31',
      'ARA Breisgau 600 km Ventoux II|2027-04-01',
      'ARA Breisgau 200 km|2027-04-17',
      'ARA Breisgau 300 km Bölchen|2027-05-01',
      'ARA Breisgau 400 km Vogesen|2027-05-22',
      'ARA Breisgau 600 km Jura|2027-06-05',
      'ARA Breisgau 200 km Lila-Brevet|2027-06-12',
      'ARA Breisgau 200 km Schwarzwald forte|2027-10-09',
      'Gravel Rallye Rhine Valley|2027-04-22',
      'Gravel Rallye Black Forest|2027-07-15',
      'Black Forest ULTRA Bike Marathon|2027-07-23',
      '10. Zentralschweizer Mobilitätskongress|2027-04-29',
      'Critical Mass Offenburg|2027-01-29',
      'Camping Hirzberg (Freiburg)|',
      'Trekking-Camps Schwarzwald (Cluster-Anker)|',
      'ShelterMap (Layer-Verweis)|',
      'Bikipi (FR-Host-Netzwerk)|',
    ]) {
      expect(joined).toContain(expected);
    }

    const clusterAnchor = catalogData.items.find((e) => e.id === 'place-trekking-camps-schwarzwald');
    expect(clusterAnchor?.bikeNotes).toContain('needsCoordCheck: true');
    const shelterMap = catalogData.items.find((e) => e.id === 'place-sheltermap-layer');
    expect(shelterMap?.bikeNotes).toContain('needsCoordCheck: true');
    const bikipi = catalogData.items.find((e) => e.id === 'place-bikipi-fr-network');
    expect(bikipi?.bikeNotes).toContain('needsCoordCheck: true');
  });
});

describe('isValidCatalogEntry & validateCatalogEntryDetailed & sanitizeCatalogEntries', () => {
  it('rejects missing fields, invalid enums, bad dates, bad URLs, and swapped [lon, lat]', () => {
    expect(isValidCatalogEntry(makeEntry())).toBe(true);
    expect(isValidCatalogEntry(null)).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), id: '' })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), name: '   ' })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), coords: [47.99] })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), kind: 'plane' })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), category: '' })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), category: 'x' })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), category: 'Invalid Space!' })).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ category: 'cafe_stop' }))).toBe(true);
    expect(isValidCatalogEntry(makeEntry({ category: 'ebike-charge' }))).toBe(true);
    expect(isValidCatalogEntry({ ...makeEntry(), country: 'US' })).toBe(false);
    expect(
      isValidCatalogEntry(makeEntry({ startDate: '2027-07-20', endDate: '2027-07-18' }))
    ).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ startDate: '2027-02-30' }))).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ endDate: '2027-07-18' }))).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ sourceUrl: 'javascript:alert(1)' }))).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ sourceUrl: 'not-a-url' }))).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), needsCoordCheck: 'yes' })).toBe(false);
    // Swapped [lon, lat] must fail corridor bounds check (7.87 < 42.2)
    const swapped = validateCatalogEntryDetailed(makeEntry({ coords: [7.8739, 47.9921] }));
    expect(swapped.valid).toBe(false);
    if (!swapped.valid) {
      expect(swapped.errors[0]).toContain('außerhalb des Korridors');
    }
  });

  it('deduplicates IDs, records explicit errors, and drops malformed items cleanly', () => {
    const { valid, dropped, errors } = sanitizeCatalogEntries(
      [
        makeEntry({ id: 'dup-id' }),
        makeEntry({ id: 'dup-id', name: 'Duplicate' }),
        { broken: true },
        makeEntry({ id: 'valid-2' }),
      ],
      'user'
    );
    expect(valid).toHaveLength(2);
    expect(dropped).toBe(2);
    expect(errors.some((e) => e.includes('doppelte id "dup-id"'))).toBe(true);
    expect(valid.every((e) => e.source === 'user')).toBe(true);
  });

  it('slugifies, merges, validates, and resolves dynamic catalog categories', () => {
    expect(slugifyCategoryId('E-Bike Ladepunkt (Süd)')).toBe('e_bike_ladepunkt_sued');
    expect(slugifyCategoryId('Café & Bäckerei')).toBe('cafe_baeckerei');

    const merged = mergeCatalogCategories([
      { id: 'cafe_stop', label: 'Café-Stop' },
      { id: 'gravel', label: 'Gravel & Allroad' },
      { id: 'BAD ID', label: 'Ignore me' },
      { id: 'empty_label', label: '   ' },
    ]);
    expect(merged.find((c) => c.id === 'gravel')).toMatchObject({
      label: 'Gravel & Allroad',
      builtIn: true,
    });
    expect(merged.find((c) => c.id === 'cafe_stop')).toMatchObject({
      label: 'Café-Stop',
      builtIn: false,
    });
    expect(merged.some((c) => c.id === 'BAD ID')).toBe(false);
    expect(merged.some((c) => c.id === 'empty_label')).toBe(false);
    expect(getCategoryLabel('cafe_stop', merged)).toBe('Café-Stop');
    expect(getCategoryLabel('water_point')).toBe('Water point');
  });
});

describe('mergeCatalogWithUserEntries & storage safety', () => {
  it('updates curated entries while preserving user entries and dropping malformed records', () => {
    const curatedV2 = [
      makeEntry({ id: 'shared-1', name: 'Curated V2', source: 'curated' }),
      makeEntry({ id: 'curated-only', name: 'Curated Updated', source: 'curated' }),
      { broken: 'curated' },
    ];
    const userEntries = [
      makeEntry({ id: 'shared-1', name: 'User Custom Note', source: 'user' }),
      makeEntry({ id: 'user-only', name: 'Eigener Platz', source: 'user' }),
      { broken: 'user' },
    ];

    const merged = mergeCatalogWithUserEntries(curatedV2, userEntries);
    expect(merged.droppedCurated).toBe(1);
    expect(merged.droppedUser).toBe(1);
    expect(merged.entries).toHaveLength(3);

    const byId = new Map(merged.entries.map((e) => [e.id, e]));
    expect(byId.get('shared-1')?.name).toBe('User Custom Note');
    expect(byId.get('shared-1')?.source).toBe('user');
    expect(byId.get('curated-only')?.name).toBe('Curated Updated');
    expect(byId.get('curated-only')?.source).toBe('curated');
    expect(byId.get('user-only')?.source).toBe('user');
  });

  it('saves, loads, sanitizes corrupt entries, clears, and survives QuotaExceededError', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      USER_CATALOG_STORAGE_KEY,
      JSON.stringify([makeEntry({ id: 'ok-1' }), { bad: true }])
    );
    const loaded = loadUserCatalogEntries(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('ok-1');
    expect(loaded[0].source).toBe('user');

    storage.setItem(USER_CATALOG_STORAGE_KEY, '{not json');
    expect(loadUserCatalogEntries(storage)).toEqual([]);

    expect(saveUserCatalogEntries([makeEntry({ id: 'saved-1' })], storage)).toBe(true);
    expect(loadUserCatalogEntries(storage)[0].id).toBe('saved-1');

    clearUserCatalogEntries(storage);
    expect(loadUserCatalogEntries(storage)).toEqual([]);

    const fullStorage = createMemoryStorage({ throwOnSet: true });
    expect(saveUserCatalogEntries([makeEntry({ id: 'x1' })], fullStorage)).toBe(false);
  });
});

describe('catalogEntryToNode & parseImportedCatalogJson & isValidEventInput', () => {
  it('swaps [lat, lon] to GeoJSON [lon, lat] and surfaces seasonality and needsCoordCheck notes', () => {
    const node = catalogEntryToNode(
      makeEntry({
        id: 'cat-camp-test',
        coords: [48.0811, 7.3863],
        seasonality: 'seasonal',
        seasonNote: 'März bis November geöffnet.',
        verifiedAt: '2027-01-02',
        source: 'curated',
        needsCoordCheck: true,
      })
    );
    expect(node.coordinates).toEqual([7.3863, 48.0811]);
    expect(node.type).toBe('accommodation');
    expect(node.last_verified_at).toBe('2027-01-02');
    expect(node.community_notes.some((n) => n.includes('Saisonal'))).toBe(true);
    expect(node.community_notes.some((n) => n.includes('needsCoordCheck'))).toBe(true);
  });

  it('parses valid items[] catalog JSON, reports explicit errors for broken catalogs, and ignores modum-trip.json', () => {
    const okRes = parseImportedCatalogJson(
      JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2027-01-02',
        corridor: 'upper-rhine-black-forest-alsace-basel-switzerland',
        coordOrder: 'lat-lon',
        items: [makeEntry({ id: 'imp-1' }), { bad: true }],
      }),
      'custom-catalog.json'
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.isCatalog).toBe(true);
    if (!okRes.ok) return;
    expect(okRes.entries).toHaveLength(1);
    expect(okRes.entries[0].source).toBe('user');
    expect(okRes.dropped).toBe(1);
    expect(okRes.errors.length).toBeGreaterThan(0);

    const wrongOrder = parseImportedCatalogJson(
      JSON.stringify({ schemaVersion: 1, coordOrder: 'lon-lat', items: [makeEntry()] })
    );
    expect(wrongOrder.ok).toBe(false);
    expect(wrongOrder.isCatalog).toBe(true);
    if (!wrongOrder.ok) expect(wrongOrder.error).toContain('lat-lon');

    const wrongVersion = parseImportedCatalogJson(
      JSON.stringify({ schemaVersion: 2, coordOrder: 'lat-lon', items: [makeEntry()] })
    );
    expect(wrongVersion.ok).toBe(false);
    expect(wrongVersion.isCatalog).toBe(true);
    if (!wrongVersion.ok) expect(wrongVersion.error).toContain('schemaVersion');

    const allBroken = parseImportedCatalogJson(
      JSON.stringify({
        schemaVersion: 1,
        coordOrder: 'lat-lon',
        items: [{ id: 'bad', name: 'Bad' }],
      }),
      'modum-catalog-broken.json'
    );
    expect(allBroken.ok).toBe(false);
    expect(allBroken.isCatalog).toBe(true);
    if (!allBroken.ok) expect(allBroken.error).toContain('0 gültig');

    const brokenJsonNamedCatalog = parseImportedCatalogJson('{bad json', 'my-catalog.json');
    expect(brokenJsonNamedCatalog.ok).toBe(false);
    expect(brokenJsonNamedCatalog.isCatalog).toBe(true);

    const tripRes = parseImportedCatalogJson(
      JSON.stringify({ schemaVersion: 1, format: 'modum-trip', legs: [] }),
      'modum-trip.json'
    );
    expect(tripRes.ok).toBe(false);
    expect(tripRes.isCatalog).toBe(false);
  });

  it('validates EventInput records strictly in customEventStore', () => {
    expect(
      isValidEventInput({
        name: 'Test Event',
        date: '2027-06-12',
        coordinates: [7.8414, 47.9977],
        url: 'https://example.org/event',
        country: 'DE',
      })
    ).toBe(true);
    expect(
      isValidEventInput({
        name: '',
        date: '2027-06-12',
        coordinates: [7.8414, 47.9977],
      })
    ).toBe(false);
    expect(
      isValidEventInput({
        name: 'Bad Date',
        date: '2027-02-31',
        coordinates: [7.8414, 47.9977],
      })
    ).toBe(false);
    expect(
      isValidEventInput({
        name: 'Bad Url',
        date: '2027-06-12',
        coordinates: [7.8414, 47.9977],
        url: 'javascript:alert(1)',
      })
    ).toBe(false);
    expect(
      isValidEventInput({
        name: 'Outside Region',
        date: '2027-06-12',
        coordinates: [-74.0, 40.7],
      })
    ).toBe(false);
  });
});
