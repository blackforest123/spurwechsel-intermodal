import type {
  BikeSurfaceProfile,
  ComputedRoute,
  KnowledgeGraph,
  KnowledgeNode,
  RouteEndpoint,
  RouteLeg,
  RoutePreference,
  TravelProfile,
} from '../types/graph';
import { findIntermodalRoutes, formatMinutes } from './router';

export const REGION_BOUNDS = {
  minLng: 6.5,
  maxLng: 9.45,
  minLat: 46.55,
  maxLat: 48.8,
};

export function isWithinPilotRegion(lng: number, lat: number): boolean {
  return (
    lng >= REGION_BOUNDS.minLng &&
    lng <= REGION_BOUNDS.maxLng &&
    lat >= REGION_BOUNDS.minLat &&
    lat <= REGION_BOUNDS.maxLat
  );
}

export function inferCountryFromCoords(lng: number, lat: number, areas?: string[]): 'DE' | 'FR' | 'CH' {
  const joined = (areas || []).join(' ').toLowerCase();
  if (joined.includes('france') || joined.includes('grand est') || joined.includes('haut-rhin') || joined.includes('bas-rhin')) {
    return 'FR';
  }
  if (joined.includes('schweiz') || joined.includes('suisse') || joined.includes('switzerland') || joined.includes('basel') || joined.includes('zürich') || joined.includes('aargau')) {
    return 'CH';
  }
  if (joined.includes('deutschland') || joined.includes('baden-württemberg')) {
    return 'DE';
  }
  if (lat < 47.57 && lng > 7.45) return 'CH';
  if (lng < 7.56 && lat > 47.58) return 'FR';
  return 'DE';
}

export function nodeToEndpoint(node: KnowledgeNode): RouteEndpoint {
  const isGraphEdgeNode = node.type === 'hub' || node.type === 'region';
  return {
    kind: isGraphEdgeNode ? 'node' : 'custom',
    id: node.id,
    name: node.name,
    shortName: node.short_name,
    subtitle: `${node.region_label} (${node.country})`,
    country: node.country,
    coordinates: node.coordinates,
    nodeId: isGraphEdgeNode ? node.id : undefined,
  };
}

export function haversineKm(a: [number, number], b: [number, number]): number {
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

/**
 * Decode Google / MOTIS encoded polyline with configurable precision (Transitous uses 7).
 */
export function decodePolyline(encoded: string, precision = 7): [number, number][] {
  const factor = Math.pow(10, precision);
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coords.push([lng / factor, lat / factor]);
  }
  return coords;
}

export async function searchRegionalPlaces(
  query: string,
  graphNodes: KnowledgeNode[],
  customNodes: KnowledgeNode[]
): Promise<RouteEndpoint[]> {
  const q = query.trim().toLowerCase();
  const routableLocal = [
    ...graphNodes.filter((n) => n.type === 'hub' || n.type === 'region' || n.type === 'poi'),
    ...customNodes,
  ];

  const localMatches = routableLocal
    .filter(
      (n) =>
        !q ||
        n.name.toLowerCase().includes(q) ||
        n.short_name.toLowerCase().includes(q) ||
        n.region_label.toLowerCase().includes(q)
    )
    .slice(0, 6)
    .map(nodeToEndpoint);

  if (q.length < 2) {
    return localMatches;
  }

  const remoteResults: RouteEndpoint[] = [];
  const seenKeys = new Set(localMatches.map((m) => m.name.toLowerCase()));

  try {
    const url = new URL('https://api.transitous.org/api/v1/geocode');
    url.searchParams.set('text', query.trim());
    url.searchParams.set('place', '47.92,7.78');
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const items = await res.json();
      if (Array.isArray(items)) {
        const sortedItems = [...items].sort((a, b) => {
          const score = (it: { type?: string }) =>
            it?.type === 'PLACE' ? 0 : it?.type === 'STOP' ? 1 : 2;
          return score(a) - score(b);
        });
        for (const item of sortedItems) {
          const lat = Number(item.lat);
          const lon = Number(item.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          if (!isWithinPilotRegion(lon, lat)) continue;

          const name = String(item.name || '').trim();
          if (!name) continue;
          const areaNames: string[] = Array.isArray(item.areas)
            ? item.areas.map((a: { name?: string }) => String(a?.name || '')).filter(Boolean)
            : [];
          const country = inferCountryFromCoords(lon, lat, areaNames);
          const areaSuffix = areaNames.slice(0, 2).join(', ');
          const dedupeKey = `${name.toLowerCase()}|${Math.round(lat * 100)}|${Math.round(lon * 100)}`;
          if (seenKeys.has(dedupeKey) || seenKeys.has(name.toLowerCase())) continue;
          seenKeys.add(dedupeKey);

          remoteResults.push({
            kind: 'custom',
            id: `custom:${lon.toFixed(4)},${lat.toFixed(4)}`,
            name,
            shortName: name.length > 24 ? `${name.slice(0, 22)}…` : name,
            subtitle: `${item.type === 'STOP' ? 'Haltestelle' : 'Ort'} · ${areaSuffix || country}`,
            country,
            coordinates: [lon, lat],
          });

          if (remoteResults.length >= 6) break;
        }
      }
    }
  } catch {
    // Graceful fallback to local matches
  }

  return [...localMatches, ...remoteResults].slice(0, 9);
}

export async function reverseGeocodeRegionalPoint(
  lng: number,
  lat: number
): Promise<RouteEndpoint> {
  let name = `Ort (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  let areaLabel = 'Kartenpunkt';
  let country = inferCountryFromCoords(lng, lat);

  try {
    const url = new URL('https://api.transitous.org/api/v1/reverse-geocode');
    url.searchParams.set('place', `${lat.toFixed(5)},${lng.toFixed(5)}`);
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const items = await res.json();
      if (Array.isArray(items) && items.length > 0) {
        const best =
          items.find((it: { type?: string }) => it.type === 'STOP') ||
          items.find((it: { type?: string }) => it.type === 'PLACE') ||
          items[0];
        if (best?.name) {
          name = String(best.name);
        }
        const areaNames: string[] = Array.isArray(best?.areas)
          ? best.areas.map((a: { name?: string }) => String(a?.name || '')).filter(Boolean)
          : [];
        if (areaNames.length > 0) {
          areaLabel = areaNames.slice(0, 2).join(', ');
          country = inferCountryFromCoords(lng, lat, areaNames);
        }
      }
    }
  } catch {
    // Keep coordinate fallback
  }

  return {
    kind: 'custom',
    id: `custom:${lng.toFixed(4)},${lat.toFixed(4)}`,
    name,
    shortName: name.length > 24 ? `${name.slice(0, 22)}…` : name,
    subtitle: `${areaLabel} (${country})`,
    country,
    coordinates: [lng, lat],
  };
}

interface OsmBikeSegment {
  coordinates: [number, number][];
  distanceKm: number;
  elevationGainM: number;
  durationMin: number;
  osmEnriched: boolean;
}

async function fetchBikeOrWalkSegment(
  from: [number, number],
  to: [number, number],
  mode: 'bike' | 'walk',
  bikeSurfaceProfile: BikeSurfaceProfile = 'trekking'
): Promise<OsmBikeSegment> {
  const crowKm = haversineKm(from, to);
  const estKm = Number(Math.max(0.4, crowKm * 1.28).toFixed(1));
  const fallbackSpeedKmh = mode === 'bike' ? 16.5 : 4.6;
  const fallback: OsmBikeSegment = {
    coordinates: [from, to],
    distanceKm: estKm,
    elevationGainM: Math.round(estKm * 12),
    durationMin: Math.max(4, Math.round((estKm / fallbackSpeedKmh) * 60)),
    osmEnriched: false,
  };

  if (crowKm < 0.15) {
    return {
      coordinates: [from, to],
      distanceKm: 0.2,
      elevationGainM: 0,
      durationMin: 3,
      osmEnriched: false,
    };
  }

  try {
    const { fetchResilientOsmRoute, mapBikeProfileToBrouter } = await import('./osmBikeRouting');
    const brouterProfile = mode === 'bike' ? mapBikeProfileToBrouter(bikeSurfaceProfile) : 'shortest';
    const resolved = await fetchResilientOsmRoute(from, to, mode, brouterProfile);
    if (!resolved) return fallback;
    return {
      coordinates: resolved.coordinates,
      distanceKm: resolved.distanceKm,
      elevationGainM: resolved.elevationGainM,
      durationMin: resolved.durationMin,
      osmEnriched: true,
    };
  } catch {
    return fallback;
  }
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 9 * 60 + 15;
  return ((h * 60 + m) % 1440 + 1440) % 1440;
}

function findClosestHubs(coords: [number, number], graph: KnowledgeGraph, count: number): KnowledgeNode[] {
  return graph.nodes
    .filter((n) => n.is_core_hub || n.type === 'region')
    .map((node) => ({
      node,
      dist: haversineKm(coords, node.coordinates) * (node.is_core_hub ? 1.0 : 1.15),
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, count)
    .map((x) => x.node);
}

function findBestHubPair(
  from: RouteEndpoint,
  to: RouteEndpoint,
  graph: KnowledgeGraph,
  departureTime: string,
  profile: TravelProfile,
  preference: RoutePreference
): { entry: KnowledgeNode; exit: KnowledgeNode } | null {
  const entryCandidates =
    from.kind === 'node' && from.nodeId
      ? graph.nodes.filter((n) => n.id === from.nodeId)
      : findClosestHubs(from.coordinates, graph, 3);
  const exitCandidates =
    to.kind === 'node' && to.nodeId
      ? graph.nodes.filter((n) => n.id === to.nodeId)
      : findClosestHubs(to.coordinates, graph, 2);

  const minPerKm = profile === 'walk' ? 14 : 4.2;
  let bestPair: { entry: KnowledgeNode; exit: KnowledgeNode } | null = null;
  let bestScore = Infinity;

  for (const entry of entryCandidates) {
    for (const exit of exitCandidates) {
      if (entry.id === exit.id) continue;
      const backbone = findIntermodalRoutes(graph, {
        fromId: entry.id,
        toId: exit.id,
        departureTime,
        profile,
        preference,
      })[0];
      if (!backbone) continue;

      const firstKm = from.kind === 'custom' ? haversineKm(from.coordinates, entry.coordinates) * 1.24 : 0;
      const lastKm = to.kind === 'custom' ? haversineKm(exit.coordinates, to.coordinates) * 1.24 : 0;
      const score = firstKm * minPerKm + backbone.totalDurationMin + lastKm * minPerKm;
      if (score < bestScore) {
        bestScore = score;
        bestPair = { entry, exit };
      }
    }
  }

  return bestPair;
}

async function fetchDirectTransitousRoute(
  from: RouteEndpoint,
  to: RouteEndpoint,
  travelDate: string,
  departureTime: string,
  profile: TravelProfile
): Promise<ComputedRoute | null> {
  try {
    const [, m] = travelDate.split('-').map(Number);
    const offset = m > 3 && m < 10 ? '+02:00' : '+01:00';
    const isoTime = new Date(`${travelDate}T${departureTime}:00${offset}`).toISOString();

    const url = new URL('https://api.transitous.org/api/v1/plan');
    url.searchParams.set('fromPlace', `${from.coordinates[1]},${from.coordinates[0]}`);
    url.searchParams.set('toPlace', `${to.coordinates[1]},${to.coordinates[0]}`);
    url.searchParams.set('time', isoTime);
    url.searchParams.set('numItineraries', '2');
    url.searchParams.set(
      'transitModes',
      'RAIL,REGIONAL_RAIL,REGIONAL_FAST_RAIL,LONG_DISTANCE,SUBWAY,METRO,TRAM,BUS'
    );

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const data = await res.json();
    const itin = Array.isArray(data?.itineraries) ? data.itineraries[0] : null;
    if (!itin || !Array.isArray(itin.legs) || itin.legs.length === 0) return null;

    const berlinFmt = new Intl.DateTimeFormat('de-DE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Europe/Berlin',
    });

    const legs: RouteLeg[] = [];
    let railKm = 0;
    let busKm = 0;
    let walkKm = 0;
    let hasBus = false;

    for (let i = 0; i < itin.legs.length; i++) {
      const raw = itin.legs[i];
      const rawMode = String(raw.mode || 'WALK').toUpperCase();
      // Skip tiny 0-minute internal transfer walks on the timeline
      const durMin = Math.max(1, Math.round((Number(raw.duration) || 60) / 60));
      if (rawMode === 'WALK' && durMin <= 2 && i > 0 && i < itin.legs.length - 1) {
        continue;
      }

      const mode: RouteLeg['mode'] =
        rawMode === 'BUS' || rawMode === 'COACH'
          ? 'bus'
          : rawMode === 'METRO' || rawMode === 'SUBWAY' || rawMode === 'TRAM'
            ? 'sbahn'
            : rawMode === 'WALK'
              ? 'walk'
              : 'rail';

      const fromCoord: [number, number] = [Number(raw.from?.lon), Number(raw.from?.lat)];
      const toCoord: [number, number] = [Number(raw.to?.lon), Number(raw.to?.lat)];
      const geom: [number, number][] = raw.legGeometry?.points
        ? decodePolyline(raw.legGeometry.points, Number(raw.legGeometry.precision) || 7)
        : [fromCoord, toCoord];

      let distKm = 0;
      for (let g = 1; g < geom.length; g++) {
        distKm += haversineKm(geom[g - 1], geom[g]);
      }
      distKm = Number(Math.max(0.2, distKm).toFixed(1));

      if (mode === 'rail' || mode === 'sbahn') railKm += distKm;
      if (mode === 'bus') {
        busKm += distKm;
        hasBus = true;
      }
      if (mode === 'walk') walkKm += distKm;

      const fromName =
        raw.from?.name === 'START' ? from.name : String(raw.from?.name || from.shortName);
      const toName = raw.to?.name === 'END' ? to.name : String(raw.to?.name || to.shortName);

      legs.push({
        edgeId: `live-${i}-${rawMode}`,
        fromNodeId: i === 0 ? from.id : `live-stop-${i}`,
        toNodeId: i === itin.legs.length - 1 ? to.id : `live-stop-${i + 1}`,
        fromLabelOverride: fromName,
        toLabelOverride: toName,
        mode,
        lineName:
          raw.routeShortName
            ? `${raw.routeShortName}${raw.from?.track ? ` (Gleis ${raw.from.track})` : ''}`
            : mode === 'walk'
              ? 'Fußweg / Zugang'
              : 'Regionalverkehr',
        operator: String(raw.agencyName || 'Live ÖPNV (DE/FR/CH)'),
        durationMin: durMin,
        distanceKm: distKm,
        elevationGainM: 0,
        departTime: berlinFmt.format(new Date(raw.startTime)),
        arriveTime: berlinFmt.format(new Date(raw.endTime)),
        bikeCarriage:
          mode === 'bus'
            ? {
                allowed: false,
                rating: 'restricted',
                cost: 'Bus: Fahrradmitnahme vorab prüfen',
                notes: 'In Regionalbussen ist die Fahrradmitnahme oft eingeschränkt oder nicht garantiert.',
              }
            : mode === 'walk'
              ? {
                  allowed: true,
                  rating: 'excellent',
                  cost: 'Frei begehbar',
                  notes: 'Zugangsweg zur Haltestelle.',
                }
              : {
                  allowed: true,
                  rating: 'good',
                  cost: 'Regional-/Fernverkehr (DE/CH/FR-Tarif)',
                  notes: 'Live-ÖPNV-Verbindung über DB/DELFI, SBB & SNCF.',
                },
        accessibility: 'Live-Fahrplandaten – lokale Aufzugs- und Umstiegshinweise prüfen.',
        bookingProvider: from.country === 'CH' || to.country === 'CH' ? 'sbb' : 'db',
        geometry: geom,
        liveTransit: true,
      });
    }

    if (legs.length === 0) return null;

    const totalDistanceKm = Number((railKm + busKm + walkKm).toFixed(1));
    const totalDurationMin = Math.max(1, Math.round((Number(itin.duration) || 0) / 60));
    const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
    const co2TripKg = Number(((railKm * 28 + busKm * 75) / 1000).toFixed(2));
    const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));
    const countries = Array.from(new Set([from.country, to.country])) as Array<'DE' | 'FR' | 'CH'>;

    const warnings: string[] = [];
    if (profile === 'bike' && hasBus) {
      warnings.push(
        'Diese Live-ÖPNV-Verbindung nutzt mindestens einen Bus – für Fahrräder besser die Bahn+Rad-Option prüfen.'
      );
    }

    return {
      id: `live-free-${from.id}-${to.id}`,
      label: 'Live-ÖPNV · Tür zu Tür (DE/FR/CH)',
      subtitle: 'Direkt berechnete Echtzeit-Verbindung aus offenen Fahrplandaten',
      legs,
      totalDurationMin,
      totalDistanceKm,
      totalElevationGainM: 0,
      transferCount: Math.max(0, legs.filter((l) => l.mode !== 'walk').length - 1),
      bikeDistanceKm: 0,
      railDistanceKm: Number(railKm.toFixed(1)),
      busDistanceKm: Number(busKm.toFixed(1)),
      walkDistanceKm: Number(walkKm.toFixed(1)),
      departTime: legs[0].departTime,
      arriveTime: legs[legs.length - 1].arriveTime,
      co2TripKg,
      co2CarKg,
      co2SavedKg,
      crossBorder: countries.length > 1,
      countries,
      bikeFriendlyScore: hasBus && profile === 'bike' ? 'eingeschränkt' : 'mittel',
      warnings,
      isFreeRoute: true,
    };
  } catch {
    return null;
  }
}

async function buildLiveRailPlusBikeLastMile(
  liveTransitRoute: ComputedRoute | null,
  to: RouteEndpoint,
  profile: TravelProfile,
  bikeSurfaceProfile: BikeSurfaceProfile = 'trekking'
): Promise<ComputedRoute | null> {
  if (!liveTransitRoute || profile === 'walk') return null;

  let lastRailIdx = -1;
  for (let i = liveTransitRoute.legs.length - 1; i >= 0; i--) {
    const m = liveTransitRoute.legs[i].mode;
    if (m === 'rail' || m === 'sbahn') {
      lastRailIdx = i;
      break;
    }
  }
  if (lastRailIdx < 0) return null;

  const trailingLegs = liveTransitRoute.legs.slice(lastRailIdx + 1);
  if (trailingLegs.length === 0) return null;
  const hasTrailingBus = trailingLegs.some((l) => l.mode === 'bus');
  const trailingDist = trailingLegs.reduce((s, l) => s + l.distanceKm, 0);
  if (!hasTrailingBus && trailingDist < 0.8) return null;

  const lastRailLeg = liveTransitRoute.legs[lastRailIdx];
  const exitCoords = lastRailLeg.geometry[lastRailLeg.geometry.length - 1];
  if (!exitCoords) return null;

  const crowKm = haversineKm(exitCoords, to.coordinates);
  if (crowKm < 0.4 || crowKm > 45) return null;

  const bikeSeg = await fetchBikeOrWalkSegment(exitCoords, to.coordinates, 'bike', bikeSurfaceProfile);
  const keptLegs = liveTransitRoute.legs.slice(0, lastRailIdx + 1);
  const exitStationName = lastRailLeg.toLabelOverride || 'Zielbahnhof';

  const railArrMin = parseMinutes(lastRailLeg.arriveTime);
  const transferMin = 7;
  const bikeDepMin = railArrMin + transferMin;
  const bikeArrMin = bikeDepMin + bikeSeg.durationMin;

  const bikeLeg: RouteLeg = {
    edgeId: `live-lastmile-bike-${to.id}`,
    fromNodeId: lastRailLeg.toNodeId,
    toNodeId: to.id,
    fromLabelOverride: exitStationName,
    toLabelOverride: to.name,
    mode: 'bike',
    lineName: `Letzte Meile per Rad ab ${exitStationName}`,
    operator: bikeSeg.osmEnriched ? 'OpenStreetMap Radroute' : 'Direkte Schätzung',
    durationMin: bikeSeg.durationMin,
    distanceKm: bikeSeg.distanceKm,
    elevationGainM: bikeSeg.elevationGainM,
    departTime: formatMinutes(bikeDepMin),
    arriveTime: formatMinutes(bikeArrMin),
    bikeCarriage: {
      allowed: true,
      rating: 'excellent',
      cost: '0 € · statt Regionalbus',
      notes: `Ersetzt den Bus-Abschnitt ab ${exitStationName} durch eine direkte Rad-Etappe bis ${to.name}.`,
    },
    accessibility: 'Öffentliche Rad- und Wirtschaftswege.',
    bookingProvider: 'none',
    geometry: bikeSeg.coordinates,
    osmEnriched: bikeSeg.osmEnriched,
    transferBefore: {
      hubId: lastRailLeg.toNodeId,
      hubName: exitStationName,
      bufferMin: transferMin,
      elevatorStatus: 'step_free',
      elevatorNotes: `Ausstieg in ${exitStationName} & Start der letzten Rad-Meile.`,
      bikeRating: 4.5,
    },
  };

  const legs = [...keptLegs, bikeLeg];
  const railDistanceKm = Number(
    legs
      .filter((l) => l.mode === 'rail' || l.mode === 'sbahn')
      .reduce((s, l) => s + l.distanceKm, 0)
      .toFixed(1)
  );
  const busDistanceKm = Number(
    legs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const walkDistanceKm = Number(
    legs.filter((l) => l.mode === 'walk').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
  );
  const bikeDistanceKm = bikeSeg.distanceKm;
  const totalDistanceKm = Number(
    (railDistanceKm + busDistanceKm + walkDistanceKm + bikeDistanceKm).toFixed(1)
  );
  const startMin = parseMinutes(legs[0].departTime);
  const totalDurationMin = Math.max(10, (bikeArrMin - startMin + 1440) % 1440);
  const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
  const co2TripKg = Number(((railDistanceKm * 28 + busDistanceKm * 75) / 1000).toFixed(2));
  const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));

  return {
    id: `live-rail-bike-${to.id}`,
    label: `Empfohlen · Live-Bahn + Rad ab ${exitStationName.split(' ')[0]}`,
    subtitle: `Echte Bahnverbindung bis ${exitStationName}, dann ${bikeSeg.distanceKm} km per Rad statt Bus`,
    legs,
    totalDurationMin,
    totalDistanceKm,
    totalElevationGainM: bikeSeg.elevationGainM,
    transferCount: Math.max(1, legs.filter((l) => l.mode !== 'walk').length - 1),
    bikeDistanceKm,
    railDistanceKm,
    busDistanceKm,
    walkDistanceKm,
    departTime: legs[0].departTime,
    arriveTime: bikeLeg.arriveTime,
    co2TripKg,
    co2CarKg,
    co2SavedKg,
    crossBorder: liveTransitRoute.crossBorder,
    countries: liveTransitRoute.countries,
    bikeFriendlyScore: busDistanceKm > 0 ? 'mittel' : 'hoch',
    warnings: [],
    isFreeRoute: true,
  };
}

export async function computeFreeIntermodalRoutes(
  graph: KnowledgeGraph,
  from: RouteEndpoint,
  to: RouteEndpoint,
  departureTime: string,
  travelDate: string,
  profile: TravelProfile,
  preference: RoutePreference,
  bikeSurfaceProfile: BikeSurfaceProfile = 'trekking'
): Promise<ComputedRoute[]> {
  if (from.id === to.id) return [];

  // Fast synchronous path when both endpoints are curated Knowledge Graph nodes with edges
  if (from.kind === 'node' && to.kind === 'node' && from.nodeId && to.nodeId) {
    const curated = findIntermodalRoutes(graph, {
      fromId: from.nodeId,
      toId: to.nodeId,
      departureTime,
      profile,
      preference,
    });
    if (curated.length > 0) return curated;
  }

  const results: ComputedRoute[] = [];
  const activeMode: 'bike' | 'walk' = profile === 'walk' ? 'walk' : 'bike';
  const directCrowKm = haversineKm(from.coordinates, to.coordinates);
  const startMin = parseMinutes(departureTime);

  // 1. Intermodal Knowledge-Graph Route: Optimal Hub Pair (First-Mile + Rail Backbone + Last-Mile)
  const hubPair =
    directCrowKm > 6
      ? findBestHubPair(from, to, graph, departureTime, profile, preference)
      : null;
  const entry = hubPair ? { node: hubPair.entry } : null;
  const exit = hubPair ? { node: hubPair.exit } : null;

  const shouldBuildHubBridge = Boolean(entry && exit);

  // Run resilient OSM segments + Direct Bike + Live Door-to-Door Transit in parallel!
  const [firstMileSeg, lastMileSeg, directBikeSeg, liveTransitRoute] = await Promise.all([
    shouldBuildHubBridge && entry && entry.node.id !== from.id
      ? fetchBikeOrWalkSegment(from.coordinates, entry.node.coordinates, activeMode, bikeSurfaceProfile)
      : Promise.resolve(null),
    shouldBuildHubBridge && exit && exit.node.id !== to.id
      ? fetchBikeOrWalkSegment(exit.node.coordinates, to.coordinates, activeMode, bikeSurfaceProfile)
      : Promise.resolve(null),
    directCrowKm <= 115
      ? fetchBikeOrWalkSegment(from.coordinates, to.coordinates, activeMode, bikeSurfaceProfile)
      : Promise.resolve(null),
    fetchDirectTransitousRoute(from, to, travelDate, departureTime, profile),
  ]);

  const liveRailBikeRoute = await buildLiveRailPlusBikeLastMile(
    liveTransitRoute,
    to,
    profile,
    bikeSurfaceProfile
  );
  let hubBridgeRoute: ComputedRoute | null = null;

  if (shouldBuildHubBridge && entry && exit) {
    let cursorMin = startMin;
    const legs: RouteLeg[] = [];
    const warnings: string[] = [];
    const countries = new Set<'DE' | 'FR' | 'CH'>([from.country, to.country]);

    if (firstMileSeg) {
      const dep = formatMinutes(cursorMin);
      cursorMin += firstMileSeg.durationMin;
      const arr = formatMinutes(cursorMin);
      legs.push({
        edgeId: `first-mile-${from.id}-${entry.node.id}`,
        fromNodeId: from.id,
        toNodeId: entry.node.id,
        fromLabelOverride: from.name,
        toLabelOverride: entry.node.name,
        mode: activeMode,
        lineName:
          activeMode === 'bike'
            ? `Anfahrt per Rad zum Hub ${entry.node.short_name}`
            : `Fußweg zum Hub ${entry.node.short_name}`,
        operator: firstMileSeg.osmEnriched ? 'OpenStreetMap (BRouter)' : 'Direkte Schätzung',
        durationMin: firstMileSeg.durationMin,
        distanceKm: firstMileSeg.distanceKm,
        elevationGainM: firstMileSeg.elevationGainM,
        departTime: dep,
        arriveTime: arr,
        bikeCarriage: {
          allowed: true,
          rating: 'excellent',
          cost: 'Frei befahrbar',
          notes: `Individuelle First-Mile bis ${entry.node.name}.`,
        },
        accessibility: 'Offenes Straßen- und Radwegenetz.',
        bookingProvider: 'none',
        geometry: firstMileSeg.coordinates,
        osmEnriched: firstMileSeg.osmEnriched,
      });
    }

    const transferAtEntry = firstMileSeg
      ? entry.node.recommended_transfer_min[profile] ?? 8
      : 0;
    cursorMin += transferAtEntry;

    const backboneRoutes = findIntermodalRoutes(graph, {
      fromId: entry.node.id,
      toId: exit.node.id,
      departureTime: formatMinutes(cursorMin),
      profile,
      preference,
    });

    const backbone = backboneRoutes[0];
    if (backbone) {
      backbone.countries.forEach((c) => countries.add(c));
      warnings.push(...backbone.warnings);

      backbone.legs.forEach((leg, idx) => {
        if (idx === 0 && firstMileSeg) {
          legs.push({
            ...leg,
            transferBefore: {
              hubId: entry.node.id,
              hubName: entry.node.name,
              bufferMin: transferAtEntry,
              elevatorStatus: entry.node.elevator_status,
              elevatorNotes: entry.node.elevator_notes,
              bikeRating: entry.node.bike_transfer_rating,
            },
          });
        } else {
          legs.push(leg);
        }
      });

      cursorMin = parseMinutes(backbone.arriveTime);

      if (lastMileSeg) {
        const transferAtExit = exit.node.recommended_transfer_min[profile] ?? 6;
        cursorMin += transferAtExit;
        const dep = formatMinutes(cursorMin);
        cursorMin += lastMileSeg.durationMin;
        const arr = formatMinutes(cursorMin);

        legs.push({
          edgeId: `last-mile-${exit.node.id}-${to.id}`,
          fromNodeId: exit.node.id,
          toNodeId: to.id,
          fromLabelOverride: exit.node.name,
          toLabelOverride: to.name,
          mode: activeMode,
          lineName:
            activeMode === 'bike'
              ? `Weiterfahrt per Rad ab ${exit.node.short_name}`
              : `Wander-/Fußweg ab ${exit.node.short_name}`,
          operator: lastMileSeg.osmEnriched ? 'OpenStreetMap (BRouter)' : 'Direkte Schätzung',
          durationMin: lastMileSeg.durationMin,
          distanceKm: lastMileSeg.distanceKm,
          elevationGainM: lastMileSeg.elevationGainM,
          departTime: dep,
          arriveTime: arr,
          bikeCarriage: {
            allowed: true,
            rating: 'excellent',
            cost: 'Frei befahrbar',
            notes: `Individuelle Last-Mile ab ${exit.node.name} bis ${to.name}.`,
          },
          accessibility: 'Offenes Rad- und Wegenetz.',
          bookingProvider: 'none',
          geometry: lastMileSeg.coordinates,
          osmEnriched: lastMileSeg.osmEnriched,
          transferBefore: {
            hubId: exit.node.id,
            hubName: exit.node.name,
            bufferMin: transferAtExit,
            elevatorStatus: exit.node.elevator_status,
            elevatorNotes: exit.node.elevator_notes,
            bikeRating: exit.node.bike_transfer_rating,
          },
        });
      }

      const totalDistanceKm = Number(legs.reduce((s, l) => s + l.distanceKm, 0).toFixed(1));
      const bikeDistanceKm = Number(
        legs.filter((l) => l.mode === 'bike').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
      );
      const railDistanceKm = Number(
        legs
          .filter((l) => l.mode === 'rail' || l.mode === 'sbahn')
          .reduce((s, l) => s + l.distanceKm, 0)
          .toFixed(1)
      );
      const busDistanceKm = Number(
        legs.filter((l) => l.mode === 'bus').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
      );
      const walkDistanceKm = Number(
        legs.filter((l) => l.mode === 'walk').reduce((s, l) => s + l.distanceKm, 0).toFixed(1)
      );
      const totalElevationGainM = legs.reduce((s, l) => s + l.elevationGainM, 0);
      const totalDurationMin = Math.max(10, (cursorMin - startMin + 1440) % 1440);
      const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
      const co2TripKg = Number(((railDistanceKm * 28 + busDistanceKm * 75) / 1000).toFixed(2));
      const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));
      const transferCount = legs.filter((l) => Boolean(l.transferBefore)).length;

      const isLongLastMile = (lastMileSeg?.distanceKm || 0) > 28;
      hubBridgeRoute = {
        id: `free-intermodal-${from.id}-${to.id}`,
        label: isLongLastMile
          ? `Sportlich · Bahn bis ${exit.node.short_name} + ${lastMileSeg?.distanceKm} km Rad`
          : `Empfohlen · Bahn + ${activeMode === 'bike' ? 'Rad' : 'Fuß'} (via Hubs)`,
        subtitle: `Kombiniert lokale An-/Abfahrt mit geprüften Hubs (${entry.node.short_name} → ${exit.node.short_name})`,
        legs,
        totalDurationMin,
        totalDistanceKm,
        totalElevationGainM,
        transferCount,
        bikeDistanceKm,
        railDistanceKm,
        busDistanceKm,
        walkDistanceKm,
        departTime: legs[0].departTime,
        arriveTime: legs[legs.length - 1].arriveTime,
        co2TripKg,
        co2CarKg,
        co2SavedKg,
        crossBorder: countries.size > 1,
        countries: Array.from(countries),
        bikeFriendlyScore: backbone.bikeFriendlyScore,
        warnings: Array.from(new Set(warnings)),
        isFreeRoute: true,
      };
    }
  }

  const hubBikeKm = hubBridgeRoute?.bikeDistanceKm ?? Infinity;
  const liveRailBikeKm = liveRailBikeRoute?.bikeDistanceKm ?? Infinity;

  if (liveRailBikeRoute && liveRailBikeKm + 8 < hubBikeKm) {
    results.push(liveRailBikeRoute);
    if (hubBridgeRoute) results.push(hubBridgeRoute);
  } else {
    if (hubBridgeRoute) results.push(hubBridgeRoute);
    if (liveRailBikeRoute) results.push(liveRailBikeRoute);
  }

  // 2. Live Door-to-Door ÖPNV option (DE / FR / CH)
  if (liveTransitRoute) {
    results.push(liveTransitRoute);
  }

  // 3. Direct OSM Bike / Walk route
  if (directBikeSeg) {
    const arriveTime = formatMinutes(startMin + directBikeSeg.durationMin);
    const co2CarKg = Number(((directBikeSeg.distanceKm * 165) / 1000).toFixed(2));
    const countries = Array.from(new Set([from.country, to.country])) as Array<'DE' | 'FR' | 'CH'>;

    results.push({
      id: `free-direct-${activeMode}-${from.id}-${to.id}`,
      label: activeMode === 'bike' ? 'Aktiv · Direkt per Rad (OSM)' : 'Aktiv · Direkt zu Fuß',
      subtitle: directBikeSeg.osmEnriched
        ? 'Metergenaue OpenStreetMap-Radroute inkl. Höhenprofil'
        : 'Direkte Streckenschätzung ohne Umstieg',
      legs: [
        {
          edgeId: `direct-${activeMode}-${from.id}-${to.id}`,
          fromNodeId: from.id,
          toNodeId: to.id,
          fromLabelOverride: from.name,
          toLabelOverride: to.name,
          mode: activeMode,
          lineName:
            activeMode === 'bike'
              ? 'Direkte Radroute (OpenStreetMap)'
              : 'Direkter Fußweg',
          operator: directBikeSeg.osmEnriched ? 'BRouter OSM Trekking' : 'Direktroute',
          durationMin: directBikeSeg.durationMin,
          distanceKm: directBikeSeg.distanceKm,
          elevationGainM: directBikeSeg.elevationGainM,
          departTime: departureTime,
          arriveTime,
          bikeCarriage: {
            allowed: true,
            rating: 'excellent',
            cost: '0 € · 100 % emissionsfrei',
            notes: 'Direkt ohne Umstieg auf verkehrsarmen Wegen.',
          },
          accessibility: 'Öffentliche Rad- und Wirtschaftswege.',
          bookingProvider: 'none',
          geometry: directBikeSeg.coordinates,
          osmEnriched: directBikeSeg.osmEnriched,
        },
      ],
      totalDurationMin: directBikeSeg.durationMin,
      totalDistanceKm: directBikeSeg.distanceKm,
      totalElevationGainM: directBikeSeg.elevationGainM,
      transferCount: 0,
      bikeDistanceKm: activeMode === 'bike' ? directBikeSeg.distanceKm : 0,
      railDistanceKm: 0,
      busDistanceKm: 0,
      walkDistanceKm: activeMode === 'walk' ? directBikeSeg.distanceKm : 0,
      departTime: departureTime,
      arriveTime,
      co2TripKg: 0,
      co2CarKg,
      co2SavedKg: co2CarKg,
      crossBorder: countries.length > 1,
      countries,
      bikeFriendlyScore: 'hoch',
      warnings: [],
      isFreeRoute: true,
    });
  }

  return results;
}
