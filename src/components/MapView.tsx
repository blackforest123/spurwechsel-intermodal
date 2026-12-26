import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { AlertTriangle, Compass, Crosshair, Layers, X } from 'lucide-react';
import type {
  ComputedRoute,
  KnowledgeGraph,
  KnowledgeNode,
  RouteEndpoint,
  WeekendTour,
} from '../types/graph';

interface MapViewProps {
  graph: KnowledgeGraph;
  customDestinationNodes: KnowledgeNode[];
  commentCountsByTarget: Record<string, number>;
  activeRoute: ComputedRoute | null;
  activeWeekendTour: WeekendTour | null;
  selectedSequenceId: string | null;
  fromEndpoint: RouteEndpoint;
  toEndpoint: RouteEndpoint;
  selectedNodeId: string | null;
  showKnowledgeOverlay: boolean;
  mapPickMode: 'start' | 'end' | null;
  sequencePickLabel: string | null;
  onCancelMapPick: () => void;
  onToggleKnowledgeOverlay: () => void;
  onSelectNode: (node: KnowledgeNode) => void;
  onSelectSequence: (sequenceId: string | null) => void;
  onMapClickLocation: (lng: number, lat: number) => void;
}

const MODE_COLORS: Record<string, string> = {
  rail: '#1d4e78',
  sbahn: '#2e6ea3',
  bike: '#c05a2b',
  walk: '#2d6a4f',
  bus: '#9a6116',
};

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
  return {
    type: 'FeatureCollection',
    features: graph.edges.map((edge) => ({
      type: 'Feature',
      properties: {
        id: edge.id,
        mode: edge.mode,
        color: MODE_COLORS[edge.mode] || '#45564c',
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
        const activeColor = seq.kind === 'transit' ? '#1d4e78' : '#c05a2b';
        features.push({
          type: 'Feature',
          properties: {
            edgeId: seq.id,
            mode: seq.kind === 'transit' ? 'rail' : 'bike',
            color: isSelected ? activeColor : '#94a3b8',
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
            color: '#c05a2b',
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
        color: MODE_COLORS[leg.mode] || '#1b4332',
        legIndex: index,
      },
      geometry: {
        type: 'LineString',
        coordinates: leg.geometry,
      },
    })),
  };
}

export default function MapView({
  graph,
  customDestinationNodes,
  commentCountsByTarget,
  activeRoute,
  activeWeekendTour,
  selectedSequenceId,
  fromEndpoint,
  toEndpoint,
  selectedNodeId,
  showKnowledgeOverlay,
  mapPickMode,
  sequencePickLabel,
  onCancelMapPick,
  onToggleKnowledgeOverlay,
  onSelectNode,
  onSelectSequence,
  onMapClickLocation,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const fallbackAppliedRef = useRef(false);
  const mapClickCbRef = useRef(onMapClickLocation);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    mapClickCbRef.current = onMapClickLocation;
  }, [onMapClickLocation]);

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
            'line-width': 2.4,
            'line-opacity': 0.28,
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
            'line-width': 2.1,
            'line-opacity': 0.3,
            'line-dasharray': [2.5, 2],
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
            'line-color': '#ffffff',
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

      setMapReady(true);
    };

    map.on('style.load', attachLayers);

    map.on('click', (evt) => {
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

  // Update active route / weekend tour geometry and frame bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const source = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(buildActiveRouteGeoJson(activeRoute, activeWeekendTour, selectedSequenceId));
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

      if (focusedSeq) {
        if (focusedSeq.kind === 'overnight' && focusedSeq.location_coordinates) {
          map.flyTo({
            center: focusedSeq.location_coordinates,
            zoom: 12.6,
            duration: 650,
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
            padding: { top: 85, bottom: 95, left: 70, right: 70 },
            maxZoom: 12.2,
            duration: 650,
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
          padding: { top: 80, bottom: 90, left: 60, right: 60 },
          maxZoom: 11.8,
          duration: 650,
        });
      }
      return;
    }

    if (activeRoute && activeRoute.legs.length > 0) {
      const bounds = new maplibregl.LngLatBounds();
      for (const leg of activeRoute.legs) {
        for (const coord of leg.geometry) {
          bounds.extend([coord[0], coord[1]]);
        }
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: { top: 80, bottom: 90, left: 60, right: 60 },
          maxZoom: 12.6,
          duration: 650,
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
    map.flyTo({
      center: node.coordinates,
      zoom: Math.max(map.getZoom(), 11.4),
      duration: 600,
    });
  }, [selectedNodeId, mapReady, activeWeekendTour, graph, customDestinationNodes]);

  // Render interactive markers for hubs, regions, custom community destinations, weekend sequences, and free start/end pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const visibleNodes: KnowledgeNode[] = [
      ...graph.nodes.filter((node) => {
        if (node.type === 'accommodation' || node.type === 'event') {
          return showKnowledgeOverlay;
        }
        return true;
      }),
      ...customDestinationNodes,
    ];

    for (const node of visibleNodes) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `map-marker map-marker--${node.type}${
        selectedNodeId === node.id ? ' map-marker--selected' : ''
      }`;
      el.setAttribute('aria-label', `${node.name} (${node.region_label}) öffnen`);

      const prefix =
        node.type === 'hub'
          ? '●'
          : node.type === 'accommodation'
            ? '⌂'
            : node.type === 'event'
              ? '★'
              : node.type === 'custom_destination'
                ? '✦'
                : '▲';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = `${prefix} ${node.short_name}`;
      el.appendChild(nameSpan);

      const commentCount = commentCountsByTarget[node.id] || 0;
      if (commentCount > 0) {
        const cmtSpan = document.createElement('span');
        cmtSpan.className = 'marker-comment-count';
        cmtSpan.textContent = `${commentCount}`;
        el.appendChild(cmtSpan);
      } else if (node.is_core_hub) {
        const countrySpan = document.createElement('span');
        countrySpan.className = 'marker-country';
        countrySpan.textContent = node.country;
        el.appendChild(countrySpan);
      }

      el.addEventListener('click', (evt) => {
        evt.stopPropagation();
        onSelectNode(node);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(node.coordinates)
        .addTo(map);
      markersRef.current.push(marker);
    }

    // Weekend tour interactive sequence markers
    if (activeWeekendTour) {
      const sequences =
        activeWeekendTour.sequences && activeWeekendTour.sequences.length > 0
          ? [...activeWeekendTour.sequences].sort((a, b) => a.order - b.order)
          : null;

      if (sequences) {
        for (const seq of sequences) {
          let coords: [number, number] | undefined;
          let label = '';
          if (seq.kind === 'overnight') {
            coords = seq.location_coordinates;
            label = `${seq.order} · ⌂ ${(seq.location_name || seq.title).slice(0, 26)}`;
          } else if (seq.kind === 'transit') {
            coords = seq.order === 1 ? seq.to_coordinates : seq.from_coordinates || seq.to_coordinates;
            const stName =
              seq.order === 1 ? seq.to_name || 'Start-Bf' : seq.from_name || 'Rück-Bf';
            label = `${seq.order} · 🚆 ${stName.split('(')[0].trim().slice(0, 22)}`;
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
            label = `${seq.order} · 🚲 ${seq.day_label.slice(0, 2)} (${seq.distance_km ?? '?'} km)`;
          }

          if (!coords) continue;

          const isSeqSelected = selectedSequenceId === seq.id;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `map-marker map-marker--weekend-day${
            isSeqSelected ? ' map-marker--weekend-active' : ''
          }`;
          btn.textContent = label;
          btn.addEventListener('click', (evt) => {
            evt.stopPropagation();
            onSelectSequence(isSeqSelected ? null : seq.id);
          });

          markersRef.current.push(
            new maplibregl.Marker({ element: btn, anchor: 'center' })
              .setLngLat(coords)
              .addTo(map)
          );
        }
      } else {
        const startEl = document.createElement('div');
        startEl.className = 'map-marker map-marker--weekend-day';
        startEl.textContent = `Start · ${activeWeekendTour.start_station.short_name}`;
        markersRef.current.push(
          new maplibregl.Marker({ element: startEl, anchor: 'center' })
            .setLngLat(activeWeekendTour.start_station.coordinates)
            .addTo(map)
        );
      }
    } else {
      // Add distinct A / B pins for free custom endpoints not already shown as custom_destination pins
      const renderedIds = new Set(visibleNodes.map((n) => n.id));
      const freeEndpoints: Array<{ ep: RouteEndpoint; badge: 'A' | 'B' }> = [];
      if (fromEndpoint.kind === 'custom' && !renderedIds.has(fromEndpoint.id)) {
        freeEndpoints.push({ ep: fromEndpoint, badge: 'A' });
      }
      if (toEndpoint.kind === 'custom' && !renderedIds.has(toEndpoint.id)) {
        freeEndpoints.push({ ep: toEndpoint, badge: 'B' });
      }

      for (const { ep, badge } of freeEndpoints) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `map-marker map-marker--free-${badge.toLowerCase()}`;
        el.textContent = `${badge} · ${ep.shortName}`;
        el.addEventListener('click', (evt) => {
          evt.stopPropagation();
          onMapClickLocation(ep.coordinates[0], ep.coordinates[1]);
        });

        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat(ep.coordinates)
          .addTo(map);
        markersRef.current.push(marker);
      }
    }
  }, [
    graph,
    customDestinationNodes,
    commentCountsByTarget,
    activeWeekendTour,
    selectedSequenceId,
    fromEndpoint,
    toEndpoint,
    selectedNodeId,
    showKnowledgeOverlay,
    onSelectNode,
    onSelectSequence,
    onMapClickLocation,
  ]);

  const handleResetView = () => {
    mapRef.current?.flyTo({
      center: graph.pilot_region.center,
      zoom: graph.pilot_region.default_zoom,
      duration: 600,
    });
  };

  const activePickText =
    sequencePickLabel || (mapPickMode === 'start' ? 'Start' : mapPickMode === 'end' ? 'Ziel' : null);

  return (
    <section
      className="map-stage"
      aria-label="Interaktive Karte Freiburg, Schwarzwald, Elsass und Schweiz"
    >
      <div ref={containerRef} className="map-container" />

      <div className="map-hud-top">
        <button
          id="btn-toggle-kg-layer"
          type="button"
          className={`map-pill${showKnowledgeOverlay ? ' map-pill--active' : ''}`}
          onClick={onToggleKnowledgeOverlay}
        >
          <Layers size={15} />
          <span>
            Unterkünfte &amp; Events {showKnowledgeOverlay ? 'aktiv' : 'aus'}
          </span>
        </button>

        <button
          id="btn-reset-map-view"
          type="button"
          className="map-pill"
          onClick={handleResetView}
        >
          <Compass size={15} />
          <span>Region zentrieren</span>
        </button>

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
                color: '#ffffff',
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

      {mapError && (
        <div role="alert" className="alert-banner alert-banner--warning map-error-toast">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{mapError}</span>
        </div>
      )}

      <div className="map-legend" aria-label="Kartenlegende">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#1d4e78' }} />
          Bahn / S-Bahn
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#c05a2b' }} />
          Radroute
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#2d6a4f' }} />
          Fußweg
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#9a6116' }} />
          Bus
        </span>
        <span style={{ color: 'var(--ink-muted)', fontWeight: 500 }}>
          · Tipp: Beliebigen Punkt auf der Karte anklicken für freie Route &amp; Kommentar
        </span>
      </div>
    </section>
  );
}
