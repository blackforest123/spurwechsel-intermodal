import type {
  CountryCode,
  ComputedRoute,
  KnowledgeEdge,
  KnowledgeGraph,
  KnowledgeNode,
  RouteLeg,
  RoutePreference,
  TravelProfile,
} from '../types/graph';

interface DirectedEdge {
  edge: KnowledgeEdge;
  from: string;
  to: string;
  geometry: [number, number][];
}

export interface RouteQuery {
  fromId: string;
  toId: string;
  departureTime: string; // "HH:MM"
  profile: TravelProfile;
  preference: RoutePreference;
}

function parseMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 9 * 60 + 15;
  return ((h * 60 + m) % 1440 + 1440) % 1440;
}

export function formatMinutes(totalMin: number): string {
  const normalized = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function buildAdjacency(graph: KnowledgeGraph): Map<string, DirectedEdge[]> {
  const adj = new Map<string, DirectedEdge[]>();
  for (const node of graph.nodes) {
    adj.set(node.id, []);
  }
  for (const edge of graph.edges) {
    adj.get(edge.from)?.push({
      edge,
      from: edge.from,
      to: edge.to,
      geometry: edge.geometry,
    });
    if (edge.bidirectional) {
      adj.get(edge.to)?.push({
        edge,
        from: edge.to,
        to: edge.from,
        geometry: [...edge.geometry].reverse(),
      });
    }
  }
  return adj;
}

function isSameContinuousLine(prev: KnowledgeEdge | null, next: KnowledgeEdge): boolean {
  if (!prev) return false;
  if (prev.mode !== next.mode) return false;
  if (prev.mode === 'bike' || prev.mode === 'walk') return true;
  if (prev.mode !== 'rail' && prev.mode !== 'sbahn') return false;
  return prev.line_name === next.line_name;
}

function computeEdgeWeight(
  edge: KnowledgeEdge,
  prevEdge: KnowledgeEdge | null,
  hubNode: KnowledgeNode | undefined,
  profile: TravelProfile,
  preference: RoutePreference,
  penalizedEdgeIds: Set<string>
): number | null {
  // Hard mode rules per profile
  if (profile === 'walk' && edge.mode === 'bike') {
    return null;
  }
  if (profile === 'accessible' && edge.mode === 'walk' && edge.elevation_gain_m > 250) {
    return null;
  }

  let cost = edge.duration_min;

  // Profile-specific weights
  if (profile === 'bike') {
    if (edge.mode === 'bus' && !edge.bike_carriage.allowed) {
      // Allow only as fallback / heavily penalized unless exploring alternatives
      cost += 95;
    } else if (edge.mode === 'walk') {
      cost += 50;
    } else if (edge.mode === 'bike') {
      cost *= preference === 'scenic_bike' ? 0.62 : 0.92;
    } else if (edge.mode === 'sbahn' || edge.mode === 'rail') {
      cost *= preference === 'scenic_bike' ? 1.35 : 0.95;
    }
  } else if (profile === 'accessible') {
    if (edge.mode === 'bike') {
      // Accessible profile can still use flat paved bike/trailer paths if needed, slight penalty
      cost += edge.elevation_gain_m > 120 ? 110 : 25;
    }
    if (hubNode && hubNode.elevator_status === 'caution') {
      cost += 18;
    }
  } else {
    // walk profile
    if (edge.mode === 'walk') {
      cost *= preference === 'scenic_bike' ? 0.72 : 1.05;
    }
  }

  if (preference === 'fastest') {
    cost = edge.duration_min;
    if (profile === 'bike' && edge.mode === 'bus' && !edge.bike_carriage.allowed) {
      cost += 65;
    }
  }

  // Add realistic transfer penalty when changing line or mode
  if (prevEdge && !isSameContinuousLine(prevEdge, edge) && hubNode) {
    const transferMin = hubNode.recommended_transfer_min[profile] ?? 6;
    cost += transferMin * 1.4;
    if (profile === 'bike' && hubNode.bike_transfer_rating < 4.0) {
      cost += 8;
    }
  }

  // Diversity penalty to discover alternative routes
  if (penalizedEdgeIds.has(edge.id)) {
    cost *= 2.15;
    cost += 28;
  }

  return cost;
}

interface SearchState {
  key: string;
  nodeId: string;
  cost: number;
  path: DirectedEdge[];
}

function runDijkstra(
  adj: Map<string, DirectedEdge[]>,
  nodeMap: Map<string, KnowledgeNode>,
  query: RouteQuery,
  preferenceOverride: RoutePreference,
  penalizedEdgeIds: Set<string>,
  disallowModes: Set<KnowledgeEdge['mode']> = new Set()
): DirectedEdge[] | null {
  const bestCost = new Map<string, number>();
  const queue: SearchState[] = [
    {
      key: `${query.fromId}|START`,
      nodeId: query.fromId,
      cost: 0,
      path: [],
    },
  ];
  bestCost.set(`${query.fromId}|START`, 0);

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;

    if (current.nodeId === query.toId && current.path.length > 0) {
      return current.path;
    }

    const bestKnown = bestCost.get(current.key);
    if (bestKnown !== undefined && current.cost > bestKnown) continue;

    const prevEdge = current.path.length > 0 ? current.path[current.path.length - 1].edge : null;
    const hubNode = nodeMap.get(current.nodeId);
    const neighbors = adj.get(current.nodeId) || [];

    for (const next of neighbors) {
      if (disallowModes.has(next.edge.mode)) continue;
      // Avoid cycles
      if (current.path.some((step) => step.from === next.to || step.to === next.to)) {
        continue;
      }

      const stepCost = computeEdgeWeight(
        next.edge,
        prevEdge,
        hubNode,
        query.profile,
        preferenceOverride,
        penalizedEdgeIds
      );
      if (stepCost === null) continue;

      const nextCost = current.cost + stepCost;
      const nextKey = `${next.to}|${next.edge.mode}:${next.edge.line_name}`;
      const prevBest = bestCost.get(nextKey);

      if (prevBest === undefined || nextCost < prevBest) {
        bestCost.set(nextKey, nextCost);
        queue.push({
          key: nextKey,
          nodeId: next.to,
          cost: nextCost,
          path: [...current.path, next],
        });
      }
    }
  }

  return null;
}

function hydrateRoute(
  path: DirectedEdge[],
  nodeMap: Map<string, KnowledgeNode>,
  query: RouteQuery,
  routeIndex: number
): ComputedRoute {
  let cursorMin = parseMinutes(query.departureTime);
  const startMin = cursorMin;
  const legs: RouteLeg[] = [];
  const warnings: string[] = [];

  let totalDistanceKm = 0;
  let totalElevationGainM = 0;
  let transferCount = 0;
  let bikeDistanceKm = 0;
  let railDistanceKm = 0;
  let busDistanceKm = 0;
  let walkDistanceKm = 0;
  let hasRestrictedBikeLeg = false;
  let hasCautionTransfer = false;

  const countries = new Set<string>();

  for (let i = 0; i < path.length; i++) {
    const step = path[i];
    const prevStep = i > 0 ? path[i - 1] : null;
    const fromNode = nodeMap.get(step.from);
    const toNode = nodeMap.get(step.to);

    if (fromNode) countries.add(fromNode.country);
    if (toNode) countries.add(toNode.country);

    const stayOnBoard = prevStep ? isSameContinuousLine(prevStep.edge, step.edge) : false;
    let transferBefore: RouteLeg['transferBefore'] = undefined;

    if (prevStep && !stayOnBoard && fromNode) {
      transferCount += 1;
      const bufferMin = fromNode.recommended_transfer_min[query.profile] ?? 6;
      cursorMin += bufferMin;

      let warning: string | undefined;
      if (fromNode.elevator_status === 'caution') {
        warning = `Aufzugshinweis ${fromNode.short_name}: Zeitpuffer eingeplant (${bufferMin} Min.)`;
        hasCautionTransfer = true;
        warnings.push(warning);
      } else if (query.profile === 'bike' && fromNode.bike_transfer_rating < 4.0) {
        warning = `Anspruchsvoller Rad-Umstieg in ${fromNode.short_name} (${bufferMin} Min. Puffer)`;
        hasCautionTransfer = true;
        warnings.push(warning);
      }

      transferBefore = {
        hubId: fromNode.id,
        hubName: fromNode.name,
        bufferMin,
        elevatorStatus: fromNode.elevator_status,
        elevatorNotes: fromNode.elevator_notes,
        bikeRating: fromNode.bike_transfer_rating,
        warning,
      };
    }

    const departTime = formatMinutes(cursorMin);
    cursorMin += step.edge.duration_min;
    const arriveTime = formatMinutes(cursorMin);

    // Elevation gain applies primarily in uphill direction (approximated using node elevations)
    let legElevationGain = step.edge.elevation_gain_m;
    if (fromNode && toNode) {
      const delta = toNode.elevation_m - fromNode.elevation_m;
      if (delta < -80 && step.edge.elevation_gain_m > 120) {
        // Going mostly downhill: keep realistic minor rolling climbs (~15% of uphill gain)
        legElevationGain = Math.max(15, Math.round(step.edge.elevation_gain_m * 0.15));
      }
    }

    if (step.edge.mode === 'bike') bikeDistanceKm += step.edge.distance_km;
    if (step.edge.mode === 'rail' || step.edge.mode === 'sbahn') railDistanceKm += step.edge.distance_km;
    if (step.edge.mode === 'bus') busDistanceKm += step.edge.distance_km;
    if (step.edge.mode === 'walk') walkDistanceKm += step.edge.distance_km;

    totalDistanceKm += step.edge.distance_km;
    totalElevationGainM += legElevationGain;

    if (query.profile === 'bike' && !step.edge.bike_carriage.allowed) {
      hasRestrictedBikeLeg = true;
      warnings.push(
        `Achtung Fahrradmitnahme (${step.edge.line_name}): ${step.edge.bike_carriage.cost}.`
      );
    }

    legs.push({
      edgeId: step.edge.id,
      fromNodeId: step.from,
      toNodeId: step.to,
      mode: step.edge.mode,
      lineName: step.edge.line_name,
      operator: step.edge.operator,
      durationMin: step.edge.duration_min,
      distanceKm: step.edge.distance_km,
      elevationGainM: legElevationGain,
      departTime,
      arriveTime,
      bikeCarriage: step.edge.bike_carriage,
      accessibility: step.edge.accessibility,
      bookingProvider: step.edge.booking_provider,
      geometry: step.geometry,
      stayOnBoardFromPrevious: stayOnBoard,
      transferBefore,
    });
  }

  const totalDurationMin = cursorMin - startMin;
  // Transparent CO2 calculation (Umweltbundesamt reference averages):
  // Car ~165 g/km, Regional Rail/S-Bahn ~28 g/km, Bus ~75 g/km, Bike/Walk 0 g/km
  const co2CarKg = Number(((totalDistanceKm * 165) / 1000).toFixed(2));
  const co2TripKg = Number(((railDistanceKm * 28 + busDistanceKm * 75) / 1000).toFixed(2));
  const co2SavedKg = Number(Math.max(0, co2CarKg - co2TripKg).toFixed(2));

  const hasRail = railDistanceKm > 0;
  const hasBike = bikeDistanceKm > 0;
  const hasBus = busDistanceKm > 0;

  let label = 'Intermodale Route';
  let subtitle = '';
  if (hasRail && hasBike && !hasRestrictedBikeLeg) {
    label = routeIndex === 0 ? 'Empfohlen · Bahn + Rad' : 'Alternative · Bahn + Rad';
    subtitle = 'Optimale Balance aus Zug-Shuttle und aktiver Rad-Etappe';
  } else if (hasBike && !hasRail && !hasBus) {
    label = 'Aktiv · Komplett per Rad';
    subtitle = 'Ohne Umstieg direkt auf regionalen Radrouten';
  } else if (hasRail && hasBus) {
    label = hasRestrictedBikeLeg ? 'ÖPNV-Alternative (Rad eingeschränkt)' : 'ÖPNV · Bahn + Bus';
    subtitle = hasRestrictedBikeLeg
      ? 'Schnell zu Fuß, für reguläre Fahrräder nicht empfohlen'
      : 'Komfortable Verbindung ohne eigene Rad-Etappe';
  } else if (hasRail && walkDistanceKm > 0) {
    label = 'Bahn + Wandern';
    subtitle = 'Mit dem Zug bis zum Einstieg, dann zu Fuß in die Natur';
  } else if (hasRail) {
    label = routeIndex === 0 ? 'Direkte Bahnverbindung' : 'Bahn-Alternative';
    subtitle = 'Entspannte Fahrt auf der Schiene';
  }

  const bikeFriendlyScore: ComputedRoute['bikeFriendlyScore'] = hasRestrictedBikeLeg
    ? 'eingeschränkt'
    : hasCautionTransfer
      ? 'mittel'
      : 'hoch';

  return {
    id: `route-${routeIndex}-${path.map((p) => p.edge.id).join('_')}`,
    label,
    subtitle,
    legs,
    totalDurationMin,
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    totalElevationGainM,
    transferCount,
    bikeDistanceKm: Number(bikeDistanceKm.toFixed(1)),
    railDistanceKm: Number(railDistanceKm.toFixed(1)),
    busDistanceKm: Number(busDistanceKm.toFixed(1)),
    walkDistanceKm: Number(walkDistanceKm.toFixed(1)),
    departTime: formatMinutes(startMin),
    arriveTime: formatMinutes(cursorMin),
    co2TripKg,
    co2CarKg,
    co2SavedKg,
    crossBorder: countries.size > 1,
    countries: Array.from(countries) as Array<CountryCode>,
    bikeFriendlyScore,
    warnings: Array.from(new Set(warnings)),
  };
}

export function findIntermodalRoutes(graph: KnowledgeGraph, query: RouteQuery): ComputedRoute[] {
  if (!query.fromId || !query.toId || query.fromId === query.toId) {
    return [];
  }

  const adj = buildAdjacency(graph);
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const foundPaths: DirectedEdge[][] = [];
  const seenSignatures = new Set<string>();

  const addIfUnique = (path: DirectedEdge[] | null) => {
    if (!path || path.length === 0) return;
    const sig = path.map((s) => `${s.edge.id}:${s.from}->${s.to}`).join('|');
    if (!seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      foundPaths.push(path);
    }
  };

  // 1. Primary optimal route
  const primary = runDijkstra(adj, nodeMap, query, query.preference, new Set());
  addIfUnique(primary);

  // 2. Alternative route penalizing primary edges (reveals bus vs bike or different corridor)
  if (primary) {
    const penalized = new Set(primary.map((s) => s.edge.id));
    const alt1 = runDijkstra(adj, nodeMap, query, query.preference, penalized);
    addIfUnique(alt1);

    // 3. Pure bike / active alternative if bike profile
    if (query.profile === 'bike') {
      const pureBike = runDijkstra(
        adj,
        nodeMap,
        query,
        'scenic_bike',
        new Set(),
        new Set(['rail', 'sbahn', 'bus'])
      );
      addIfUnique(pureBike);
    }

    // 4. Fastest transit-first alternative if different
    const transitAlt = runDijkstra(adj, nodeMap, query, 'fastest', penalized);
    addIfUnique(transitAlt);
  }

  return foundPaths
    .slice(0, 3)
    .map((path, index) => hydrateRoute(path, nodeMap, query, index));
}
