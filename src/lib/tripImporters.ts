import type { ComputedRoute, CountryCode, KnowledgeNode } from '../types/graph';

export interface ImportedGpxTrack {
  name: string;
  pointCount: number;
  distanceKm: number;
  elevationGainM: number;
  coordinates: [number, number][]; // [lng, lat][]
  route: ComputedRoute;
  nearestStartHub: KnowledgeNode | null;
  startHubDistKm: number | null;
  nearestEndHub: KnowledgeNode | null;
  endHubDistKm: number | null;
}

export interface ImportedIcsEvent {
  summary: string;
  location?: string;
  description?: string;
  dateIso: string; // YYYY-MM-DD
  departTime: string; // HH:MM
  arriveTime?: string; // HH:MM
  durationMin?: number;
}

function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function downsampleCoordinates(
  coords: [number, number][],
  maxPoints: number
): [number, number][] {
  if (coords.length <= maxPoints) return coords;
  const out: [number, number][] = [coords[0]];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i += 1) {
    out.push(coords[Math.round(i * step)]);
  }
  out.push(coords[coords.length - 1]);
  return out;
}

function findNearestHub(
  coord: [number, number],
  graphNodes: KnowledgeNode[]
): { hub: KnowledgeNode | null; distKm: number | null } {
  const hubs = graphNodes.filter((n) => n.type === 'hub');
  let bestHub: KnowledgeNode | null = null;
  let bestDist = Infinity;
  for (const hub of hubs) {
    const d = haversineKm(coord, hub.coordinates);
    if (d < bestDist) {
      bestDist = d;
      bestHub = hub;
    }
  }
  if (!bestHub) return { hub: null, distKm: null };
  return { hub: bestHub, distKm: Number(bestDist.toFixed(1)) };
}

function inferCountryBasic(coord: [number, number]): CountryCode {
  const [lng, lat] = coord;
  if (lng < 7.56 && lat > 47.58 && lat <= 49.2) return 'FR';
  if (lng < 6.0) return 'FR';
  if (lat < 46.55 && lng >= 6.7 && lng <= 13.95) return 'IT';
  if (lng > 9.6 && lat >= 46.4 && lat <= 47.8) return 'AT';
  if (lat >= 45.82 && lat <= 47.78 && lng >= 5.95 && lng <= 10.49) return 'CH';
  return 'DE';
}

function extractPointsFromTag(
  xml: string,
  tagName: 'trkpt' | 'rtept' | 'wpt'
): Array<{ lng: number; lat: number; ele?: number }> {
  const points: Array<{ lng: number; lat: number; ele?: number }> = [];
  const blockRe = new RegExp(`<${tagName}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tagName}>)`, 'gi');
  const latRe = /\blat\s*=\s*["']([^"']+)["']/i;
  const lonRe = /\blon\s*=\s*["']([^"']+)["']/i;
  const eleRe = /<ele>\s*([^<]+?)\s*<\/ele>/i;

  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(xml)) !== null) {
    const attrs = match[1] || '';
    const inner = match[2] || '';
    const latMatch = latRe.exec(attrs);
    const lonMatch = lonRe.exec(attrs);
    if (!latMatch || !lonMatch) continue;
    const lat = Number(latMatch[1]);
    const lng = Number(lonMatch[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    const eleMatch = inner ? eleRe.exec(inner) : null;
    const eleNum = eleMatch ? Number(eleMatch[1]) : undefined;
    points.push({
      lng,
      lat,
      ele: eleNum !== undefined && Number.isFinite(eleNum) ? eleNum : undefined,
    });
  }
  return points;
}

/**
 * Pure string-based GPX parser (works in both Node/Vitest and browsers without DOMParser).
 * Computes distance & smoothed elevation gain and matches the nearest start/end rail hubs.
 */
export function parseGpxImport(
  xmlText: string,
  graphNodes: KnowledgeNode[] = []
): { ok: true; track: ImportedGpxTrack } | { ok: false; error: string } {
  const trimmed = xmlText.trim();
  if (!trimmed || !/<gpx[\s>]/i.test(trimmed)) {
    return { ok: false, error: 'Keine gültige GPX-Datei (<gpx> fehlt).' };
  }

  const trkPts = extractPointsFromTag(trimmed, 'trkpt');
  const rawPts =
    trkPts.length >= 2
      ? trkPts
      : (() => {
          const rtePts = extractPointsFromTag(trimmed, 'rtept');
          if (rtePts.length >= 2) return rtePts;
          return extractPointsFromTag(trimmed, 'wpt');
        })();

  if (rawPts.length < 2) {
    return {
      ok: false,
      error: 'GPX-Datei enthält weniger als 2 gültige Koordinatenpunkte (<trkpt>/<rtept>).',
    };
  }

  const metaNameMatch = /<metadata[\s\S]*?<name>([\s\S]*?)<\/name>/i.exec(trimmed);
  const trkNameMatch = /<trk[\s\S]*?<name>([\s\S]*?)<\/name>/i.exec(trimmed);
  const name = decodeXmlEntities(metaNameMatch?.[1] || trkNameMatch?.[1] || 'Importierter GPX-Track');

  let distanceKmRaw = 0;
  let elevationGainRaw = 0;
  let lastRefEle: number | undefined = rawPts[0].ele;

  for (let i = 1; i < rawPts.length; i += 1) {
    const prev = rawPts[i - 1];
    const curr = rawPts[i];
    distanceKmRaw += haversineKm([prev.lng, prev.lat], [curr.lng, curr.lat]);
    if (curr.ele !== undefined) {
      if (lastRefEle !== undefined) {
        const diff = curr.ele - lastRefEle;
        if (diff >= 3) {
          elevationGainRaw += diff;
          lastRefEle = curr.ele;
        } else if (diff <= -3) {
          lastRefEle = curr.ele;
        }
      } else {
        lastRefEle = curr.ele;
      }
    }
  }

  const distanceKm = Number(Math.max(0.1, distanceKmRaw).toFixed(1));
  const elevationGainM = Math.round(elevationGainRaw);
  const durationMin = Math.max(10, Math.round((distanceKm / 17) * 60 + elevationGainM / 12));

  const coordinates = downsampleCoordinates(
    rawPts.map((p) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))] as [number, number]),
    600
  );

  const startCoord = coordinates[0];
  const endCoord = coordinates[coordinates.length - 1];
  const nearestStart = findNearestHub(startCoord, graphNodes);
  const nearestEnd = findNearestHub(endCoord, graphNodes);
  const startCountry = nearestStart.hub?.country || inferCountryBasic(startCoord);
  const endCountry = nearestEnd.hub?.country || inferCountryBasic(endCoord);
  const countries = Array.from(new Set<CountryCode>([startCountry, endCountry]));

  const departTime = '09:00';
  const totalStartMin = 9 * 60 + durationMin;
  const arriveTime = `${String(Math.floor((totalStartMin % 1440) / 60)).padStart(2, '0')}:${String(
    totalStartMin % 60
  ).padStart(2, '0')}`;
  const co2CarKg = Number(((distanceKm * 165) / 1000).toFixed(2));

  const route: ComputedRoute = {
    id: `imported-gpx-${Date.now()}`,
    label: `GPX-Import · ${name}`,
    subtitle: `${distanceKm} km Rad-Track${elevationGainM > 0 ? `, +${elevationGainM} hm` : ''} · mit Bahn-Hubs verknüpfbar`,
    legs: [
      {
        edgeId: `gpx-leg-${Date.now()}`,
        fromNodeId: 'gpx-start',
        toNodeId: 'gpx-end',
        fromLabelOverride: `Start: ${name}`,
        toLabelOverride: `Ziel: ${name}`,
        mode: 'bike',
        lineName: name,
        operator: 'Importierter GPX-Track',
        durationMin,
        distanceKm,
        elevationGainM,
        departTime,
        arriveTime,
        bikeCarriage: {
          allowed: true,
          rating: 'excellent',
          cost: '0 € · eigener GPX-Track',
          notes: 'Über Start-/Ziel-Hub mit Bahn-An- oder Rückreise verknüpfbar.',
        },
        accessibility: 'Track aus externer GPX-Datei importiert.',
        bookingProvider: 'none',
        geometry: coordinates,
        osmEnriched: true,
      },
    ],
    totalDurationMin: durationMin,
    totalDistanceKm: distanceKm,
    totalElevationGainM: elevationGainM,
    transferCount: 0,
    bikeDistanceKm: distanceKm,
    railDistanceKm: 0,
    busDistanceKm: 0,
    walkDistanceKm: 0,
    departTime,
    arriveTime,
    co2TripKg: 0,
    co2CarKg,
    co2SavedKg: co2CarKg,
    crossBorder: countries.length > 1,
    countries,
    bikeFriendlyScore: 'hoch',
    warnings: [],
  };

  return {
    ok: true,
    track: {
      name,
      pointCount: rawPts.length,
      distanceKm,
      elevationGainM,
      coordinates,
      route,
      nearestStartHub: nearestStart.hub,
      startHubDistKm: nearestStart.distKm,
      nearestEndHub: nearestEnd.hub,
      endHubDistKm: nearestEnd.distKm,
    },
  };
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsDateTime(rawValue: string): { dateIso: string; timeHHMM: string } | null {
  const cleaned = rawValue.trim();
  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(cleaned);
  if (dtMatch) {
    return {
      dateIso: `${dtMatch[1]}-${dtMatch[2]}-${dtMatch[3]}`,
      timeHHMM: `${dtMatch[4]}:${dtMatch[5]}`,
    };
  }
  const dateOnlyMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(cleaned);
  if (dateOnlyMatch) {
    return {
      dateIso: `${dateOnlyMatch[1]}-${dateOnlyMatch[2]}-${dateOnlyMatch[3]}`,
      timeHHMM: '09:00',
    };
  }
  return null;
}

function matchStationInText(text: string, graphNodes: KnowledgeNode[]): KnowledgeNode | undefined {
  const needle = text.toLowerCase().trim();
  if (!needle) return undefined;
  return graphNodes.find(
    (n) =>
      n.type === 'hub' &&
      (needle.includes(n.short_name.toLowerCase()) || needle.includes(n.name.toLowerCase()))
  );
}

/**
 * Pure RFC-5545 ICS parser (handles line unfolding and VEVENT matching against graph hubs).
 */
export function parseIcsImport(
  icsText: string,
  graphNodes: KnowledgeNode[] = []
):
  | {
      ok: true;
      events: ImportedIcsEvent[];
      primaryEvent: ImportedIcsEvent;
      matchedFrom?: KnowledgeNode;
      matchedTo?: KnowledgeNode;
    }
  | { ok: false; error: string } {
  const trimmed = icsText.trim();
  if (!trimmed || !/BEGIN:VCALENDAR/i.test(trimmed) || !/BEGIN:VEVENT/i.test(trimmed)) {
    return { ok: false, error: 'Keine gültige Kalenderdatei (.ics mit VEVENT fehlt).' };
  }

  // RFC-5545 line unfolding
  const unfolded = trimmed.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const events: ImportedIcsEvent[] = [];
  let inEvent = false;
  let current: Record<string, string> = {};

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true;
      current = {};
      continue;
    }
    if (upper === 'END:VEVENT' && inEvent) {
      inEvent = false;
      const start = current.DTSTART ? parseIcsDateTime(current.DTSTART) : null;
      const end = current.DTEND ? parseIcsDateTime(current.DTEND) : null;
      if (start) {
        let durationMin: number | undefined;
        if (end && end.dateIso === start.dateIso) {
          const [sh, sm] = start.timeHHMM.split(':').map(Number);
          const [eh, em] = end.timeHHMM.split(':').map(Number);
          const diff = eh * 60 + em - (sh * 60 + sm);
          if (diff > 0) durationMin = diff;
        }
        events.push({
          summary: unescapeIcsText(current.SUMMARY || 'Kalendertermin'),
          location: current.LOCATION ? unescapeIcsText(current.LOCATION) : undefined,
          description: current.DESCRIPTION ? unescapeIcsText(current.DESCRIPTION) : undefined,
          dateIso: start.dateIso,
          departTime: start.timeHHMM,
          arriveTime: end?.timeHHMM,
          durationMin,
        });
      }
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const rawKey = line.slice(0, colonIdx).toUpperCase();
    const baseKey = rawKey.split(';')[0];
    const value = line.slice(colonIdx + 1);
    current[baseKey] = value;
  }

  if (events.length === 0) {
    return { ok: false, error: 'Keine lesbaren Termine mit DTSTART in der .ics-Datei gefunden.' };
  }

  const primaryEvent = events[0];
  let matchedFrom: KnowledgeNode | undefined;
  let matchedTo: KnowledgeNode | undefined;

  const arrowMatch = primaryEvent.summary
    .replace(/^MODUM:\s*/i, '')
    .replace(/^Spurwechsel:\s*/i, '')
    .split(/\s*(?:→|->|–|-)\s*/);
  if (arrowMatch.length >= 2) {
    matchedFrom = matchStationInText(arrowMatch[0], graphNodes);
    matchedTo = matchStationInText(arrowMatch[1], graphNodes);
  }
  if (!matchedFrom && primaryEvent.location) {
    matchedFrom = matchStationInText(primaryEvent.location, graphNodes);
  }

  return { ok: true, events, primaryEvent, matchedFrom, matchedTo };
}
