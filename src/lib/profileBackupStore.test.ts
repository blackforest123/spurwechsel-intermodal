import { describe, expect, it } from 'vitest';
import {
  buildTemplateProfileBackup,
  favoritePlaceToNode,
  parseProfileBackupJson,
} from './profileBackupStore';

describe('profileBackupStore', () => {
  it('accepts a valid full backup bundle and returns German summary labels', () => {
    const template = buildTemplateProfileBackup();
    const full = {
      ...template,
      routeRatings: { 'fr→bs|rail:re7': 'up' as const, 'fr→co|bus:flix': 'down' as const },
      customEvents: [
        {
          id: 'ev-1',
          name: 'Schwarzwald Gravel',
          date: '2027-06-12',
          coordinates: [7.95, 47.92] as [number, number],
        },
      ],
    };

    const result = parseProfileBackupJson(JSON.stringify(full));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.summary).toContain('Fahrerprofil');
    expect(result.summary).toContain('Präferenzen');
    expect(result.summary).toContain('2 Lieblingsorte');
    expect(result.summary).toContain('2 Bewertungen');
    expect(result.summary).toContain('1 Event');
    expect(result.bundle.personalProfile?.vehicleType).toBe('compact_cargo_185');
    expect(result.bundle.preferences?.regionalOnly).toBe(true);
  });

  it('accepts partial favoritePlaces, infers country/id, and filters invalid coordinates', () => {
    const raw = JSON.stringify({
      favoritePlaces: [
        { name: 'Basel Zuhause', coordinates: [7.5895, 47.5474], tag: 'Zuhause' },
        { name: 'Defekter Ort', coordinates: [999, 47.5] },
        { name: '', coordinates: [7.84, 47.99] },
      ],
    });

    const result = parseProfileBackupJson(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.summary).toEqual(['1 Lieblingsort']);
    expect(result.bundle.favoritePlaces).toHaveLength(1);
    const place = result.bundle.favoritePlaces![0];
    expect(place.id).toBe('fav-basel-zuhause');
    expect(place.country).toBe('CH');
    expect(place.tag).toBe('Zuhause');
  });

  it('rejects malformed JSON and empty/unrecognized JSON objects with German error messages', () => {
    const malformed = parseProfileBackupJson('{ invalid json');
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error).toMatch(/Ungültiges JSON/i);
    }

    const unrecognized = parseProfileBackupJson(JSON.stringify({ foo: 'bar' }));
    expect(unrecognized.ok).toBe(false);
    if (!unrecognized.ok) {
      expect(unrecognized.error).toMatch(/Keine gültigen Profildaten/i);
    }

    const nonObject = parseProfileBackupJson(JSON.stringify([1, 2, 3]));
    expect(nonObject.ok).toBe(false);
  });

  it('favoritePlaceToNode maps FavoritePlace cleanly into a KnowledgeNode with ★ prefix', () => {
    const node = favoritePlaceToNode({
      id: 'fav-titisee',
      name: 'Titisee Bahnhof',
      shortName: 'Titisee',
      coordinates: [8.1518, 47.9016],
      country: 'DE',
      tag: 'Tour-Ziel',
      notes: 'Super Einstieg in den Hochschwarzwald',
    });

    expect(node.id).toBe('fav-titisee');
    expect(node.type).toBe('custom_destination');
    expect(node.short_name).toBe('Titisee');
    expect(node.region_label).toBe('★ Tour-Ziel');
    expect(node.country).toBe('DE');
    expect(node.coordinates).toEqual([8.1518, 47.9016]);
    expect(node.bike_infrastructure).toEqual(['Super Einstieg in den Hochschwarzwald']);
  });
});
