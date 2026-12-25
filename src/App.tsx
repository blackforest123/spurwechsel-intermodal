import { useEffect, useMemo, useState } from 'react';
import {
  Accessibility,
  AlertTriangle,
  ArrowUpDown,
  Bike,
  Bus,
  CalendarPlus,
  Compass,
  Database,
  Download,
  ExternalLink,
  Footprints,
  Leaf,
  Map as MapIcon,
  Navigation,
  RefreshCw,
  Route,
  TrainFront,
} from 'lucide-react';
import type {
  ComputedRoute,
  KnowledgeGraph,
  KnowledgeNode,
  RoutePreference,
  TravelProfile,
} from './types/graph';
import { findIntermodalRoutes } from './lib/router';
import {
  downloadRouteGpx,
  downloadRouteIcs,
  getBookingLinks,
} from './lib/exporters';
import MapView from './components/MapView';
import HubInspector from './components/HubInspector';
import JourneyModeModal from './components/JourneyModeModal';
import GraphDataDrawer from './components/GraphDataDrawer';
import LiveTimetableCard from './components/LiveTimetableCard';

interface PresetTrip {
  id: string;
  label: string;
  from: string;
  to: string;
  profile: TravelProfile;
}

const PRESET_TRIPS: PresetTrip[] = [
  { id: 'fr-colmar', label: 'Freiburg → Colmar (DE/FR)', from: 'freiburg-hbf', to: 'colmar', profile: 'bike' },
  { id: 'fr-basel', label: 'Freiburg → Basel SBB (DE/CH)', from: 'freiburg-hbf', to: 'basel-sbb', profile: 'bike' },
  { id: 'fr-feldberg', label: 'Freiburg → Feldberg', from: 'freiburg-hbf', to: 'feldberg-pass', profile: 'bike' },
  { id: 'lo-zurich', label: 'Lörrach → Zürich HB (CH)', from: 'loerrach', to: 'zuerich-hb', profile: 'bike' },
  { id: 'og-titisee', label: 'Offenburg → Titisee', from: 'offenburg', to: 'titisee', profile: 'bike' },
  { id: 'fr-munster', label: 'Freiburg → Vogesen', from: 'freiburg-hbf', to: 'munster-vogesen', profile: 'bike' },
];

const MODE_META: Record<string, { label: string; className: string }> = {
  rail: { label: 'Bahn', className: 'badge--rail' },
  sbahn: { label: 'S-Bahn', className: 'badge--sbahn' },
  bike: { label: 'Rad', className: 'badge--bike' },
  walk: { label: 'Fuß', className: 'badge--walk' },
  bus: { label: 'Bus', className: 'badge--bus' },
};

function ModeIcon({ mode, size = 13 }: { mode: string; size?: number }) {
  if (mode === 'bike') return <Bike size={size} />;
  if (mode === 'walk') return <Footprints size={size} />;
  if (mode === 'bus') return <Bus size={size} />;
  return <TrainFront size={size} />;
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} Min.`;
  return `${h} Std. ${String(m).padStart(2, '0')} Min.`;
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function App() {
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [fromId, setFromId] = useState('freiburg-hbf');
  const [toId, setToId] = useState('colmar');
  const [profile, setProfile] = useState<TravelProfile>('bike');
  const [preference, setPreference] = useState<RoutePreference>('balanced');
  const [departureTime, setDepartureTime] = useState('09:15');
  const [travelDate, setTravelDate] = useState(todayIso);

  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showKnowledgeOverlay, setShowKnowledgeOverlay] = useState(false);
  const [showJourneyMode, setShowJourneyMode] = useState(false);
  const [showGraphDrawer, setShowGraphDrawer] = useState(false);
  const [mobileView, setMobileView] = useState<'planner' | 'map'>('planner');

  // Optional live BRouter OSM bike-geometry enrichment
  const [osmOverrides, setOsmOverrides] = useState<
    Record<string, { coordinates: [number, number][]; distance_km: number; elevation_gain_m: number; duration_min: number }>
  >({});
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmMessage, setOsmMessage] = useState<{ kind: 'info' | 'warning'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadGraph = async () => {
      const candidates = ['./data/knowledge-graph.json', '/api/graph'];
      let lastErr = 'Unbekannter Fehler';
      for (const url of candidates) {
        try {
          const res = await fetch(url);
          if (!res.ok) {
            lastErr = `HTTP ${res.status}`;
            continue;
          }
          const data = (await res.json()) as KnowledgeGraph;
          if (!cancelled) setGraph(data);
          return;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : 'Netzwerkfehler';
        }
      }
      if (!cancelled) {
        setLoadError(`Wissensgraph konnte nicht geladen werden: ${lastErr}`);
      }
    };
    loadGraph();
    return () => {
      cancelled = true;
    };
  }, []);

  const nodeMap = useMemo(() => {
    if (!graph) return new Map<string, KnowledgeNode>();
    return new Map(graph.nodes.map((n) => [n.id, n]));
  }, [graph]);

  const coreHubs = useMemo(
    () => (graph ? graph.nodes.filter((n) => n.is_core_hub) : []),
    [graph]
  );

  const regionNodes = useMemo(
    () => (graph ? graph.nodes.filter((n) => n.type === 'region' || n.type === 'poi') : []),
    [graph]
  );

  const baseRoutes = useMemo(() => {
    if (!graph) return [];
    return findIntermodalRoutes(graph, {
      fromId,
      toId,
      departureTime,
      profile,
      preference,
    });
  }, [graph, fromId, toId, departureTime, profile, preference]);

  // Apply any fetched OSM bike leg refinements transparently
  const routes: ComputedRoute[] = useMemo(() => {
    return baseRoutes.map((route) => {
      let updated = false;
      const nextLegs = route.legs.map((leg) => {
        const key = `${leg.edgeId}:${leg.fromNodeId}->${leg.toNodeId}`;
        const override = osmOverrides[key];
        if (!override) return leg;
        updated = true;
        return {
          ...leg,
          geometry: override.coordinates,
          distanceKm: override.distance_km,
          elevationGainM: override.elevation_gain_m,
          osmEnriched: true,
        };
      });
      if (!updated) return route;
      const totalDistanceKm = Number(
        nextLegs.reduce((sum, l) => sum + l.distanceKm, 0).toFixed(1)
      );
      const bikeDistanceKm = Number(
        nextLegs.filter((l) => l.mode === 'bike').reduce((sum, l) => sum + l.distanceKm, 0).toFixed(1)
      );
      const totalElevationGainM = nextLegs.reduce((sum, l) => sum + l.elevationGainM, 0);
      return {
        ...route,
        legs: nextLegs,
        totalDistanceKm,
        bikeDistanceKm,
        totalElevationGainM,
      };
    });
  }, [baseRoutes, osmOverrides]);

  useEffect(() => {
    setSelectedRouteIndex(0);
    setOsmMessage(null);
  }, [fromId, toId, profile, preference]);

  const activeRoute = routes[selectedRouteIndex] || routes[0] || null;
  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) || null : null;
  const bookingLinks = useMemo(
    () =>
      activeRoute
        ? getBookingLinks(activeRoute, nodeMap, travelDate, departureTime, profile === 'bike')
        : [],
    [activeRoute, nodeMap, travelDate, departureTime, profile]
  );

  const liveTransitPair = useMemo(() => {
    if (!activeRoute) return null;
    const transitLegs = activeRoute.legs.filter(
      (l) => l.mode === 'rail' || l.mode === 'sbahn' || l.mode === 'bus'
    );
    if (transitLegs.length === 0) return null;
    const fromNode = nodeMap.get(transitLegs[0].fromNodeId);
    const toNode = nodeMap.get(transitLegs[transitLegs.length - 1].toNodeId);
    if (!fromNode || !toNode) return null;
    return { fromNode, toNode };
  }, [activeRoute, nodeMap]);

  const handleSwap = () => {
    setFromId(toId);
    setToId(fromId);
  };

  const handlePreset = (preset: PresetTrip) => {
    setFromId(preset.from);
    setToId(preset.to);
    setProfile(preset.profile);
    setSelectedRouteIndex(0);
  };

  const handleEnrichBikeLegsWithOsm = async () => {
    if (!activeRoute) return;
    const bikeLegs = activeRoute.legs.filter((l) => l.mode === 'bike');
    if (bikeLegs.length === 0) return;

    setOsmLoading(true);
    setOsmMessage(null);

    let enrichedCount = 0;
    let lastError = '';
    const nextOverrides: typeof osmOverrides = {};

    for (const leg of bikeLegs) {
      const fromNode = nodeMap.get(leg.fromNodeId);
      const toNode = nodeMap.get(leg.toNodeId);
      if (!fromNode || !toNode) continue;

      try {
        const params = new URLSearchParams({
          fromLng: String(fromNode.coordinates[0]),
          fromLat: String(fromNode.coordinates[1]),
          toLng: String(toNode.coordinates[0]),
          toLat: String(toNode.coordinates[1]),
          profile: 'trekking',
        });

        let resolved:
          | { coordinates: [number, number][]; distance_km: number; elevation_gain_m: number; duration_min: number }
          | null = null;

        // 1. Try Node/Cloud Run backend proxy first
        try {
          const proxyRes = await fetch(`/api/bike-route?${params.toString()}`);
          const contentType = proxyRes.headers.get('content-type') || '';
          if (proxyRes.ok && contentType.includes('application/json')) {
            const payload = await proxyRes.json();
            if (Array.isArray(payload.coordinates) && payload.coordinates.length > 2) {
              resolved = {
                coordinates: payload.coordinates.map((c: number[]) => [c[0], c[1]]),
                distance_km: payload.distance_km,
                elevation_gain_m: payload.elevation_gain_m,
                duration_min: payload.duration_min,
              };
            }
          }
        } catch {
          // Ignore and try direct BRouter on static hosts (e.g. GitHub Pages)
        }

        // 2. Direct BRouter OSM GeoJSON fallback for static GitHub Pages
        if (!resolved) {
          const directUrl = `https://brouter.de/brouter?lonlats=${fromNode.coordinates[0]},${fromNode.coordinates[1]}|${toNode.coordinates[0]},${toNode.coordinates[1]}&profile=trekking&alternativeidx=0&format=geojson`;
          const directRes = await fetch(directUrl);
          if (directRes.ok) {
            const geojson = await directRes.json();
            const feature = geojson?.features?.[0];
            const rawCoords = feature?.geometry?.coordinates;
            const props = feature?.properties || {};
            if (Array.isArray(rawCoords) && rawCoords.length > 2) {
              resolved = {
                coordinates: rawCoords.map((pt: number[]) => [Number(pt[0]), Number(pt[1])]),
                distance_km: Number(((Number(props['track-length']) || 0) / 1000).toFixed(1)),
                elevation_gain_m: Math.round(Number(props['filtered ascend']) || 0),
                duration_min: Math.max(5, Math.round((Number(props['total-time']) || 0) / 60)),
              };
            }
          } else {
            lastError = `BRouter antwortete mit HTTP ${directRes.status}.`;
          }
        }

        if (resolved) {
          const key = `${leg.edgeId}:${leg.fromNodeId}->${leg.toNodeId}`;
          nextOverrides[key] = resolved;
          enrichedCount += 1;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Netzwerkfehler';
      }
    }

    if (enrichedCount > 0) {
      setOsmOverrides((prev) => ({ ...prev, ...nextOverrides }));
      setOsmMessage({
        kind: 'info',
        text: `${enrichedCount} Rad-Etappe(n) mit metergenauer OpenStreetMap-Streckenführung & Höhenmetern aktualisiert.`,
      });
    } else {
      setOsmMessage({
        kind: 'warning',
        text: lastError || 'OSM-Radrouting aktuell nicht erreichbar – kuratierte Streckenführung bleibt aktiv.',
      });
    }

    setOsmLoading(false);
  };

  if (loadError) {
    return (
      <main style={{ padding: 32, maxWidth: 540, margin: '48px auto' }}>
        <div role="alert" className="alert-banner alert-banner--error">
          <AlertTriangle size={18} />
          <div>
            <strong>Fehler beim Laden</strong>
            <div>{loadError}</div>
          </div>
        </div>
      </main>
    );
  }

  if (!graph) {
    return (
      <main
        style={{
          height: '100vh',
          display: 'grid',
          placeItems: 'center',
          color: 'var(--ink-secondary)',
          fontWeight: 600,
        }}
      >
        Lade Pilotregion Südbaden · Schwarzwald · Vogesen …
      </main>
    );
  }

  const hasBikeLegsInActive = Boolean(activeRoute?.legs.some((l) => l.mode === 'bike'));

  return (
    <div className={`app-shell app-shell--mobile-${mobileView}`}>
      <aside className="sidebar">
        <header className="brand-header">
          <div className="brand-title-group">
            <div className="brand-mark" aria-hidden="true">
              <Route size={20} />
            </div>
            <div>
              <h1>Spurwechsel</h1>
              <p className="brand-subtitle">{graph.pilot_region.name}</p>
            </div>
          </div>

          <button
            id="btn-open-graph-drawer"
            type="button"
            className="icon-btn"
            onClick={() => setShowGraphDrawer(true)}
            title="Wissensgraph-Datenstruktur ansehen"
          >
            <Database size={14} />
            <span>Graph</span>
          </button>
        </header>

        <div className="sidebar-scroll">
          {/* Route Planner Controls */}
          <section className="planner-card" aria-label="Intermodale Routenplanung">
            <div className="station-inputs">
              <div className="station-stack">
                <label className="field-row" htmlFor="select-from">
                  <span className="field-dot field-dot--start" />
                  <span className="field-control-wrap">
                    <span className="field-label">Start</span>
                    <select
                      id="select-from"
                      className="field-select"
                      value={fromId}
                      onChange={(e) => setFromId(e.target.value)}
                    >
                      <optgroup label="Start-Hubs (Bahnhöfe)">
                        {coreHubs.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name} ({n.country})
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Naturregionen &amp; Ziele">
                        {regionNodes.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name} ({n.country})
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </span>
                </label>

                <label className="field-row" htmlFor="select-to">
                  <span className="field-dot field-dot--end" />
                  <span className="field-control-wrap">
                    <span className="field-label">Ziel</span>
                    <select
                      id="select-to"
                      className="field-select"
                      value={toId}
                      onChange={(e) => setToId(e.target.value)}
                    >
                      <optgroup label="Start-Hubs (Bahnhöfe)">
                        {coreHubs.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name} ({n.country})
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Naturregionen &amp; Ziele">
                        {regionNodes.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name} ({n.country})
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </span>
                </label>
              </div>

              <button
                id="btn-swap-stations"
                type="button"
                className="swap-btn"
                onClick={handleSwap}
                aria-label="Start und Ziel tauschen"
                title="Start und Ziel tauschen"
              >
                <ArrowUpDown size={16} />
              </button>
            </div>

            <div className="segmented-control" role="group" aria-label="Mobilitätsprofil">
              <button
                id="profile-bike"
                type="button"
                className={`segment-btn${profile === 'bike' ? ' segment-btn--active' : ''}`}
                onClick={() => setProfile('bike')}
              >
                <Bike size={14} /> Mit Rad
              </button>
              <button
                id="profile-walk"
                type="button"
                className={`segment-btn${profile === 'walk' ? ' segment-btn--active' : ''}`}
                onClick={() => setProfile('walk')}
              >
                <Footprints size={14} /> Zu Fuß
              </button>
              <button
                id="profile-accessible"
                type="button"
                className={`segment-btn${profile === 'accessible' ? ' segment-btn--active' : ''}`}
                onClick={() => setProfile('accessible')}
              >
                <Accessibility size={14} /> Stufenarm
              </button>
            </div>

            <div className="control-grid">
              <label className="compact-input" htmlFor="input-departure-time">
                <span className="field-label">Abfahrt</span>
                <input
                  id="input-departure-time"
                  type="time"
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                />
              </label>

              <label className="compact-input" htmlFor="select-preference">
                <span className="field-label">Priorität</span>
                <select
                  id="select-preference"
                  value={preference}
                  onChange={(e) => setPreference(e.target.value as RoutePreference)}
                >
                  <option value="balanced">Empfohlen (Komfort)</option>
                  <option value="fastest">Schnellste Verbindung</option>
                  <option value="scenic_bike">Mehr Radanteil</option>
                </select>
              </label>
            </div>

            <div>
              <div className="field-label" style={{ marginBottom: 6 }}>
                Pilot-Testrouten
              </div>
              <div className="presets-bar">
                {PRESET_TRIPS.map((preset) => {
                  const isCurrent = preset.from === fromId && preset.to === toId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`preset-chip${isCurrent ? ' preset-chip--active' : ''}`}
                      onClick={() => handlePreset(preset)}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Route Alternatives */}
          {fromId === toId ? (
            <div role="alert" className="alert-banner alert-banner--warning">
              <AlertTriangle size={16} />
              <span>Bitte wähle unterschiedliche Start- und Zielpunkte.</span>
            </div>
          ) : routes.length === 0 ? (
            <div role="alert" className="alert-banner alert-banner--warning">
              <AlertTriangle size={16} />
              <span>
                Für dieses Profil ist im Pilot-Graphen keine passende Verbindung hinterlegt. Probiere
                das Profil „Mit Rad“ oder wähle einen der 7 Start-Hubs.
              </span>
            </div>
          ) : (
            <>
              <div className="section-heading">
                <span>{routes.length} intermodale Verbindungen</span>
                <span>
                  {activeRoute?.crossBorder
                    ? `${activeRoute.countries.join(' ↔ ')} Grenzroute`
                    : 'Regional'}
                </span>
              </div>

              <div className="route-list">
                {routes.map((route, idx) => {
                  const isSelected = idx === selectedRouteIndex;
                  return (
                    <button
                      key={route.id}
                      type="button"
                      className={`route-option${isSelected ? ' route-option--selected' : ''}`}
                      onClick={() => setSelectedRouteIndex(idx)}
                    >
                      <div className="route-option-top">
                        <span className="route-times">
                          {route.departTime} → {route.arriveTime}
                        </span>
                        <span className="route-duration">
                          {formatDuration(route.totalDurationMin)}
                        </span>
                      </div>

                      <div className="route-option-title">
                        <span>{route.label}</span>
                        {route.bikeFriendlyScore === 'eingeschränkt' && (
                          <span className="badge badge--danger">Rad eingeschränkt</span>
                        )}
                      </div>

                      <div className="mode-chain">
                        {route.legs.map((leg, legIdx) => {
                          const meta = MODE_META[leg.mode];
                          return (
                            <span
                              key={`${leg.edgeId}-${legIdx}`}
                              className={`badge ${meta.className}`}
                            >
                              <ModeIcon mode={leg.mode} size={11} />
                              {meta.label} {leg.distanceKm} km
                            </span>
                          );
                        })}
                      </div>

                      <div className="route-meta-row">
                        <span>{route.totalDistanceKm} km gesamt</span>
                        <span>·</span>
                        <span>
                          {route.transferCount === 0
                            ? 'Direkt'
                            : `${route.transferCount} ${
                                route.transferCount === 1 ? 'Umstieg' : 'Umstiege'
                              }`}
                        </span>
                        {route.totalElevationGainM > 0 && (
                          <>
                            <span>·</span>
                            <span>↗ {route.totalElevationGainM} hm</span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* Active Route Detail & Itinerary */}
          {activeRoute && (
            <section className="itinerary-card" aria-label="Reiseverlauf und Export">
              <div className="co2-strip">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Leaf size={16} />
                  <span>
                    Ca. <strong>{activeRoute.co2SavedKg.toFixed(1)} kg CO₂</strong> gespart vs. Pkw
                  </span>
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.73rem' }}>
                  {activeRoute.co2TripKg.toFixed(1)} vs. {activeRoute.co2CarKg.toFixed(1)} kg
                </span>
              </div>

              {activeRoute.warnings.length > 0 && (
                <div role="alert" className="alert-banner alert-banner--warning">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {activeRoute.warnings.map((w) => (
                      <span key={w}>{w}</span>
                    ))}
                  </div>
                </div>
              )}

              {osmMessage && (
                <div
                  role="alert"
                  className={`alert-banner ${
                    osmMessage.kind === 'info' ? 'alert-banner--info' : 'alert-banner--warning'
                  }`}
                >
                  <Compass size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{osmMessage.text}</span>
                </div>
              )}

              <div className="timeline">
                {activeRoute.legs.map((leg, idx) => {
                  const fromNode = nodeMap.get(leg.fromNodeId);
                  const toNode = nodeMap.get(leg.toNodeId);
                  const modeMeta = MODE_META[leg.mode];

                  return (
                    <div key={`${leg.edgeId}-${idx}`} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {leg.transferBefore && (
                        <div
                          className={`transfer-card${
                            leg.transferBefore.elevatorStatus === 'caution'
                              ? ' transfer-card--caution'
                              : ''
                          }`}
                        >
                          <div className="transfer-header">
                            <span>
                              Umstieg in {leg.transferBefore.hubName}
                            </span>
                            <span style={{ fontFamily: 'var(--font-mono)' }}>
                              {leg.transferBefore.bufferMin} Min. Puffer
                            </span>
                          </div>
                          <span style={{ color: 'var(--ink-secondary)' }}>
                            {leg.transferBefore.elevatorNotes}
                          </span>
                        </div>
                      )}

                      {leg.stayOnBoardFromPrevious && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--pine-700)', fontWeight: 600, paddingLeft: 66 }}>
                          {leg.mode === 'bike' || leg.mode === 'walk'
                            ? `↳ Direkte Weiterfahrt über ${fromNode?.short_name}`
                            : `↳ Durchgehende Verbindung – sitzen bleiben in ${fromNode?.short_name}`}
                        </div>
                      )}

                      <div className="leg-block">
                        <div className="leg-times">
                          <span>{leg.departTime}</span>
                          <span>{leg.arriveTime}</span>
                        </div>

                        <div className="leg-rail-graphic" aria-hidden="true">
                          <span className="leg-node-dot" />
                          <span className={`leg-line leg-line--${leg.mode}`} />
                          <span className="leg-node-dot" />
                        </div>

                        <div className="leg-body">
                          <button
                            type="button"
                            className="leg-station-btn"
                            onClick={() => fromNode && setSelectedNodeId(fromNode.id)}
                          >
                            {fromNode?.name || leg.fromNodeId}
                          </button>

                          <div className="leg-summary">
                            <span className={`badge ${modeMeta.className}`}>
                              <ModeIcon mode={leg.mode} size={11} />
                              {leg.lineName}
                            </span>
                            <span>{leg.durationMin} Min.</span>
                            <span>·</span>
                            <span>{leg.distanceKm} km</span>
                            {leg.elevationGainM > 0 && (
                              <>
                                <span>·</span>
                                <span>↗ {leg.elevationGainM} hm</span>
                              </>
                            )}
                            {leg.osmEnriched && (
                              <span className="badge badge--walk">OSM live</span>
                            )}
                          </div>

                          <div className="leg-note">
                            <strong>Rad &amp; Zugang:</strong> {leg.bikeCarriage.cost}.{' '}
                            {leg.bikeCarriage.notes}
                          </div>

                          <button
                            type="button"
                            className="leg-station-btn"
                            onClick={() => toNode && setSelectedNodeId(toNode.id)}
                          >
                            {toNode?.name || leg.toNodeId}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {liveTransitPair && (
                <LiveTimetableCard
                  fromNode={liveTransitPair.fromNode}
                  toNode={liveTransitPair.toNode}
                  travelDate={travelDate}
                  departureTime={departureTime}
                  onApplyDepartureTime={(hhmm) => setDepartureTime(hhmm)}
                />
              )}

              {/* Primary Journey Mode + OSM Refinement */}
              <button
                id="btn-start-journey-mode"
                type="button"
                className="btn btn--primary btn--full"
                onClick={() => setShowJourneyMode(true)}
              >
                <Navigation size={15} /> Umstiegs-Modus starten
              </button>

              {hasBikeLegsInActive && (
                <button
                  id="btn-enrich-osm"
                  type="button"
                  className="btn btn--full"
                  disabled={osmLoading}
                  onClick={handleEnrichBikeLegsWithOsm}
                >
                  <RefreshCw size={14} />
                  {osmLoading
                    ? 'Lade OpenStreetMap-Radstrecke …'
                    : 'Rad-Etappe per OSM (BRouter) verfeinern'}
                </button>
              )}

              {/* Hub Exports */}
              <div>
                <div className="field-label" style={{ marginBottom: 6 }}>
                  Hub-Exporte &amp; Kalender
                </div>
                <div className="action-row">
                  <button
                    id="btn-export-gpx"
                    type="button"
                    className="btn"
                    onClick={() => downloadRouteGpx(activeRoute, nodeMap)}
                  >
                    <Download size={14} /> GPX-Datei
                  </button>
                  <button
                    id="btn-export-ics"
                    type="button"
                    className="btn"
                    onClick={() => downloadRouteIcs(activeRoute, nodeMap, travelDate)}
                  >
                    <CalendarPlus size={14} /> Kalender (.ics)
                  </button>
                </div>
                <label
                  htmlFor="input-travel-date"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 6,
                    fontSize: '0.73rem',
                    color: 'var(--ink-muted)',
                  }}
                >
                  <span>Reisedatum für Kalender-Export:</span>
                  <input
                    id="input-travel-date"
                    type="date"
                    value={travelDate}
                    onChange={(e) => setTravelDate(e.target.value)}
                    style={{
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 6,
                      padding: '2px 6px',
                      background: 'var(--surface-elevated)',
                      fontSize: '0.73rem',
                    }}
                  />
                </label>
              </div>

              {/* Booking Deep-Links */}
              {bookingLinks.length > 0 && (
                <div>
                  <div className="field-label" style={{ marginBottom: 6 }}>
                    Direkt zu Fahrplan &amp; Ticket
                  </div>
                  <div className="deeplink-list">
                    {bookingLinks.map((link) => (
                      <a
                        key={link.label}
                        className="deeplink-item"
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <div>
                          <strong>{link.label}</strong>
                          <span className="deeplink-scope">{link.scope}</span>
                        </div>
                        <ExternalLink size={14} color="var(--rail-700)" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </aside>

      <MapView
        graph={graph}
        activeRoute={activeRoute}
        selectedNodeId={selectedNodeId}
        showKnowledgeOverlay={showKnowledgeOverlay}
        onToggleKnowledgeOverlay={() => setShowKnowledgeOverlay((v) => !v)}
        onSelectNode={(node) => setSelectedNodeId(node.id)}
      />

      {selectedNode && (
        <HubInspector
          node={selectedNode}
          onClose={() => setSelectedNodeId(null)}
          onSetStart={(id) => {
            setFromId(id);
            setSelectedNodeId(null);
            setMobileView('planner');
          }}
          onSetEnd={(id) => {
            setToId(id);
            setSelectedNodeId(null);
            setMobileView('planner');
          }}
        />
      )}

      {showJourneyMode && activeRoute && (
        <JourneyModeModal
          route={activeRoute}
          nodeMap={nodeMap}
          onClose={() => setShowJourneyMode(false)}
        />
      )}

      {showGraphDrawer && (
        <GraphDataDrawer graph={graph} onClose={() => setShowGraphDrawer(false)} />
      )}

      <button
        type="button"
        className="mobile-view-toggle"
        onClick={() => setMobileView((v) => (v === 'planner' ? 'map' : 'planner'))}
      >
        {mobileView === 'planner' ? (
          <>
            <MapIcon size={16} /> Karte anzeigen
          </>
        ) : (
          <>
            <Route size={16} /> Routenplaner
          </>
        )}
      </button>
    </div>
  );
}
