import type { KnowledgeGraph, RouteEndpoint, TravelProfile } from '../types/graph';
import { nodeToEndpoint } from './freeRouting';

export interface QuickTrip {
  id: string;
  label: string;
  from: RouteEndpoint;
  to: RouteEndpoint;
  profile: TravelProfile;
}

export const QUICK_TRIPS_STORAGE_KEY = 'spurwechsel_quick_trips_v1';

export function buildDefaultQuickTrips(graph: KnowledgeGraph): QuickTrip[] {
  const byId = (id: string) => graph.nodes.find((n) => n.id === id);
  const list: QuickTrip[] = [];
  const fr = byId('freiburg-hbf');
  const colmar = byId('colmar');
  const basel = byId('basel-sbb');
  const feldberg = byId('feldberg-pass');
  const loerrach = byId('loerrach');
  const zuerich = byId('zuerich-hb');
  const milano = byId('milano-centrale');
  const innsbruck = byId('innsbruck-hbf');
  const bregenz = byId('bregenz');
  const bozen = byId('bozen-bolzano');

  if (fr && colmar) {
    list.push({
      id: 'fr-colmar',
      label: 'Freiburg → Colmar (DE/FR)',
      from: nodeToEndpoint(fr),
      to: nodeToEndpoint(colmar),
      profile: 'bike',
    });
  }
  if (fr && basel) {
    list.push({
      id: 'fr-basel',
      label: 'Freiburg → Basel SBB (DE/CH)',
      from: nodeToEndpoint(fr),
      to: nodeToEndpoint(basel),
      profile: 'bike',
    });
  }
  if (fr && feldberg) {
    list.push({
      id: 'fr-feldberg',
      label: 'Freiburg → Feldberg',
      from: nodeToEndpoint(fr),
      to: nodeToEndpoint(feldberg),
      profile: 'bike',
    });
  }
  if (loerrach && zuerich) {
    list.push({
      id: 'lo-zurich',
      label: 'Lörrach → Zürich HB (CH)',
      from: nodeToEndpoint(loerrach),
      to: nodeToEndpoint(zuerich),
      profile: 'bike',
    });
  }
  if (basel && milano) {
    list.push({
      id: 'basel-milano',
      label: 'Basel → Milano (CH/IT)',
      from: nodeToEndpoint(basel),
      to: nodeToEndpoint(milano),
      profile: 'bike',
    });
  }
  if (fr && innsbruck) {
    list.push({
      id: 'fr-innsbruck',
      label: 'Freiburg → Innsbruck (DE/AT)',
      from: nodeToEndpoint(fr),
      to: nodeToEndpoint(innsbruck),
      profile: 'bike',
    });
  }
  if (bregenz && bozen) {
    list.push({
      id: 'bregenz-bozen',
      label: 'Bregenz → Bozen (AT/IT)',
      from: nodeToEndpoint(bregenz),
      to: nodeToEndpoint(bozen),
      profile: 'bike',
    });
  }
  list.push({
    id: 'free-staufen-riquewihr',
    label: 'Freie Route: Staufen → Riquewihr',
    from: {
      kind: 'custom',
      id: 'custom:7.7315,47.8819',
      name: 'Staufen im Breisgau',
      shortName: 'Staufen',
      subtitle: 'Ort · Baden-Württemberg (DE)',
      country: 'DE',
      coordinates: [7.7315, 47.8819],
    },
    to: {
      kind: 'custom',
      id: 'custom:7.2980,48.1661',
      name: 'Riquewihr (Elsass)',
      shortName: 'Riquewihr',
      subtitle: 'Weindorf · Haut-Rhin (FR)',
      country: 'FR',
      coordinates: [7.298, 48.1661],
    },
    profile: 'bike',
  });

  return list;
}

export function loadQuickTrips(graph: KnowledgeGraph): QuickTrip[] {
  try {
    const raw = window.localStorage.getItem(QUICK_TRIPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (t): t is QuickTrip =>
            Boolean(t && typeof t.id === 'string' && typeof t.label === 'string' && t.from?.coordinates && t.to?.coordinates)
        );
        return valid;
      }
    }
  } catch {
    // Fall back to curated defaults
  }
  return buildDefaultQuickTrips(graph);
}

export function saveQuickTrips(trips: QuickTrip[]): void {
  try {
    window.localStorage.setItem(QUICK_TRIPS_STORAGE_KEY, JSON.stringify(trips));
  } catch {
    // Ignore storage failures in private browsing
  }
}

export function resetQuickTripsStorage(): void {
  try {
    window.localStorage.removeItem(QUICK_TRIPS_STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
}
