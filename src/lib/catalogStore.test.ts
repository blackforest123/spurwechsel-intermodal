import { describe, expect, it } from 'vitest';
import catalogData from '../../public/data/modum-catalog.json';
import type { CatalogEntry } from '../types/catalog';
import {
  USER_CATALOG_STORAGE_KEY,
  catalogEntryToNode,
  clearUserCatalogEntries,
  isValidCatalogEntry,
  loadUserCatalogEntries,
  mergeCatalogWithUserEntries,
  parseImportedCatalogJson,
  sanitizeCatalogEntries,
  saveUserCatalogEntries,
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

describe('modum-catalog.json schema & content', () => {
  it('contains all 13 valid curated 2027 entries with unique IDs and verifiedAt 2027-01-02', () => {
    expect(catalogData.schemaVersion).toBe(1);
    expect(catalogData.coordOrder).toBe('lat,lon');
    expect(catalogData.entries).toHaveLength(13);

    const ids = new Set<string>();
    for (const entry of catalogData.entries) {
      expect(isValidCatalogEntry(entry)).toBe(true);
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);
      expect(entry.verifiedAt).toBe('2027-01-02');
    }

    const names = catalogData.entries.map((e) => e.name).join(' | ');
    for (const expected of [
      'Breisgau-Brevet 200',
      'Breisgau-Brevet 300',
      'Gravel Rallye Rhine Valley',
      'Gravel Rallye Black Forest',
      'ULTRA Bike',
      'Mobilitätskongress Emmenbrücke',
      'Hirzberg Camping',
      'Tunisee',
      'Camping Kirchzarten',
      "Camping de l'Ill Colmar",
      'La Route Verte',
      'Waldhort',
      'Tannenfels',
    ]) {
      expect(names).toContain(expected);
    }
  });
});

describe('isValidCatalogEntry & sanitizeCatalogEntries', () => {
  it('rejects missing fields, invalid enums, bad dates, bad URLs, and swapped [lon, lat]', () => {
    expect(isValidCatalogEntry(makeEntry())).toBe(true);
    expect(isValidCatalogEntry(null)).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), name: '   ' })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), kind: 'plane' })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), category: 'car' })).toBe(false);
    expect(isValidCatalogEntry({ ...makeEntry(), country: 'US' })).toBe(false);
    expect(
      isValidCatalogEntry(makeEntry({ startDate: '2027-07-20', endDate: '2027-07-18' }))
    ).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ startDate: '2027-02-30' }))).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ endDate: '2027-07-18' }))).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ sourceUrl: 'javascript:alert(1)' }))).toBe(false);
    expect(isValidCatalogEntry(makeEntry({ sourceUrl: 'not-a-url' }))).toBe(false);
    // Swapped [lon, lat] must fail pilot-corridor bounds check (7.87 < 42.2)
    expect(isValidCatalogEntry(makeEntry({ coords: [7.8739, 47.9921] }))).toBe(false);
  });

  it('deduplicates IDs and drops malformed items cleanly', () => {
    const { valid, dropped } = sanitizeCatalogEntries(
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
    expect(valid.every((e) => e.source === 'user')).toBe(true);
  });
});

describe('mergeCatalogWithUserEntries & storage safety', () => {
  it('preserves user entries across curated updates and lets user overrides win on ID collision', () => {
    const curated = [
      makeEntry({ id: 'shared-1', name: 'Curated V2', source: 'curated' }),
      makeEntry({ id: 'curated-only', name: 'Curated Place', source: 'curated' }),
      { broken: 'curated' },
    ];
    const userEntries = [
      makeEntry({ id: 'shared-1', name: 'User Custom Note', source: 'user' }),
      makeEntry({ id: 'user-only', name: 'Eigener Platz', source: 'user' }),
      { broken: 'user' },
    ];

    const merged = mergeCatalogWithUserEntries(curated, userEntries);
    expect(merged.droppedCurated).toBe(1);
    expect(merged.droppedUser).toBe(1);
    expect(merged.entries).toHaveLength(3);

    const byId = new Map(merged.entries.map((e) => [e.id, e]));
    expect(byId.get('shared-1')?.name).toBe('User Custom Note');
    expect(byId.get('shared-1')?.source).toBe('user');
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
  it('swaps [lat, lon] to GeoJSON [lon, lat] and surfaces seasonality notes', () => {
    const node = catalogEntryToNode(
      makeEntry({
        id: 'cat-camp-test',
        coords: [48.0811, 7.3863],
        seasonality: 'seasonal',
        seasonNote: 'März bis November geöffnet.',
        verifiedAt: '2027-01-02',
        source: 'curated',
      })
    );
    expect(node.coordinates).toEqual([7.3863, 48.0811]);
    expect(node.type).toBe('accommodation');
    expect(node.last_verified_at).toBe('2027-01-02');
    expect(node.community_notes.some((n) => n.includes('Saisonal'))).toBe(true);
  });

  it('parses valid catalog JSON, drops invalid items, and rejects modum-trip.json', () => {
    const okRes = parseImportedCatalogJson(
      JSON.stringify({
        schemaVersion: 1,
        coordOrder: 'lat,lon',
        entries: [makeEntry({ id: 'imp-1' }), { bad: true }],
      })
    );
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;
    expect(okRes.entries).toHaveLength(1);
    expect(okRes.entries[0].source).toBe('user');
    expect(okRes.dropped).toBe(1);

    const tripRes = parseImportedCatalogJson(
      JSON.stringify({ schemaVersion: 1, format: 'modum-trip', legs: [] })
    );
    expect(tripRes.ok).toBe(false);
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
