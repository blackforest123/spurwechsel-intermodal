import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { AlertTriangle, Compass, Layers } from 'lucide-react';
import type { ComputedRoute, KnowledgeGraph, KnowledgeNode } from '../types/graph';

interface MapViewProps {
  graph: KnowledgeGraph;
  activeRoute: ComputedRoute | null;
  selectedNodeId: string | null;
  showKnowledgeOverlay: boolean;
  onToggleKnowledgeOverlay: () => void;
  onSelectNode: (node: KnowledgeNode) => void;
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
        isDashed: edge.mode === 'bike' || edge.mode === 'walk',
      },
      geometry: {
        type: 'LineString',
        coordinates: edge.geometry,
      },
    })),
  };
}

function buildActiveRouteGeoJson(route: ComputedRoute | null): GeoJSON.FeatureCollection {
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
  activeRoute,
  selectedNodeId,
  showKnowledgeOverlay,
  onToggleKnowledgeOverlay,
  onSelectNode,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const fallbackAppliedRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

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
            'line-width': 2.5,
            'line-opacity': 0.32,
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
            'line-width': 2.2,
            'line-opacity': 0.34,
            'line-dasharray': [2.5, 2],
          },
        });
      }

      if (!map.getSource('active-route')) {
        map.addSource('active-route', {
          type: 'geojson',
          data: buildActiveRouteGeoJson(activeRoute),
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

  // Update active route geometry and smoothly frame bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const source = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(buildActiveRouteGeoJson(activeRoute));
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
          padding: { top: 75, bottom: 90, left: 60, right: 60 },
          maxZoom: 12.2,
          duration: 650,
        });
      }
    }
  }, [activeRoute, mapReady]);

  // Render interactive markers for hubs, regions, and optional Knowledge Graph nodes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const visibleNodes = graph.nodes.filter((node) => {
      if (node.type === 'accommodation' || node.type === 'event') {
        return showKnowledgeOverlay;
      }
      return true;
    });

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
              : '▲';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = `${prefix} ${node.short_name}`;
      el.appendChild(nameSpan);

      if (node.is_core_hub) {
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
  }, [graph, selectedNodeId, showKnowledgeOverlay, onSelectNode]);

  const handleResetView = () => {
    mapRef.current?.flyTo({
      center: graph.pilot_region.center,
      zoom: graph.pilot_region.default_zoom,
      duration: 600,
    });
  };

  return (
    <section className="map-stage" aria-label="Interaktive Karte Südbaden, Schwarzwald und Vogesen">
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
            Wissensgraph-Ebene: Unterkünfte &amp; Events {showKnowledgeOverlay ? 'aktiv' : 'aus'}
          </span>
        </button>

        <button
          id="btn-reset-map-view"
          type="button"
          className="map-pill"
          onClick={handleResetView}
        >
          <Compass size={15} />
          <span>Pilotregion zentrieren</span>
        </button>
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
          Wanderweg
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#9a6116' }} />
          Grenzbus
        </span>
      </div>
    </section>
  );
}
