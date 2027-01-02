import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  AlertTriangle,
  Bike,
  Bookmark,
  ChevronDown,
  Cloud,
  Compass,
  Crosshair,
  ExternalLink,
  Flag,
  Info,
  Layers,
  MapPin,
  MessageSquarePlus,
  Scale,
  Share2,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  TrainFront,
  Upload,
  User,
  X,
} from 'lucide-react';
import { getDesignTokens, getModeColorMap } from '../lib/designTokens';
import type {
  ComputedRoute,
  KnowledgeGraph,
  KnowledgeNode,
  RouteEndpoint,
  RouteLeg,
  TourSequence,
  ViaSegmentMode,
  ViaStop,
  WeekendTour,
} from '../types/graph';
import type { OsmBikeInfraPoint } from '../lib/osmBikePlaces';

export interface MapMenuProps {
  isSignedIn: boolean;
  isAdmin: boolean;
  profileShortLabel: string;
  privateRoutesCount: number;
  privatePlacesCount: number;
  quickTripsCount: number;
  onOpenAccount: () => void;
  onOpenAdminCatalog: () => void;
  onOpenProfile: () => void;
  onOpenQuickTrips: () => void;
  onImportFile: () => void;
  onGiveHint: () => void;
  onOpenLegal: (tab: 'privacy' | 'disclaimer' | 'rules') => void;
}

interface MapViewProps {
  graph: KnowledgeGraph;
  customDestinationNodes: KnowledgeNode[];
  commentCountsByTarget: Record<string, number>;
  activeRoute: ComputedRoute | null;
  bikeInfraPoints?: OsmBikeInfraPoint[];
  activeWeekendTour: WeekendTour | null;
  selectedSequenceId: string | null;
  fromEndpoint: RouteEndpoint;
  toEndpoint: RouteEndpoint;
  viaStops?: ViaStop[];
  selectedNodeId: string | null;
  focusRequest?: {
    nonce: number;
    coordinates?: [number, number];
    bounds?: [number, number][];
  } | null;
  showKnowledgeOverlay: boolean;
  isModalOpen?: boolean;
  mapPickMode: 'start' | 'end' | 'via' | null;
  sequencePickLabel: string | null;
  mapMenu?: MapMenuProps;
  onCancelMapPick: () => void;
  onToggleKnowledgeOverlay: () => void;
  onSelectNode: (node: KnowledgeNode) => void;
  onSetStartNode: (node: KnowledgeNode) => void;
  onSetEndNode: (node: KnowledgeNode) => void;
  onSelectSequence: (sequenceId: string | null) => void;
  onShareSequenceGpx?: (sequence: TourSequence) => void;
  onOverrideRouteSegment?: (
    leg: RouteLeg,
    legIndex: number,
    targetMode: Exclude<ViaSegmentMode, 'auto'>
  ) => void;
  onMapClickLocation: (lng: number, lat: number) => void;
}

interface HoveredSegment {
  legIndex: number;
  leg: RouteLeg;
  x: number;
  y: number;
  placeBelow: boolean;
  fromLabel: string;
  toLabel: string;
  modeLabel: string;
  badgeTone: 'rail' | 'bike' | 'overnight' | 'event';
  coordinates: [number, number];
}

interface HoveredPin {
  id: string;
  x: number;
  y: number;
  placeBelow: boolean;
  badge: string;
  badgeTone:
    | 'start'
    | 'end'
    | 'rail'
    | 'bike'
    | 'overnight'
    | 'region'
    | 'event'
    | 'accommodation';
  title: string;
  subtitle: string;
  infoLine?: string;
  commentCount?: number;
  coordinates: [number, number];
  node?: KnowledgeNode;
  isStart?: boolean;
  isEnd?: boolean;
  sequence?: TourSequence;
}

const NODE_INITIALS: Record<string, string> = {
  'freiburg-hbf': 'FR',
  offenburg: 'OG',
  'basel-sbb': 'BS',
  'zuerich-hb': 'ZH',
  colmar: 'CO',
  breisach: 'BR',
  titisee: 'TI',
  loerrach: 'LÖ',
  mulhouse: 'ML',
  'feldberg-pass': 'FB',
  kaiserstuhl: 'KS',
  'neuf-brisach': 'NB',
  markgraeflerland: 'MG',
  'elsass-weinstrasse': 'EW',
  'jura-doubs': 'JD',
  glottertal: 'GL',
};

function getNodeInitials(node: KnowledgeNode): string {
  if (node.type === 'accommodation') return '⌂';
  if (node.type === 'event') return '★';
  if (node.type === 'custom_destination') return '✦';
  if (NODE_INITIALS[node.id]) return NODE_INITIALS[node.id];

  const clean = (node.short_name || node.name)
    .replace(/[^A-Za-zÄÖÜäöüß\s-]/g, ' ')
    .trim();
  const words = clean.split(/[\s-]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || '•';
}

function endpointAsVirtualNode(ep: RouteEndpoint): KnowledgeNode {
  return {
    id: ep.id,
    type: 'custom_destination',
    is_core_hub: false,
    name: ep.name,
    short_name: ep.shortName,
    region_label: ep.subtitle,
    country: ep.country,
    coordinates: ep.coordinates,
    elevation_m: 300,
    available_modes: ['bike', 'walk'],
    accessibility_notes: 'Frei gewählter Punkt in der Region Freiburg / Elsass / Schweiz.',
    elevator_status: 'step_free',
    elevator_notes: 'Eigene Tipps zu Radwegen, Einkehr oder ÖPNV-Anbindung ergänzen.',
    bike_transfer_rating: 4.5,
    recommended_transfer_min: { walk: 3, bike: 5, accessible: 5 },
    bike_infrastructure: ['Freie intermodale Anreise über nahegelegene Hubs'],
    community_notes: [],
    last_verified_at: new Date().toISOString().slice(0, 10),
    placeholders: {
      community_feedback_count: 0,
      linked_accommodations: [],
      linked_events: [],
    },
  };
}

// Mode colors are read dynamically from design/tokens.css via getModeColorMap().

const OSM_RASTER_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap-Mitwirkende',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

function buildBaseNetworkGeoJson(graph: KnowledgeGraph): GeoJSON.FeatureCollection {
  const tokens = getDesignTokens();
  const modeColors = getModeColorMap(tokens);
  return {
    type: 'FeatureCollection',
    features: graph.edges.map((edge) => ({
      type: 'Feature',
      properties: {
        id: edge.id,
        mode: edge.mode,
        color: modeColors[edge.mode] || tokens.inkCharcoal,
      },
      geometry: {
        type: 'LineString',
        coordinates: edge.geometry,
      },
    })),
  };
}

function buildActiveRouteGeoJson(
  route: ComputedRoute | null,
  weekendTour: WeekendTour | null,
  selectedSequenceId: string | null
): GeoJSON.FeatureCollection {
  const tokens = getDesignTokens();
  const modeColors = getModeColorMap(tokens);
  if (weekendTour) {
    const sequences =
      weekendTour.sequences && weekendTour.sequences.length > 0
        ? [...weekendTour.sequences].sort((a, b) => a.order - b.order)
        : null;

    if (sequences) {
      const features: GeoJSON.Feature[] = [];
      // Render non-selected sequences first, then selected sequence on top
      const ordered = selectedSequenceId
        ? [
            ...sequences.filter((s) => s.id !== selectedSequenceId),
            ...sequences.filter((s) => s.id === selectedSequenceId),
          ]
        : sequences;

      for (const seq of ordered) {
        if (seq.kind === 'overnight') continue;
        const coords =
          seq.geometry && seq.geometry.length >= 2
            ? seq.geometry
            : seq.from_coordinates && seq.to_coordinates
              ? [seq.from_coordinates, seq.to_coordinates]
              : null;
        if (!coords) continue;

        const isSelected = !selectedSequenceId || seq.id === selectedSequenceId;
        const activeColor = seq.kind === 'transit' ? tokens.transitCyan : tokens.ecoEmerald;
        features.push({
          type: 'Feature',
          properties: {
            edgeId: seq.id,
            mode: seq.kind === 'transit' ? 'rail' : 'bike',
            color: isSelected ? activeColor : tokens.mutedSlate,
            legIndex: seq.order,
          },
          geometry: {
            type: 'LineString',
            coordinates: coords,
          },
        });
      }

      if (features.length > 0) {
        return { type: 'FeatureCollection', features };
      }
    }

    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            edgeId: weekendTour.id,
            mode: 'bike',
            color: tokens.ecoEmerald,
            legIndex: 0,
          },
          geometry: {
            type: 'LineString',
            coordinates: weekendTour.geometry,
          },
        },
      ],
    };
  }
  if (!route) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: route.legs.map((leg, index) => ({
      type: 'Feature',
      properties: {
        edgeId: leg.edgeId,
        mode: leg.mode,
        color: modeColors[leg.mode] || tokens.alpineForest,
        legIndex: index,
      },
      geometry: {
        type: 'LineString',
        coordinates: leg.geometry,
      },
    })),
  };
}

function buildRouteJunctionsGeoJson(
  route: ComputedRoute | null
): GeoJSON.FeatureCollection {
  if (!route || route.legs.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }
  const tokens = getDesignTokens();
  const modeColors = getModeColorMap(tokens);
  const features: GeoJSON.Feature[] = [];
  for (let i = 1; i < route.legs.length; i += 1) {
    const leg = route.legs[i];
    const pt = leg.geometry?.[0];
    if (!pt || pt.length < 2) continue;
    features.push({
      type: 'Feature',
      properties: {
        legIndex: i,
        mode: leg.mode,
        color: modeColors[leg.mode] || tokens.inkCharcoal,
      },
      geometry: {
        type: 'Point',
        coordinates: pt,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function legModeLabel(mode: RouteLeg['mode']): string {
  if (mode === 'rail') return 'Bahn';
  if (mode === 'sbahn') return 'S-Bahn';
  if (mode === 'bus') return 'Bus';
  if (mode === 'bike') return 'Rad';
  return 'Fuß';
}

export default function MapView({
  graph,
  customDestinationNodes,
  commentCountsByTarget,
  activeRoute,
  bikeInfraPoints = [],
  activeWeekendTour,
  selectedSequenceId,
  fromEndpoint,
  toEndpoint,
  viaStops = [],
  selectedNodeId,
  focusRequest = null,
  showKnowledgeOverlay,
  isModalOpen = false,
  mapPickMode,
  sequencePickLabel,
  mapMenu,
  onCancelMapPick,
  onToggleKnowledgeOverlay,
  onSelectNode,
  onSetStartNode,
  onSetEndNode,
  onSelectSequence,
  onShareSequenceGpx,
  onOverrideRouteSegment,
  onMapClickLocation,
}: MapViewProps) {
  const stageRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const fallbackAppliedRef = useRef(false);
  const mapClickCbRef = useRef(onMapClickLocation);
  const activeRouteRef = useRef<ComputedRoute | null>(activeRoute);
  const activeWeekendTourRef = useRef<WeekendTour | null>(activeWeekendTour);
  const nodeNameLookupRef = useRef<Map<string, string>>(new Map());
  const hoverCloseTimerRef = useRef<number | null>(null);
  const segmentCloseTimerRef = useRef<number | null>(null);
  const mapMenuRef = useRef<HTMLDivElement | null>(null);
  const [mapMenuOpen, setMapMenuOpen] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [hoveredPin, setHoveredPin] = useState<HoveredPin | null>(null);
  const [hoveredSegment, setHoveredSegment] = useState<HoveredSegment | null>(null);

  useEffect(() => {
    if (!mapMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (mapMenuRef.current && !mapMenuRef.current.contains(e.target as Node)) {
        setMapMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMapMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mapMenuOpen]);
  const [showRailLayer, setShowRailLayer] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('modum_map_layer_rail') === '1';
    } catch {
      return false;
    }
  });
  const [showBikeLayer, setShowBikeLayer] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('modum_map_layer_bike') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('modum_map_layer_rail', showRailLayer ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [showRailLayer]);

  useEffect(() => {
    try {
      window.localStorage.setItem('modum_map_layer_bike', showBikeLayer ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [showBikeLayer]);

  useEffect(() => {
    mapClickCbRef.current = onMapClickLocation;
  }, [onMapClickLocation]);

  useEffect(() => {
    activeRouteRef.current = activeRoute;
  }, [activeRoute]);

  useEffect(() => {
    activeWeekendTourRef.current = activeWeekendTour;
  }, [activeWeekendTour]);

  useEffect(() => {
    const map = new Map<string, string>();
    for (const n of graph.nodes) map.set(n.id, n.short_name || n.name);
    for (const n of customDestinationNodes) map.set(n.id, n.short_name || n.name);
    map.set(fromEndpoint.id, fromEndpoint.shortName || fromEndpoint.name);
    map.set(toEndpoint.id, toEndpoint.shortName || toEndpoint.name);
    nodeNameLookupRef.current = map;
  }, [graph.nodes, customDestinationNodes, fromEndpoint, toEndpoint]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (isModalOpen) {
      setHoveredPin(null);
      setHoveredSegment(null);
      map.scrollZoom.disable();
      map.dragPan.disable();
      map.touchZoomRotate.disable();
      map.doubleClickZoom.disable();
      map.boxZoom.disable();
    } else {
      map.scrollZoom.enable();
      map.dragPan.enable();
      map.touchZoomRotate.enable();
      map.doubleClickZoom.enable();
      map.boxZoom.enable();
    }
  }, [isModalOpen, mapReady]);

  const cancelCloseSegment = useCallback(() => {
    if (segmentCloseTimerRef.current !== null) {
      window.clearTimeout(segmentCloseTimerRef.current);
      segmentCloseTimerRef.current = null;
    }
  }, []);

  const scheduleCloseSegment = useCallback(
    (delayMs = 180) => {
      cancelCloseSegment();
      segmentCloseTimerRef.current = window.setTimeout(() => {
        setHoveredSegment(null);
        segmentCloseTimerRef.current = null;
      }, delayMs);
    },
    [cancelCloseSegment]
  );

  const cancelCloseHover = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const scheduleCloseHover = useCallback(
    (delayMs = 200) => {
      cancelCloseHover();
      hoverCloseTimerRef.current = window.setTimeout(() => {
        setHoveredPin(null);
        hoverCloseTimerRef.current = null;
      }, delayMs);
    },
    [cancelCloseHover]
  );

  const openHoverForCoords = useCallback(
    (pin: Omit<HoveredPin, 'x' | 'y' | 'placeBelow'>) => {
      const map = mapRef.current;
      const stage = stageRef.current;
      if (!map || !stage) return;
      cancelCloseHover();
      const projected = map.project(pin.coordinates);
      const width = stage.clientWidth || 640;
      const clampedX = Math.max(132, Math.min(width - 132, projected.x));
      const placeBelow = projected.y < 165;
      setHoveredPin({
        ...pin,
        x: clampedX,
        y: projected.y,
        placeBelow,
      });
    },
    [cancelCloseHover]
  );

  useEffect(() => {
    return () => {
      cancelCloseHover();
      cancelCloseSegment();
    };
  }, [cancelCloseHover, cancelCloseSegment]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer('active-route-highlight')) return;
    map.setFilter('active-route-highlight', [
      '==',
      ['get', 'legIndex'],
      hoveredSegment ? hoveredSegment.legIndex : -1,
    ]);
  }, [hoveredSegment, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (map.getLayer('railway-overlay-layer')) {
      map.setLayoutProperty(
        'railway-overlay-layer',
        'visibility',
        showRailLayer ? 'visible' : 'none'
      );
    }
    if (map.getLayer('cycling-overlay-layer')) {
      map.setLayoutProperty(
        'cycling-overlay-layer',
        'visibility',
        showBikeLayer ? 'visible' : 'none'
      );
    }
  }, [showRailLayer, showBikeLayer, mapReady]);

  // Initialize MapLibre instance once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: graph.pilot_region.center,
      zoom: graph.pilot_region.default_zoom,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

    const attachLayers = () => {
      if (!map.getSource('pilot-network')) {
        map.addSource('pilot-network', {
          type: 'geojson',
          data: buildBaseNetworkGeoJson(graph),
        });
      }

      if (!map.getLayer('pilot-network-rail')) {
        map.addLayer({
          id: 'pilot-network-rail',
          type: 'line',
          source: 'pilot-network',
          filter: ['in', ['get', 'mode'], ['literal', ['rail', 'sbahn', 'bus']]],
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 2.1,
            'line-opacity': 0.22,
          },
        });
      }

      if (!map.getLayer('pilot-network-active')) {
        map.addLayer({
          id: 'pilot-network-active',
          type: 'line',
          source: 'pilot-network',
          filter: ['in', ['get', 'mode'], ['literal', ['bike', 'walk']]],
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 1.9,
            'line-opacity': 0.22,
            'line-dasharray': [2.5, 2],
          },
        });
      }

      // Optional cycling routes overlay (Waymarked Trails Cycling, transparent PNG)
      if (!map.getSource('cycling-overlay')) {
        map.addSource('cycling-overlay', {
          type: 'raster',
          tiles: ['https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png'],
          tileSize: 256,
          maxzoom: 18,
          attribution: 'Radwege: © <a href="https://cycling.waymarkedtrails.org/" target="_blank" rel="noopener noreferrer">Waymarked Trails</a>',
        });
      }
      if (!map.getLayer('cycling-overlay-layer')) {
        map.addLayer({
          id: 'cycling-overlay-layer',
          type: 'raster',
          source: 'cycling-overlay',
          layout: {
            visibility: 'none',
          },
          paint: {
            'raster-opacity': 0.88,
          },
        });
      }

      // Optional European railway network overlay using OpenFreeMap's built-in vector tiles
      if (map.getSource('openmaptiles') && !map.getLayer('railway-overlay-layer')) {
        const t = getDesignTokens();
        map.addLayer({
          id: 'railway-overlay-layer',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          filter: [
            'any',
            ['==', ['get', 'class'], 'rail'],
            ['==', ['get', 'class'], 'transit'],
          ],
          layout: {
            visibility: 'none',
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': t.transitCyan,
            'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.3, 10, 2.6, 14, 4],
            'line-opacity': 0.82,
          },
        });
      }

      if (!map.getSource('active-route')) {
        map.addSource('active-route', {
          type: 'geojson',
          data: buildActiveRouteGeoJson(activeRoute, activeWeekendTour, selectedSequenceId),
        });
      }

      if (!map.getLayer('active-route-casing')) {
        map.addLayer({
          id: 'active-route-casing',
          type: 'line',
          source: 'active-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': getDesignTokens().surfaceWhite,
            'line-width': 8.5,
            'line-opacity': 0.95,
          },
        });
      }

      if (!map.getLayer('active-route-line')) {
        map.addLayer({
          id: 'active-route-line',
          type: 'line',
          source: 'active-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 5,
            'line-opacity': 0.98,
          },
        });
      }

      if (!map.getLayer('active-route-highlight')) {
        map.addLayer({
          id: 'active-route-highlight',
          type: 'line',
          source: 'active-route',
          filter: ['==', ['get', 'legIndex'], -1],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 9,
            'line-opacity': 0.95,
          },
        });
      }

      if (!map.getLayer('active-route-hit')) {
        map.addLayer({
          id: 'active-route-hit',
          type: 'line',
          source: 'active-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': getDesignTokens().inkCharcoal,
            'line-width': 18,
            'line-opacity': 0.001,
          },
        });
      }

      if (!map.getSource('active-route-junctions')) {
        map.addSource('active-route-junctions', {
          type: 'geojson',
          data: buildRouteJunctionsGeoJson(activeRouteRef.current),
        });
      }

      if (!map.getLayer('active-route-junctions-layer')) {
        const t = getDesignTokens();
        map.addLayer({
          id: 'active-route-junctions-layer',
          type: 'circle',
          source: 'active-route-junctions',
          paint: {
            'circle-radius': 5.5,
            'circle-color': t.surfaceWhite,
            'circle-stroke-width': 3,
            'circle-stroke-color': ['get', 'color'],
            'circle-opacity': 1,
          },
        });
      }

      if (!map.getSource('bike-infra')) {
        map.addSource('bike-infra', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
      }

      if (!map.getLayer('bike-infra-layer')) {
        const t = getDesignTokens();
        map.addLayer({
          id: 'bike-infra-layer',
          type: 'circle',
          source: 'bike-infra',
          paint: {
            'circle-radius': 6.5,
            'circle-color': [
              'match',
              ['get', 'kind'],
              'charging',
              t.hubAmber,
              'repair',
              t.ecoEmerald,
              t.transitCyan,
            ],
            'circle-stroke-width': 2,
            'circle-stroke-color': t.surfaceWhite,
            'circle-opacity': 0.95,
          },
        });
      }

      setMapReady(true);
    };

    map.on('style.load', attachLayers);

    map.on('mouseenter', 'bike-infra-layer', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'bike-infra-layer', () => {
      map.getCanvas().style.cursor = '';
    });

    map.on('mousemove', 'active-route-hit', (evt) => {
      if (activeWeekendTourRef.current) return;
      const route = activeRouteRef.current;
      const feat = evt.features?.[0];
      if (!route || !feat) return;
      const legIndex = Number(feat.properties?.legIndex);
      if (!Number.isInteger(legIndex) || legIndex < 0 || legIndex >= route.legs.length) return;
      const leg = route.legs[legIndex];
      const stage = stageRef.current;
      if (!stage) return;

      map.getCanvas().style.cursor = 'pointer';
      cancelCloseSegment();
      setHoveredPin(null);

      const width = stage.clientWidth || 640;
      const clampedX = Math.max(136, Math.min(width - 136, evt.point.x));
      const placeBelow = evt.point.y < 165;
      const lookup = nodeNameLookupRef.current;
      const fromLabel =
        leg.fromLabelOverride || lookup.get(leg.fromNodeId) || 'Start';
      const toLabel =
        leg.toLabelOverride || lookup.get(leg.toNodeId) || 'Ziel';
      const badgeTone: HoveredSegment['badgeTone'] =
        leg.mode === 'rail' || leg.mode === 'sbahn'
          ? 'rail'
          : leg.mode === 'bus'
            ? 'event'
            : leg.mode === 'bike'
              ? 'bike'
              : 'overnight';

      setHoveredSegment({
        legIndex,
        leg,
        x: clampedX,
        y: evt.point.y,
        placeBelow,
        fromLabel,
        toLabel,
        modeLabel: legModeLabel(leg.mode),
        badgeTone,
        coordinates: [evt.lngLat.lng, evt.lngLat.lat],
      });
    });

    map.on('mouseleave', 'active-route-hit', () => {
      map.getCanvas().style.cursor = '';
      scheduleCloseSegment(180);
    });

    map.on('movestart', () => {
      setHoveredPin(null);
      setHoveredSegment(null);
    });

    map.on('click', (evt) => {
      if (map.getLayer('bike-infra-layer')) {
        const hits = map.queryRenderedFeatures(evt.point, { layers: ['bike-infra-layer'] });
        if (hits.length > 0) {
          const props = hits[0].properties || {};
          const icon =
            props.kind === 'charging' ? '⚡' : props.kind === 'repair' ? '🔧' : '💧';
          const safeName = String(props.name || props.kindLabel || 'Rad-POI')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          const safeLabel = String(props.kindLabel || '');
          const safeDetails = props.details
            ? `<div style="font-size:11px;opacity:0.85;margin-top:2px;">${String(props.details)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')}</div>`
            : '';
          const safeUrl = /^https:\/\/www\.openstreetmap\.org\//.test(String(props.osmUrl || ''))
            ? `<a href="${String(props.osmUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:4px;font-size:11px;font-weight:700;">In OpenStreetMap öffnen ↗</a>`
            : '';
          new maplibregl.Popup({ offset: 10, closeButton: true })
            .setLngLat(evt.lngLat)
            .setHTML(
              `<div style="font-family:inherit;font-size:12px;line-height:1.35;max-width:220px;"><strong>${icon} ${safeName}</strong><div style="font-size:11px;opacity:0.75;">${safeLabel} · ${props.distanceToRouteM} m ab Route</div>${safeDetails}${safeUrl}</div>`
            )
            .addTo(map);
          return;
        }
      }
      setHoveredPin(null);
      mapClickCbRef.current(evt.lngLat.lng, evt.lngLat.lat);
    });

    map.on('error', (event) => {
      if (!fallbackAppliedRef.current) {
        fallbackAppliedRef.current = true;
        map.setStyle(OSM_RASTER_FALLBACK_STYLE);
        return;
      }
      const message = event?.error?.message || 'Kartenkacheln konnten nicht geladen werden.';
      setMapError(`Kartenhinweis: ${message} Die intermodale Planung bleibt nutzbar.`);
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph]);

  // Cursor hint when picking Start/End or Sequence point on map
  useEffect(() => {
    const canvas = mapRef.current?.getCanvas();
    if (!canvas) return;
    canvas.style.cursor = mapPickMode || sequencePickLabel ? 'crosshair' : '';
  }, [mapPickMode, sequencePickLabel]);

  // Update live OSM bike infrastructure POIs (charging, repair, drinking water) along bike legs
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource('bike-infra') as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    source.setData({
      type: 'FeatureCollection',
      features: bikeInfraPoints.map((pt) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] },
        properties: {
          id: pt.id,
          name: pt.name,
          kind: pt.kind,
          kindLabel: pt.kindLabel,
          distanceToRouteM: pt.distanceToRouteM,
          details: pt.details || '',
          osmUrl: pt.osmUrl,
        },
      })),
    });
  }, [bikeInfraPoints, mapReady]);

  // Update active route / weekend tour geometry and frame bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    setHoveredPin(null);
    setHoveredSegment(null);

    const source = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(buildActiveRouteGeoJson(activeRoute, activeWeekendTour, selectedSequenceId));
    }
    const junctionSource = map.getSource('active-route-junctions') as maplibregl.GeoJSONSource | undefined;
    if (junctionSource) {
      junctionSource.setData(
        activeWeekendTour ? { type: 'FeatureCollection', features: [] } : buildRouteJunctionsGeoJson(activeRoute)
      );
    }

    if (activeWeekendTour) {
      const sequences =
        activeWeekendTour.sequences && activeWeekendTour.sequences.length > 0
          ? activeWeekendTour.sequences
          : null;
      const focusedSeq =
        sequences && selectedSequenceId
          ? sequences.find((s) => s.id === selectedSequenceId) || null
          : null;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const cameraDuration = prefersReducedMotion ? 0 : 350;
      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 960;
      const bottomPad = isMobileViewport ? 240 : 90;

      if (focusedSeq) {
        if (focusedSeq.kind === 'overnight' && focusedSeq.location_coordinates) {
          map.flyTo({
            center: focusedSeq.location_coordinates,
            zoom: 12.6,
            duration: cameraDuration,
          });
          return;
        }
        const seqBounds = new maplibregl.LngLatBounds();
        if (focusedSeq.geometry) {
          for (const pt of focusedSeq.geometry) seqBounds.extend(pt);
        }
        if (focusedSeq.from_coordinates) seqBounds.extend(focusedSeq.from_coordinates);
        if (focusedSeq.to_coordinates) seqBounds.extend(focusedSeq.to_coordinates);
        if (!seqBounds.isEmpty()) {
          map.fitBounds(seqBounds, {
            padding: { top: 80, bottom: bottomPad, left: 48, right: 48 },
            maxZoom: 12.2,
            duration: cameraDuration,
          });
          return;
        }
      }

      const bounds = new maplibregl.LngLatBounds();
      if (sequences) {
        for (const seq of sequences) {
          if (seq.kind === 'bike_stage' && seq.geometry) {
            for (const pt of seq.geometry) bounds.extend(pt);
          }
          if (seq.kind === 'overnight' && seq.location_coordinates) {
            bounds.extend(seq.location_coordinates);
          }
          if (seq.kind === 'bike_stage') {
            if (seq.from_coordinates) bounds.extend(seq.from_coordinates);
            if (seq.to_coordinates) bounds.extend(seq.to_coordinates);
          }
        }
      }
      if (bounds.isEmpty()) {
        for (const coord of activeWeekendTour.geometry) {
          bounds.extend([coord[0], coord[1]]);
        }
        bounds.extend(activeWeekendTour.start_station.coordinates);
        bounds.extend(activeWeekendTour.end_station.coordinates);
        for (const day of activeWeekendTour.days) {
          bounds.extend(day.waypoint);
        }
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: { top: 76, bottom: bottomPad, left: 48, right: 48 },
          maxZoom: 11.8,
          duration: cameraDuration,
        });
      }
      return;
    }

    if (activeRoute && activeRoute.legs.length > 0) {
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const cameraDuration = prefersReducedMotion ? 0 : 350;
      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 960;
      const bottomPad = isMobileViewport ? 240 : 90;

      const bounds = new maplibregl.LngLatBounds();
      for (const leg of activeRoute.legs) {
        for (const coord of leg.geometry) {
          bounds.extend([coord[0], coord[1]]);
        }
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: { top: 76, bottom: bottomPad, left: 48, right: 48 },
          maxZoom: 12.6,
          duration: cameraDuration,
        });
      }
    }
  }, [activeRoute, activeWeekendTour, selectedSequenceId, mapReady]);

  // Fly smoothly to an inspected node (e.g. from Discover search or Events 2027)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedNodeId || activeWeekendTour) return;
    const node =
      graph.nodes.find((n) => n.id === selectedNodeId) ||
      customDestinationNodes.find((n) => n.id === selectedNodeId);
    if (!node) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    map.flyTo({
      center: node.coordinates,
      zoom: Math.max(map.getZoom(), 11.4),
      duration: prefersReducedMotion ? 0 : 320,
    });
  }, [selectedNodeId, mapReady, activeWeekendTour, graph, customDestinationNodes]);

  // Center map smoothly when user taps "Karte" on an active Live step or mobile sheet
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !focusRequest) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const duration = prefersReducedMotion ? 0 : 320;
    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 960;
    const bottomPad = isMobileViewport ? 240 : 90;

    if (focusRequest.bounds && focusRequest.bounds.length >= 2) {
      const bounds = new maplibregl.LngLatBounds();
      for (const pt of focusRequest.bounds) {
        if (Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
          bounds.extend([pt[0], pt[1]]);
        }
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: { top: 76, bottom: bottomPad, left: 48, right: 48 },
          maxZoom: 13.5,
          duration,
        });
        return;
      }
    }

    if (focusRequest.coordinates) {
      map.flyTo({
        center: focusRequest.coordinates,
        zoom: Math.max(map.getZoom(), 13),
        padding: { top: 60, bottom: bottomPad, left: 24, right: 24 },
        duration,
      });
    }
  }, [focusRequest, mapReady]);

  // Render compact trip-relevant initial+color circular pins with interactive mouseover popovers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const allNodes: KnowledgeNode[] = [...graph.nodes, ...customDestinationNodes];
    const nodeById = new Map<string, KnowledgeNode>(allNodes.map((n) => [n.id, n]));

    const buildPinButton = (opts: {
      text: string;
      className: string;
      ariaLabel: string;
      commentCount?: number;
      onClick: () => void;
      hoverPin: Omit<HoveredPin, 'x' | 'y' | 'placeBelow'>;
    }) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `map-pin ${opts.className}`;
      el.setAttribute('aria-label', opts.ariaLabel);

      const labelSpan = document.createElement('span');
      labelSpan.className = 'map-pin-label';
      labelSpan.textContent = opts.text;
      el.appendChild(labelSpan);

      if (opts.commentCount && opts.commentCount > 0) {
        const dot = document.createElement('span');
        dot.className = 'map-pin-dot';
        dot.title = `${opts.commentCount} Community-Notiz(en)`;
        el.appendChild(dot);
      }

      el.addEventListener('mouseenter', () => {
        openHoverForCoords(opts.hoverPin);
      });
      el.addEventListener('mouseleave', () => {
        scheduleCloseHover(200);
      });
      el.addEventListener('focus', () => {
        openHoverForCoords(opts.hoverPin);
      });
      el.addEventListener('click', (evt) => {
        evt.stopPropagation();
        setHoveredPin(null);
        opts.onClick();
      });

      return el;
    };

    const nodeBadgeMeta = (
      node: KnowledgeNode,
      role?: 'start' | 'end' | 'transfer'
    ): { badge: string; tone: HoveredPin['badgeTone'] } => {
      if (role === 'start') return { badge: `Start · A (${node.country})`, tone: 'start' };
      if (role === 'end') return { badge: `Ziel · B (${node.country})`, tone: 'end' };
      if (role === 'transfer') return { badge: `Umstieg · ${node.country}`, tone: 'rail' };
      if (node.type === 'hub') return { badge: `Bahn-Hub · ${node.country}`, tone: 'rail' };
      if (node.type === 'accommodation') return { badge: `Unterkunft · ${node.country}`, tone: 'accommodation' };
      if (node.type === 'event') return { badge: `Event 2027 · ${node.country}`, tone: 'event' };
      if (node.type === 'custom_destination') return { badge: `Notiz-Ort · ${node.country}`, tone: 'bike' };
      return { badge: `Zielregion · ${node.country}`, tone: 'region' };
    };

    const nodeInfoLine = (node: KnowledgeNode): string => {
      if (node.type === 'event' && node.event_date) {
        return `Termin: ${node.event_date} · ${node.accessibility_notes}`;
      }
      if (node.type === 'hub') {
        return `Rad-Umstieg ${node.bike_transfer_rating.toFixed(1)}/5 · ${node.elevator_notes}`;
      }
      return node.accessibility_notes;
    };

    const renderedIds = new Set<string>();

    // 1. Optional background overlay pins (ONLY when explicitly toggled ON)
    if (showKnowledgeOverlay) {
      const routeRelevantIds = new Set<string>();
      if (!activeWeekendTour) {
        routeRelevantIds.add(fromEndpoint.id);
        routeRelevantIds.add(toEndpoint.id);
        activeRoute?.legs.forEach((leg) => {
          routeRelevantIds.add(leg.fromNodeId);
          routeRelevantIds.add(leg.toNodeId);
        });
      }

      for (const node of allNodes) {
        if (!activeWeekendTour && routeRelevantIds.has(node.id)) continue;
        const cCount = commentCountsByTarget[node.id] || 0;
        const meta = nodeBadgeMeta(node);
        const isSelected = selectedNodeId === node.id;

        const el = buildPinButton({
          text: getNodeInitials(node),
          className: `map-pin--sm map-pin--${node.type}${isSelected ? ' map-pin--selected' : ''}`,
          ariaLabel: `${node.name} (${node.region_label})`,
          commentCount: cCount,
          onClick: () => onSelectNode(node),
          hoverPin: {
            id: node.id,
            badge: meta.badge,
            badgeTone: meta.tone,
            title: node.name,
            subtitle: `${node.region_label} · ${node.elevation_m} m`,
            infoLine: nodeInfoLine(node),
            commentCount: cCount,
            coordinates: node.coordinates,
            node,
          },
        });

        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat(node.coordinates)
            .addTo(map)
        );
        renderedIds.add(node.id);
      }
    }

    // 2. Weekend Tour mode -> ONLY compact numbered sequence pins (1..7)
    if (activeWeekendTour) {
      const sequences =
        activeWeekendTour.sequences && activeWeekendTour.sequences.length > 0
          ? [...activeWeekendTour.sequences].sort((a, b) => a.order - b.order)
          : null;

      if (sequences) {
        for (const seq of sequences) {
          let coords: [number, number] | undefined;
          let subtitle: string = seq.day_label;
          let badge = `Sequenz ${seq.order}`;
          let badgeTone: HoveredPin['badgeTone'] = 'bike';
          let pinVariant = 'map-pin--seq-bike';

          if (seq.kind === 'overnight') {
            coords = seq.location_coordinates;
            badge = `Sequenz ${seq.order} · Übernachtung`;
            badgeTone = 'overnight';
            pinVariant = 'map-pin--seq-overnight';
            subtitle = `${seq.day_label} · ${seq.overnight_type || 'Unterkunft'}`;
          } else if (seq.kind === 'transit') {
            coords =
              seq.order === 1
                ? seq.to_coordinates
                : seq.from_coordinates || seq.to_coordinates;
            badge = `Sequenz ${seq.order} · Bahn`;
            badgeTone = 'rail';
            pinVariant = 'map-pin--seq-transit';
            subtitle = `${seq.day_label}${seq.departure_time ? ` · ab ${seq.departure_time} Uhr` : ''}${
              seq.train_duration_h ? ` · ~${seq.train_duration_h} Std.` : ''
            }`;
          } else if (seq.kind === 'bike_stage') {
            const geom = seq.geometry;
            if (geom && geom.length >= 2) {
              coords = geom[Math.floor(geom.length / 2)];
            } else if (seq.from_coordinates && seq.to_coordinates) {
              coords = [
                (seq.from_coordinates[0] + seq.to_coordinates[0]) / 2,
                (seq.from_coordinates[1] + seq.to_coordinates[1]) / 2,
              ];
            }
            badge = `Sequenz ${seq.order} · Radetappe`;
            badgeTone = 'bike';
            pinVariant = 'map-pin--seq-bike';
            subtitle = `${seq.day_label} · ${seq.distance_km ?? '?'} km · +${seq.elevation_gain_m ?? 0} hm`;
          }

          if (!coords) continue;

          const isSeqSelected = selectedSequenceId === seq.id;
          const el = buildPinButton({
            text: `${seq.order}`,
            className: `${pinVariant}${isSeqSelected ? ' map-pin--selected' : ''}`,
            ariaLabel: `Sequenz ${seq.order}: ${seq.title}`,
            onClick: () => onSelectSequence(isSeqSelected ? null : seq.id),
            hoverPin: {
              id: seq.id,
              badge,
              badgeTone,
              title: seq.location_name || seq.title,
              subtitle,
              infoLine: seq.summary,
              coordinates: coords,
              sequence: seq,
            },
          });

          markersRef.current.push(
            new maplibregl.Marker({ element: el, anchor: 'center' })
              .setLngLat(coords)
              .addTo(map)
          );
        }
      } else {
        const el = buildPinButton({
          text: 'S',
          className: 'map-pin--start',
          ariaLabel: `Start: ${activeWeekendTour.start_station.name}`,
          onClick: () => {},
          hoverPin: {
            id: `wknd-start-${activeWeekendTour.id}`,
            badge: 'Tour-Startbahnhof',
            badgeTone: 'start',
            title: activeWeekendTour.start_station.name,
            subtitle: activeWeekendTour.region,
            infoLine: activeWeekendTour.rail_tip,
            coordinates: activeWeekendTour.start_station.coordinates,
          },
        });
        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat(activeWeekendTour.start_station.coordinates)
            .addTo(map)
        );
      }
      return;
    }

    // 3. Planner mode -> ONLY trip-relevant pins: intermediate route hubs + Start (A) + End (B)
    const intermediateIds = new Set<string>();
    if (activeRoute) {
      for (const leg of activeRoute.legs) {
        if (leg.fromNodeId !== fromEndpoint.id && leg.fromNodeId !== toEndpoint.id) {
          intermediateIds.add(leg.fromNodeId);
        }
        if (leg.toNodeId !== fromEndpoint.id && leg.toNodeId !== toEndpoint.id) {
          intermediateIds.add(leg.toNodeId);
        }
      }
    }

    // Render intermediate transfer / hub pins along the active trip
    for (const id of intermediateIds) {
      const node = nodeById.get(id);
      if (!node) continue;
      const cCount = commentCountsByTarget[node.id] || 0;
      const meta = nodeBadgeMeta(node, 'transfer');
      const isSelected = selectedNodeId === node.id;

      const el = buildPinButton({
        text: getNodeInitials(node),
        className: `map-pin--transfer${isSelected ? ' map-pin--selected' : ''}`,
        ariaLabel: `Umstieg ${node.name}`,
        commentCount: cCount,
        onClick: () => onSelectNode(node),
        hoverPin: {
          id: node.id,
          badge: meta.badge,
          badgeTone: meta.tone,
          title: node.name,
          subtitle: `${node.region_label} · ${node.elevation_m} m`,
          infoLine: nodeInfoLine(node),
          commentCount: cCount,
          coordinates: node.coordinates,
          node,
        },
      });

      markersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat(node.coordinates)
          .addTo(map)
      );
      renderedIds.add(node.id);
    }

    // If user explicitly inspected a node not currently on the route, keep its pin visible
    if (
      selectedNodeId &&
      !renderedIds.has(selectedNodeId) &&
      selectedNodeId !== fromEndpoint.id &&
      selectedNodeId !== toEndpoint.id
    ) {
      const inspected = nodeById.get(selectedNodeId);
      if (inspected) {
        const cCount = commentCountsByTarget[inspected.id] || 0;
        const meta = nodeBadgeMeta(inspected);
        const el = buildPinButton({
          text: getNodeInitials(inspected),
          className: `map-pin--${inspected.type} map-pin--selected`,
          ariaLabel: inspected.name,
          commentCount: cCount,
          onClick: () => onSelectNode(inspected),
          hoverPin: {
            id: inspected.id,
            badge: meta.badge,
            badgeTone: meta.tone,
            title: inspected.name,
            subtitle: `${inspected.region_label} · ${inspected.elevation_m} m`,
            infoLine: nodeInfoLine(inspected),
            commentCount: cCount,
            coordinates: inspected.coordinates,
            node: inspected,
          },
        });
        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat(inspected.coordinates)
            .addTo(map)
        );
        renderedIds.add(inspected.id);
      }
    }

    // Render optional Via stops (V1, V2, ...) so user-chosen hubs stand out clearly
    if (!activeWeekendTour && viaStops.length > 0) {
      viaStops.forEach((via, viaIdx) => {
        const ep = via.endpoint;
        const resolvedNode = nodeById.get(ep.id) || endpointAsVirtualNode(ep);
        const cCount = commentCountsByTarget[ep.id] || 0;
        const isSelected = selectedNodeId === ep.id;
        const el = buildPinButton({
          text: `V${viaIdx + 1}`,
          className: `map-pin--via${isSelected ? ' map-pin--selected' : ''}`,
          ariaLabel: `Zwischenstation ${viaIdx + 1}: ${ep.name}`,
          commentCount: cCount,
          onClick: () => onSelectNode(resolvedNode),
          hoverPin: {
            id: `via:${via.id}`,
            badge: `Via ${viaIdx + 1}`,
            badgeTone: 'accommodation',
            title: ep.name,
            subtitle: ep.subtitle,
            infoLine: nodeInfoLine(resolvedNode),
            commentCount: cCount,
            coordinates: ep.coordinates,
            node: resolvedNode,
          },
        });
        markersRef.current.push(
          new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat(ep.coordinates)
            .addTo(map)
        );
      });
    }

    // Always render Start (A) and End (B) on top as crisp color-coded circles
    const endpoints: Array<{ ep: RouteEndpoint; badge: 'A' | 'B'; role: 'start' | 'end' }> = [
      { ep: fromEndpoint, badge: 'A', role: 'start' },
      { ep: toEndpoint, badge: 'B', role: 'end' },
    ];

    for (const { ep, badge, role } of endpoints) {
      const resolvedNode = nodeById.get(ep.id) || endpointAsVirtualNode(ep);
      const cCount = commentCountsByTarget[ep.id] || 0;
      const meta = nodeBadgeMeta(resolvedNode, role);
      const isSelected = selectedNodeId === ep.id;

      const el = buildPinButton({
        text: badge,
        className: `map-pin--${role}${isSelected ? ' map-pin--selected' : ''}`,
        ariaLabel: `${role === 'start' ? 'Start' : 'Ziel'}: ${ep.name}`,
        commentCount: cCount,
        onClick: () => onSelectNode(resolvedNode),
        hoverPin: {
          id: `${role}:${ep.id}`,
          badge: meta.badge,
          badgeTone: meta.tone,
          title: ep.name,
          subtitle: ep.subtitle,
          infoLine: nodeInfoLine(resolvedNode),
          commentCount: cCount,
          coordinates: ep.coordinates,
          node: resolvedNode,
          isStart: role === 'start',
          isEnd: role === 'end',
        },
      });

      markersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat(ep.coordinates)
          .addTo(map)
      );
    }
  }, [
    graph,
    customDestinationNodes,
    commentCountsByTarget,
    activeRoute,
    activeWeekendTour,
    selectedSequenceId,
    fromEndpoint,
    toEndpoint,
    viaStops,
    selectedNodeId,
    showKnowledgeOverlay,
    onSelectNode,
    onSelectSequence,
    openHoverForCoords,
    scheduleCloseHover,
  ]);

  const handleResetView = () => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    mapRef.current?.flyTo({
      center: graph.pilot_region.center,
      zoom: graph.pilot_region.default_zoom,
      duration: prefersReducedMotion ? 0 : 350,
    });
  };

  const activePickText =
    sequencePickLabel ||
    (mapPickMode === 'start'
      ? 'Start'
      : mapPickMode === 'end'
        ? 'Ziel'
        : mapPickMode === 'via'
          ? 'Zwischenstation'
          : null);

  return (
    <section
      ref={stageRef}
      className="map-stage"
      aria-label="Interaktive Karte Alpen & Oberrhein (DE, CH, FR, AT, Norditalien)"
    >
      <div ref={containerRef} className="map-container" />

      <div className="map-hud-top">
        <button
          id="btn-toggle-kg-layer"
          type="button"
          className={`map-pill${showKnowledgeOverlay ? ' map-pill--active' : ''}`}
          onClick={onToggleKnowledgeOverlay}
          aria-pressed={showKnowledgeOverlay}
          title="Alle Orte, Unterkünfte und Events auf der Karte ein- oder ausblenden"
        >
          <Layers size={15} />
          <span>Orte &amp; Events</span>
        </button>

        <button
          id="btn-toggle-rail-layer"
          type="button"
          className={`map-pill${showRailLayer ? ' map-pill--active-rail' : ''}`}
          onClick={() => setShowRailLayer((v) => !v)}
          aria-pressed={showRailLayer}
          title="Europäisches Bahnstrecken-Netz auf der Karte ein- oder ausblenden"
        >
          <TrainFront size={15} />
          <span>Bahnstrecken</span>
        </button>

        <button
          id="btn-toggle-bike-layer"
          type="button"
          className={`map-pill${showBikeLayer ? ' map-pill--active-bike' : ''}`}
          onClick={() => setShowBikeLayer((v) => !v)}
          aria-pressed={showBikeLayer}
          title="Ausgeschilderte Radwege (Waymarked Trails / EuroVelo / Veloland) ein- oder ausblenden"
        >
          <Bike size={15} />
          <span>Radwege</span>
        </button>

        <button
          id="btn-reset-map-view"
          type="button"
          className="map-pill"
          onClick={handleResetView}
          title="Karte wieder auf die Region zentrieren"
        >
          <Compass size={15} />
          <span>Zentrieren</span>
        </button>

        {mapMenu && (
          <div className="map-hud-menu-wrap" ref={mapMenuRef}>
            <button
              id="btn-map-account-menu"
              type="button"
              className={`map-pill map-pill--account${mapMenu.isSignedIn ? ' map-pill--account-signed' : ''}`}
              aria-expanded={mapMenuOpen}
              aria-haspopup="menu"
              aria-controls="map-account-popover"
              onClick={() => setMapMenuOpen((v) => !v)}
              title="Konto, Einstellungen und Hinweise öffnen"
            >
              {mapMenu.isSignedIn ? <Cloud size={15} /> : <User size={15} />}
              <span>{mapMenu.isSignedIn ? 'Konto ✓' : 'Konto & Menü'}</span>
              {mapMenu.isAdmin && <span className="map-pill-tag">Admin</span>}
              <ChevronDown
                size={14}
                className={`map-pill-chevron${mapMenuOpen ? ' map-pill-chevron--open' : ''}`}
                aria-hidden="true"
              />
            </button>

            {mapMenuOpen && (
              <div
                id="map-account-popover"
                className="map-account-popover"
                role="menu"
                aria-label="Konto, Einstellungen und Hinweise"
              >
                <div className="map-account-section-label">Konto &amp; Privat</div>
                <button
                  id="btn-map-menu-account"
                  type="button"
                  role="menuitem"
                  className="map-account-item"
                  onClick={() => {
                    setMapMenuOpen(false);
                    mapMenu.onOpenAccount();
                  }}
                >
                  <Cloud size={15} className="map-account-item-icon" aria-hidden="true" />
                  <span className="map-account-item-text">
                    <strong>{mapMenu.isSignedIn ? 'Konto & Privat' : 'Konto anbinden (Opt-in)'}</strong>
                    <small>
                      {mapMenu.isSignedIn
                        ? `${mapMenu.privateRoutesCount} Routen · ${mapMenu.privatePlacesCount} Orte`
                        : 'Optional, 0 € Spark · kein Tracking'}
                    </small>
                  </span>
                </button>
                {mapMenu.isAdmin && (
                  <button
                    id="btn-map-menu-admin"
                    type="button"
                    role="menuitem"
                    className="map-account-item"
                    onClick={() => {
                      setMapMenuOpen(false);
                      mapMenu.onOpenAdminCatalog();
                    }}
                  >
                    <Shield size={15} className="map-account-item-icon map-account-item-icon--pine" aria-hidden="true" />
                    <span className="map-account-item-text">
                      <strong>Admin-Katalog (Live)</strong>
                      <small>Orte &amp; Events verwalten</small>
                    </span>
                  </button>
                )}

                <div className="map-account-divider" role="separator" />
                <div className="map-account-section-label">Einstellungen</div>
                <button
                  id="btn-map-menu-profile"
                  type="button"
                  role="menuitem"
                  className="map-account-item"
                  onClick={() => {
                    setMapMenuOpen(false);
                    mapMenu.onOpenProfile();
                  }}
                >
                  <SlidersHorizontal size={15} className="map-account-item-icon map-account-item-icon--pine" aria-hidden="true" />
                  <span className="map-account-item-text">
                    <strong>Einstellungen &amp; Profil</strong>
                    <small>{mapMenu.profileShortLabel} · Standard / Lokal / Konto</small>
                  </span>
                </button>
                <button
                  id="btn-map-menu-quicktrips"
                  type="button"
                  role="menuitem"
                  className="map-account-item"
                  onClick={() => {
                    setMapMenuOpen(false);
                    mapMenu.onOpenQuickTrips();
                  }}
                >
                  <Bookmark size={15} className="map-account-item-icon" aria-hidden="true" />
                  <span className="map-account-item-text">
                    <strong>Schnelltouren</strong>
                    <small>{mapMenu.quickTripsCount} gespeicherte Ziele</small>
                  </span>
                </button>
                <button
                  id="btn-map-menu-import"
                  type="button"
                  role="menuitem"
                  className="map-account-item"
                  onClick={() => {
                    setMapMenuOpen(false);
                    mapMenu.onImportFile();
                  }}
                >
                  <Upload size={15} className="map-account-item-icon" aria-hidden="true" />
                  <span className="map-account-item-text">
                    <strong>Tour / GPX / ICS / JSON importieren</strong>
                    <small>Tracks mit Bahn-Hubs verknüpfen</small>
                  </span>
                </button>

                <div className="map-account-divider" role="separator" />
                <div className="map-account-section-label">Hinweise &amp; Rechtliches</div>
                <button
                  id="btn-map-menu-hint"
                  type="button"
                  role="menuitem"
                  className="map-account-item"
                  onClick={() => {
                    setMapMenuOpen(false);
                    mapMenu.onGiveHint();
                  }}
                >
                  <MessageSquarePlus size={15} className="map-account-item-icon" aria-hidden="true" />
                  <span className="map-account-item-text">
                    <strong>Hinweis zu Ort/Route geben</strong>
                    <small>Tipps lokal im Hub ergänzen</small>
                  </span>
                </button>
                <button
                  id="btn-map-menu-privacy"
                  type="button"
                  role="menuitem"
                  className="map-account-item"
                  onClick={() => {
                    setMapMenuOpen(false);
                    mapMenu.onOpenLegal('privacy');
                  }}
                >
                  <ShieldCheck size={15} className="map-account-item-icon" aria-hidden="true" />
                  <span className="map-account-item-text">
                    <strong>Datenschutz &amp; Hinweise (DSGVO)</strong>
                    <small>Kein Tracking · lokale Speicherung</small>
                  </span>
                </button>
                <button
                  id="btn-map-menu-disclaimer"
                  type="button"
                  role="menuitem"
                  className="map-account-item"
                  onClick={() => {
                    setMapMenuOpen(false);
                    mapMenu.onOpenLegal('disclaimer');
                  }}
                >
                  <Scale size={15} className="map-account-item-icon" aria-hidden="true" />
                  <span className="map-account-item-text">
                    <strong>Haftungsausschluss &amp; Regeln</strong>
                    <small>Unverbindliche Fahrplan- &amp; Routendaten</small>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {activePickText && (
          <div className="map-pill map-pill--picking" role="status">
            <Crosshair size={14} />
            <span>
              Auf Karte tippen für <strong>{activePickText}</strong>
            </span>
            <button
              type="button"
              onClick={onCancelMapPick}
              aria-label="Kartenauswahl abbrechen"
              style={{
                border: 'none',
                background: 'rgba(255,255,255,0.2)',
                color: 'var(--color-surface-white)',
                borderRadius: 99,
                width: 20,
                height: 20,
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={12} />
            </button>
          </div>
        )}
      </div>

      {/* Interactive Mouseover Popover for Compact Pins */}
      {hoveredPin && (
        <div
          className={`map-hover-card${hoveredPin.placeBelow ? ' map-hover-card--below' : ''}`}
          style={{ left: hoveredPin.x, top: hoveredPin.y }}
          role="dialog"
          aria-label={`Details und Aktionen für ${hoveredPin.title}`}
          onMouseEnter={cancelCloseHover}
          onMouseLeave={() => scheduleCloseHover(150)}
        >
          <div className="map-hover-top">
            <span className={`map-hover-badge map-hover-badge--${hoveredPin.badgeTone}`}>
              {hoveredPin.badge}
            </span>
            {hoveredPin.commentCount ? (
              <span className="map-hover-comments">{hoveredPin.commentCount} Notiz(en)</span>
            ) : null}
          </div>

          <strong className="map-hover-title">{hoveredPin.title}</strong>
          <span className="map-hover-sub">{hoveredPin.subtitle}</span>

          {hoveredPin.infoLine && (
            <p className="map-hover-info">{hoveredPin.infoLine}</p>
          )}

          <div className="map-hover-actions">
            {hoveredPin.node && !hoveredPin.isStart && (
              <button
                type="button"
                className="map-hover-btn"
                onClick={() => {
                  onSetStartNode(hoveredPin.node!);
                  setHoveredPin(null);
                }}
              >
                <MapPin size={11} /> Start
              </button>
            )}
            {hoveredPin.node && !hoveredPin.isEnd && (
              <button
                type="button"
                className="map-hover-btn"
                onClick={() => {
                  onSetEndNode(hoveredPin.node!);
                  setHoveredPin(null);
                }}
              >
                <Flag size={11} /> Ziel
              </button>
            )}
            {hoveredPin.node && (
              <button
                type="button"
                className="map-hover-btn map-hover-btn--primary"
                onClick={() => {
                  onSelectNode(hoveredPin.node!);
                  setHoveredPin(null);
                }}
              >
                <Info size={11} /> Details
              </button>
            )}
            {hoveredPin.sequence && (
              <button
                type="button"
                className="map-hover-btn map-hover-btn--primary"
                onClick={() => {
                  onSelectSequence(hoveredPin.sequence!.id);
                  setHoveredPin(null);
                }}
              >
                <Info size={11} /> Sequenz öffnen
              </button>
            )}
            {hoveredPin.sequence?.kind === 'bike_stage' && onShareSequenceGpx && (
              <button
                type="button"
                className="map-hover-btn"
                onClick={() => {
                  onShareSequenceGpx(hoveredPin.sequence!);
                  setHoveredPin(null);
                }}
              >
                <Share2 size={11} /> OsmAnd GPX
              </button>
            )}
            <a
              className="map-hover-btn"
              href={`osmandmaps://?lat=${hoveredPin.coordinates[1].toFixed(6)}&lon=${hoveredPin.coordinates[0].toFixed(6)}&z=14&title=${encodeURIComponent(hoveredPin.title)}`}
              title="Punkt direkt in OsmAnd Maps auf dem Smartphone öffnen"
            >
              <ExternalLink size={11} /> OsmAnd
            </a>
          </div>
        </div>
      )}

      {hoveredSegment && !hoveredPin && (
        <div
          className={`map-hover-card${hoveredSegment.placeBelow ? ' map-hover-card--below' : ''}`}
          style={{ left: hoveredSegment.x, top: hoveredSegment.y }}
          role="dialog"
          aria-label={`Etappe ${hoveredSegment.fromLabel} nach ${hoveredSegment.toLabel}`}
          onMouseEnter={cancelCloseSegment}
          onMouseLeave={() => scheduleCloseSegment(160)}
        >
          <div className="map-hover-top">
            <span className={`map-hover-badge map-hover-badge--${hoveredSegment.badgeTone}`}>
              {hoveredSegment.modeLabel}
              {hoveredSegment.leg.lineName ? ` · ${hoveredSegment.leg.lineName}` : ''}
            </span>
          </div>

          <strong className="map-hover-title">
            {hoveredSegment.fromLabel} → {hoveredSegment.toLabel}
          </strong>
          <span className="map-hover-sub">
            {hoveredSegment.leg.durationMin} Min. · {hoveredSegment.leg.distanceKm.toFixed(1)} km ·{' '}
            {hoveredSegment.leg.departTime}–{hoveredSegment.leg.arriveTime}
          </span>

          {(hoveredSegment.leg.mode === 'bike' || hoveredSegment.leg.mode === 'walk') &&
          hoveredSegment.leg.elevationGainM > 0 ? (
            <p className="map-hover-info">↗ {hoveredSegment.leg.elevationGainM} hm</p>
          ) : hoveredSegment.leg.bikeCarriage?.cost ? (
            <p className="map-hover-info">
              Radmitnahme: {hoveredSegment.leg.bikeCarriage.cost}
            </p>
          ) : null}

          <div className="map-hover-actions">
            {onOverrideRouteSegment &&
              (hoveredSegment.leg.mode === 'rail' ||
                hoveredSegment.leg.mode === 'sbahn' ||
                hoveredSegment.leg.mode === 'bus') && (
                <button
                  type="button"
                  className="map-hover-btn map-hover-btn--primary"
                  onClick={() => {
                    onOverrideRouteSegment(hoveredSegment.leg, hoveredSegment.legIndex, 'bike');
                    setHoveredSegment(null);
                  }}
                >
                  <Bike size={11} /> Per Rad statt{' '}
                  {hoveredSegment.leg.mode === 'bus' ? 'Bus' : 'Zug'}
                </button>
              )}
            {onOverrideRouteSegment &&
              (hoveredSegment.leg.mode === 'bike' || hoveredSegment.leg.mode === 'walk') && (
                <button
                  type="button"
                  className="map-hover-btn map-hover-btn--primary"
                  onClick={() => {
                    onOverrideRouteSegment(hoveredSegment.leg, hoveredSegment.legIndex, 'transit');
                    setHoveredSegment(null);
                  }}
                >
                  <TrainFront size={11} /> Per Bahn statt{' '}
                  {hoveredSegment.leg.mode === 'walk' ? 'Fuß' : 'Rad'}
                </button>
              )}
            <a
              className="map-hover-btn"
              href={`osmandmaps://?lat=${hoveredSegment.coordinates[1].toFixed(6)}&lon=${hoveredSegment.coordinates[0].toFixed(6)}&z=13&title=${encodeURIComponent(`${hoveredSegment.fromLabel} → ${hoveredSegment.toLabel}`)}`}
              title="Punkt direkt in OsmAnd Maps auf dem Smartphone öffnen"
            >
              <ExternalLink size={11} /> OsmAnd
            </a>
          </div>
        </div>
      )}

      {mapError && (
        <div role="alert" className="alert-banner alert-banner--warning map-error-toast">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{mapError}</span>
        </div>
      )}

      <div className="map-legend" aria-label="Kartenlegende">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--color-transit-cyan)' }} />
          Bahn
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--color-eco-emerald)' }} />
          Rad
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--color-alpine-forest)' }} />
          Fuß
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--color-hub-amber)' }} />
          Bus
        </span>
        <span className="map-legend-hint" style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>
          · Pin-Hover: Infos &amp; Aktionen · Strecken-Hover: Etappe wechseln
        </span>
      </div>
    </section>
  );
}
