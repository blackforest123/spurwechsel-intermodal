import { describe, expect, it } from 'vitest';
import { BUILT_IN_CATALOG_CATEGORIES } from './catalogStore';
import {
  buildGeminiCatalogPrompt,
  parsePastedPlaces,
  parsedPlaceToCatalogEntry,
} from './placeImportParser';

describe('placeImportParser', () => {
  it('parses Google Maps /place/ URL preferring !8m2!3d!4d over /@ viewport center', () => {
    const url =
      'https://www.google.com/maps/place/Camping+Hirzberg/@48.0100,7.8100,15z/data=!4m6!3m5!1s0x0:0x1!8m2!3d47.99114!4d7.87123!16s%2Fg%2F123';
    const res = parsePastedPlaces(url);
    expect(res.shortLinksDetected).toEqual([]);
    expect(res.places).toHaveLength(1);
    expect(res.places[0]).toMatchObject({
      name: 'Camping Hirzberg',
      lat: 47.99114,
      lon: 7.87123,
      country: 'DE',
      provider: 'google_maps',
      sourceUrl: url,
    });
  });

  it('parses Google Maps /@ viewport and ?q=lat,lon fallback URLs', () => {
    const atRes = parsePastedPlaces(
      'Bahnhof Colmar\nhttps://www.google.com/maps/@48.0734,7.3477,16z'
    );
    expect(atRes.places).toHaveLength(1);
    expect(atRes.places[0].name).toBe('Bahnhof Colmar');
    expect(atRes.places[0].country).toBe('FR');
    expect(atRes.places[0].lat).toBe(48.0734);
    expect(atRes.places[0].lon).toBe(7.3477);

    const qRes = parsePastedPlaces(
      'https://maps.google.com/?q=47.5474,7.5895'
    );
    expect(qRes.places).toHaveLength(1);
    expect(qRes.places[0].country).toBe('CH');
    expect(qRes.places[0].lat).toBe(47.5474);
    expect(qRes.places[0].lon).toBe(7.5895);
  });

  it('detects Google Maps short links explicitly instead of faking resolution', () => {
    const res = parsePastedPlaces('Mein Spot https://maps.app.goo.gl/AbCdEf123456');
    expect(res.places).toEqual([]);
    expect(res.shortLinksDetected).toEqual(['https://maps.app.goo.gl/AbCdEf123456']);

    const res2 = parsePastedPlaces('https://goo.gl/maps/XYZ987');
    expect(res2.shortLinksDetected).toEqual(['https://goo.gl/maps/XYZ987']);
  });

  it('parses Apple Maps, OpenStreetMap, and geo: URIs', () => {
    const apple = parsePastedPlaces(
      'https://maps.apple.com/?ll=47.9016,8.1518&q=Titisee+Seeufer'
    );
    expect(apple.places).toHaveLength(1);
    expect(apple.places[0]).toMatchObject({
      name: 'Titisee Seeufer',
      provider: 'apple_maps',
      country: 'DE',
    });

    const osm = parsePastedPlaces(
      'https://www.openstreetmap.org/?mlat=47.9977&mlon=7.8414#map=16/47.9977/7.8414'
    );
    expect(osm.places).toHaveLength(1);
    expect(osm.places[0]).toMatchObject({
      lat: 47.9977,
      lon: 7.8414,
      provider: 'osm',
    });

    const geo = parsePastedPlaces('geo:47.5474,7.5895?q=47.5474,7.5895(Basel%20SBB)');
    expect(geo.places).toHaveLength(1);
    expect(geo.places[0]).toMatchObject({
      name: 'Basel SBB',
      provider: 'geo',
      country: 'CH',
    });
  });

  it('parses decimal and DMS coordinates (including German O for East), multi-line share text, and batch paste', () => {
    const dms = parsePastedPlaces(`Aussichtspunkt\n47°59'51.7"N 7°50'29.0"O`);
    expect(dms.places).toHaveLength(1);
    expect(dms.places[0].name).toBe('Aussichtspunkt');
    expect(dms.places[0].lat).toBeCloseTo(47.99769, 4);
    expect(dms.places[0].lon).toBeCloseTo(7.84139, 4);

    const batch = parsePastedPlaces(
      [
        'Spot Eins: 47.9977, 7.8414',
        'Spot Zwei; 48,0734; 7,3477',
        '47.9977, 7.8414', // duplicate rounded coord
        'Outside NY: 40.7128, -74.0060',
      ].join('\n')
    );
    expect(batch.places).toHaveLength(2);
    expect(batch.places[0].name).toBe('Spot Eins');
    expect(batch.places[0].country).toBe('DE');
    expect(batch.places[1].name).toBe('Spot Zwei');
    expect(batch.places[1].country).toBe('FR');
    expect(batch.outOfCorridorCount).toBe(1);
    expect(batch.errors.length).toBeGreaterThan(0);
  });

  it('converts parsed snippets to valid CatalogEntry and builds dynamic Gemini prompts', () => {
    const res = parsePastedPlaces('Cafe Pause: 47.9950, 7.8500');
    expect(res.places).toHaveLength(1);
    const entry = parsedPlaceToCatalogEntry(res.places[0], {
      idPrefix: 'priv',
      kind: 'shelter',
      category: 'cafe_stop',
      source: 'user',
      fallbackOrigin: 'https://example.org',
    });
    expect(entry.id.startsWith('priv-cafe-pause-')).toBe(true);
    expect(entry.coords).toEqual([47.995, 7.85]);
    expect(entry.category).toBe('cafe_stop');
    expect(entry.source).toBe('user');
    expect(entry.needsCoordCheck).toBe(false);

    const prompt = buildGeminiCatalogPrompt(
      [...BUILT_IN_CATALOG_CATEGORIES, { id: 'cafe_stop', label: 'Café-Stop', builtIn: false }],
      'private'
    );
    expect(prompt).toContain('"cafe_stop"');
    expect(prompt).toContain('Café-Stop');
    expect(prompt).toContain('private');
  });
});
