import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  Bike,
  Bookmark,
  Bus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Calendar,
  CalendarPlus,
  Clock,
  Cloud,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Footprints,
  Leaf,
  Link2,
  LocateFixed,
  Map as MapIcon,
  MoreHorizontal,
  MessageSquarePlus,
  Navigation,
  Plus,
  RefreshCw,
  Route,
  Search,
  Share2,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tent,
  ThumbsDown,
  ThumbsUp,
  TrainFront,
  Upload,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type {
  AssistLevel,
  BikeSurfaceProfile,
  ComputedRoute,
  KnowledgeGraph,
  KnowledgeNode,
  NodeComment,
  PersonalProfile,
  RouteEndpoint,
  RoutePreference,
  TourSequence,
  TravelProfile,
  ViaSegmentMode,
  ViaStop,
  WeekendTour,
} from './types/graph';
import {
  buildShareableTripUrl,
  decodeTripFromHash,
  downloadBikeOnlyGpx,
  downloadModumTripJson,
  downloadRouteGpx,
  downloadRouteIcs,
  downloadSequenceGpx,
  downloadSingleBikeLegGpx,
  downloadWeekendTourGpx,
  downloadWeekendTourIcs,
  downloadWeekendTourJson,
  exportBikeOnlyGpx,
  exportSingleBikeLegGpx,
  formatBookingCopyText,
  getBookingLinks,
  getOsmAndDirectUrl,
  getPerLegBookingHandoffs,
  parseGpxImport,
  parseIcsImport,
  parseModumTripJson,
  shareOrDownloadGpx,
  type ImportedGpxTrack,
} from './lib/exporters';
import {
  clearLastTourSnapshot,
  formatSnapshotTimestampDe,
  loadLastTourSnapshot,
  saveLastTourSnapshot,
  type LastTourSnapshot,
} from './lib/lastTourCache';
import {
  addComment,
  buildCustomDestinationNodes,
  deleteComment,
  loadComments,
  saveComments,
  type NewCommentInput,
} from './lib/commentStore';
import {
  deleteCustomWeekendTour,
  ensureTourSequences,
  loadMergedWeekendTours,
  resetCuratedWeekendTour,
  saveWeekendTour,
} from './lib/weekendTourStore';
import {
  buildDiscoverCatalog,
  createWeekendTourFromDiscoverItem,
  type DiscoverItem,
} from './lib/discoverSearch';
import {
  applyProfileToRoute,
  ASSIST_SPECS,
  BIKE_SHARE_SPECS,
  evaluateRouteForProfile,
  getDefaultPersonalProfile,
  getTotalSystemMassKg,
  getUsableBatteryWh,
  loadPersonalProfile,
  rankRoutesByBikeShare,
  savePersonalProfile,
  VEHICLE_SPECS,
} from './lib/personalProfile';
import {
  BIKE_ROUTING_PROFILES,
  fetchResilientOsmRoute,
  mapBikeProfileToBrouter,
} from './lib/osmBikeRouting';
import { fetchBikeInfraAlongRoute, type OsmBikeInfraPoint } from './lib/osmBikePlaces';
import {
  computeFreeIntermodalRoutes,
  getLastRoutingFailure,
  inferCountryFromCoords,
  isWithinPilotRegion,
  nodeToEndpoint,
  reverseGeocodeRegionalPoint,
  type RoutingFailureSignal,
} from './lib/freeRouting';
import MapView from './components/MapView';
import HubInspector from './components/HubInspector';
import JourneyModeModal from './components/JourneyModeModal';
import {
  getMobileSheetHandleLabel,
  resolveMobileSheetSnap,
  type MobileSheetSnap,
} from './lib/journeyMode';
import LiveTimetableCard from './components/LiveTimetableCard';
import PlaceSearchInput from './components/PlaceSearchInput';
import WeekendToursPanel from './components/WeekendToursPanel';
import type { SequenceMapPickField } from './components/SequenceDetailEditor';
import Events2027Panel from './components/Events2027Panel';
import AddEventModal from './components/AddEventModal';
import {
  addCustomEvents,
  deleteCustomEvent,
  eventInputToNode,
  loadCustomEvents,
  loadStaticExtraEvents,
  type EventInput,
} from './lib/customEventStore';
import { loadEventsStays2027 } from './lib/eventsStaysLoader';
import {
  USER_CATALOG_STORAGE_KEY,
  catalogEntryToNode,
  clearUserCatalogEntries,
  loadModumCatalog,
  loadUserCatalogEntries,
  mergeCatalogCategories,
  mergeCatalogWithUserEntries,
  parseImportedCatalogJson,
  saveUserCatalogEntries,
} from './lib/catalogStore';
import type { CatalogCategoryDef, CatalogEntry } from './types/catalog';
import { getBrowserLiveLocation, pickInspiringDestination } from './lib/liveLocation';
import { useVisualViewport } from './hooks/useVisualViewport';
import {
  resolveRouteBookingStations,
  type ResolvedRouteBookingStations,
} from './lib/stationIdLookup';
import DiscoverSearchPanel from './components/DiscoverSearchPanel';
import ModalPortal from './components/ModalPortal';
import PersonalProfileModal from './components/PersonalProfileModal';
import LegalModal, { type LegalTab } from './components/LegalModal';
import AccountModal from './components/AccountModal';
import AdminCatalogModal from './components/AdminCatalogModal';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { isFirebaseConfigured } from './config/firebaseConfig';
import {
  clearCloudConsent,
  getFirebaseServices,
  hasCloudConsent,
  isAdminUser,
} from './lib/firebase';
import {
  deleteAllUserCloudData,
  deleteCatalogCategory,
  deleteCatalogItem,
  deletePrivatePlace,
  deletePrivateRoute,
  loadCloudProfile,
  mergePublicCatalogWithLive,
  saveCloudProfile,
  savePrivatePlace,
  savePrivateRoute,
  seedCatalogFromStatic,
  subscribeCatalogCategories,
  subscribePrivatePlaces,
  subscribePrivateRoutes,
  subscribePublicCatalog,
  upsertCatalogCategory,
  upsertCatalogItem,
} from './lib/cloudSync';
import type { CloudPrivateRoute } from './types/cloud';
import IntermodalTimelineBar from './components/IntermodalTimelineBar';
import QuickTripsModal from './components/QuickTripsModal';
import ViaStopsModal from './components/ViaStopsModal';
import ContextFeedbackCard from './components/ContextFeedbackCard';
import {
  evaluateFeedbackContext,
  getTransferPrimaryStatus,
} from './lib/transferContext';
import {
  QUICK_TRIPS_STORAGE_KEY,
  loadQuickTrips,
  resetQuickTripsStorage,
  saveQuickTrips,
  type QuickTrip,
} from './lib/quickTripsStore';
import {
  getRouteRating,
  getRouteRatingScoreOffset,
  loadRouteRatings,
  saveRouteRatings,
  toggleRouteRating,
  type RouteRatingValue,
} from './lib/routeRatingsStore';
import {
  FAVORITE_PLACES_STORAGE_KEY,
  buildProfileBackup,
  favoritePlaceToNode,
  loadFavoritePlaces,
  saveFavoritePlaces,
  type FavoritePlace,
  type ModumProfileBundle,
} from './lib/profileBackupStore';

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

function formatLocalDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function todayIso(): string {
  return formatLocalDateIso(new Date());
}

function nowLocalHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function addMinutesFromNow(minutes: number): { dateIso: string; timeHHMM: string } {
  const target = new Date(Date.now() + minutes * 60_000);
  return {
    dateIso: formatLocalDateIso(target),
    timeHHMM: `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`,
  };
}

function tomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return formatLocalDateIso(d);
}

function clampFutureDateTime(dateIso: string, timeHHMM: string): { dateIso: string; timeHHMM: string } {
  const today = todayIso();
  const nowTime = nowLocalHHMM();
  const safeDate = !dateIso || dateIso < today ? today : dateIso;
  const safeTime = !timeHHMM
    ? nowTime
    : safeDate === today && timeHHMM < nowTime
      ? nowTime
      : timeHHMM;
  return { dateIso: safeDate, timeHHMM: safeTime };
}

function formatShortDate(dateIso: string): string {
  const parts = dateIso.split('-');
  if (parts.length !== 3) return dateIso;
  return `${parts[2]}.${parts[1]}.`;
}

function endpointToInspectableNode(ep: RouteEndpoint): KnowledgeNode {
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
    elevator_notes: 'Füge hier eigene Tipps zu Radwegen, Einkehr oder ÖPNV-Anbindung hinzu.',
    bike_transfer_rating: 4.5,
    recommended_transfer_min: { walk: 3, bike: 5, accessible: 5 },
    bike_infrastructure: ['Freie intermodale Anreise über nahegelegene Hubs'],
    community_notes: [],
    last_verified_at: todayIso(),
    placeholders: {
      community_feedback_count: 0,
      linked_accommodations: [],
      linked_events: [],
    },
  };
}

export default function App() {
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [fromEndpoint, setFromEndpoint] = useState<RouteEndpoint | null>(null);
  const [toEndpoint, setToEndpoint] = useState<RouteEndpoint | null>(null);
  const [profile, setProfile] = useState<TravelProfile>('bike');
  const [preference, setPreference] = useState<RoutePreference>('balanced');
  const [bikeRoutingProfile, setBikeRoutingProfile] = useState<BikeSurfaceProfile>('trekking');
  const [isNowMode, setIsNowMode] = useState(true);
  const [departureTime, setDepartureTime] = useState(nowLocalHHMM);
  const [travelDate, setTravelDate] = useState(todayIso);

  // Keep live departure time aligned with current clock when in "Jetzt" mode (battery-friendly: no background polling when hidden)
  useEffect(() => {
    if (!isNowMode) return;
    let timerId: number | null = null;
    const syncNow = () => {
      if (document.hidden) return;
      const nextDate = todayIso();
      const nextTime = nowLocalHHMM();
      setTravelDate((prev) => (prev === nextDate ? prev : nextDate));
      setDepartureTime((prev) => (prev === nextTime ? prev : nextTime));
    };
    const startTimer = () => {
      if (timerId !== null) window.clearInterval(timerId);
      if (!document.hidden) {
        timerId = window.setInterval(syncNow, 60_000);
      }
    };
    const onVisibilityOrFocus = () => {
      if (document.hidden) {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      } else {
        syncNow();
        startTimer();
      }
    };
    syncNow();
    startTimer();
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    return () => {
      if (timerId !== null) window.clearInterval(timerId);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [isNowMode]);

  const handleSelectNow = useCallback(() => {
    setIsNowMode(true);
    setTravelDate(todayIso());
    setDepartureTime(nowLocalHHMM());
  }, []);

  const handleChangeTravelDate = useCallback(
    (nextDate: string) => {
      const clamped = clampFutureDateTime(nextDate, departureTime);
      setIsNowMode(false);
      setTravelDate(clamped.dateIso);
      setDepartureTime(clamped.timeHHMM);
    },
    [departureTime]
  );

  const handleChangeDepartureTime = useCallback(
    (nextTime: string) => {
      const clamped = clampFutureDateTime(travelDate, nextTime);
      setIsNowMode(false);
      setTravelDate(clamped.dateIso);
      setDepartureTime(clamped.timeHHMM);
    },
    [travelDate]
  );

  const [baseRoutes, setBaseRoutes] = useState<ComputedRoute[]>([]);
  const [customEvents, setCustomEvents] = useState<EventInput[]>(() => loadCustomEvents());
  const [staticExtraEvents, setStaticExtraEvents] = useState<EventInput[]>([]);
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [resolvedBooking, setResolvedBooking] = useState<{
    key: string;
    stations: ResolvedRouteBookingStations | null;
  } | null>(null);
  const [bookingCopied, setBookingCopied] = useState(false);

  const [eventsStaysNodes, setEventsStaysNodes] = useState<KnowledgeNode[]>([]);
  const [curatedCatalogEntries, setCuratedCatalogEntries] = useState<CatalogEntry[]>([]);
  const [userCatalogEntries, setUserCatalogEntries] = useState<CatalogEntry[]>(() =>
    loadUserCatalogEntries()
  );
  const userOverrodeStartRef = useRef(false);
  const userOverrodeEndRef = useRef(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [inspireCycle, setInspireCycle] = useState(0);
  const [showBikeInfra, setShowBikeInfra] = useState(false);
  const [bikeInfraState, setBikeInfraState] = useState<{
    key: string;
    points: OsmBikeInfraPoint[];
    loading: boolean;
    error: string | null;
  }>({ key: '', points: [], loading: false, error: null });

  useEffect(() => {
    let cancelled = false;
    loadStaticExtraEvents().then((events) => {
      if (!cancelled) setStaticExtraEvents(events);
    });
    loadEventsStays2027().then((nodes) => {
      if (!cancelled) setEventsStaysNodes(nodes);
    });
    loadModumCatalog().then((entries) => {
      if (!cancelled) setCuratedCatalogEntries(entries);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const [cloudConsent, setCloudConsentState] = useState<boolean>(() => hasCloudConsent());
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profileSyncState, setProfileSyncState] = useState<'local' | 'saving' | 'saved' | 'error'>('local');
  const profileSyncTimerRef = useRef<number | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showAdminCatalogModal, setShowAdminCatalogModal] = useState(false);
  const [liveCatalogEntries, setLiveCatalogEntries] = useState<CatalogEntry[]>([]);
  const [liveCustomCategories, setLiveCustomCategories] = useState<CatalogCategoryDef[]>([]);
  const [privateRoutes, setPrivateRoutes] = useState<CloudPrivateRoute[]>([]);
  const [privatePlaces, setPrivatePlaces] = useState<CatalogEntry[]>([]);
  const [coordPickTarget, setCoordPickTarget] = useState<'admin-catalog' | 'private-place' | null>(null);
  const [pickedAdminCoords, setPickedAdminCoords] = useState<[number, number] | null>(null);
  const [pickedPrivateCoords, setPickedPrivateCoords] = useState<[number, number] | null>(null);

  useEffect(() => {
    return () => {
      if (profileSyncTimerRef.current !== null) {
        window.clearTimeout(profileSyncTimerRef.current);
      }
    };
  }, []);

  // Strict opt-in: Firebase SDK is ONLY initialized when configured AND user explicitly consented
  useEffect(() => {
    if (!isFirebaseConfigured() || !cloudConsent) {
      setAuthUser(null);
      setProfileSyncState('local');
      setLiveCatalogEntries([]);
      setLiveCustomCategories([]);
      setPrivateRoutes([]);
      setPrivatePlaces([]);
      return;
    }
    const services = getFirebaseServices(false);
    if (!services) return;

    let unsubCatalog: (() => void) | null = null;
    let unsubCategories: (() => void) | null = null;
    let unsubRoutes: (() => void) | null = null;
    let unsubPlaces: (() => void) | null = null;

    unsubCatalog = subscribePublicCatalog(
      (items) => setLiveCatalogEntries(items),
      () => {
        // Offline or unconfigured Firestore: fall back silently to static modum-catalog-2027.json
      }
    );
    unsubCategories = subscribeCatalogCategories(
      (cats) => setLiveCustomCategories(cats),
      () => {
        // Offline or unconfigured Firestore: fall back silently to the 6 built-in categories
      }
    );

    const unsubAuth = onAuthStateChanged(services.auth, (nextUser) => {
      setAuthUser(nextUser);
      unsubRoutes?.();
      unsubPlaces?.();
      unsubRoutes = null;
      unsubPlaces = null;

      if (!nextUser) {
        setProfileSyncState('local');
        setPrivateRoutes([]);
        setPrivatePlaces([]);
        return;
      }

      unsubRoutes = subscribePrivateRoutes(
        nextUser.uid,
        (routes) => setPrivateRoutes(routes),
        () => {}
      );
      unsubPlaces = subscribePrivatePlaces(
        nextUser.uid,
        (places) => setPrivatePlaces(places),
        () => {}
      );
      loadCloudProfile(nextUser.uid)
        .then((remoteProfile) => {
          if (remoteProfile) {
            setPersonalProfile((prev) => {
              const merged = { ...prev, ...remoteProfile };
              savePersonalProfile(merged);
              return merged;
            });
          }
          setProfileSyncState('saved');
        })
        .catch(() => {
          setProfileSyncState('error');
        });
    });

    return () => {
      unsubAuth();
      unsubCatalog?.();
      unsubCategories?.();
      unsubRoutes?.();
      unsubPlaces?.();
    };
  }, [cloudConsent]);
  const [routingLoading, setRoutingLoading] = useState(false);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [routingRetryTick, setRoutingRetryTick] = useState(0);
  const [routingFailure, setRoutingFailure] = useState<RoutingFailureSignal | null>(null);
  const [lastSnapshot, setLastSnapshot] = useState<LastTourSnapshot | null>(() =>
    loadLastTourSnapshot()
  );
  const [importedRouteOverride, setImportedRouteOverride] = useState<{
    route: ComputedRoute;
    sourceLabel: string;
    gpxTrack?: ImportedGpxTrack;
  } | null>(null);
  const [importNotice, setImportNotice] = useState<{ kind: 'info' | 'warning'; text: string } | null>(null);
  const [shareLinkCopied, setShareLinkCopied] = useState(false);
  const [copiedLegKey, setCopiedLegKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [comments, setComments] = useState<NodeComment[]>(() => loadComments());
  const [inspectedNode, setInspectedNode] = useState<KnowledgeNode | null>(null);
  const [mapPickMode, setMapPickMode] = useState<'start' | 'end' | 'via' | null>(null);
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [viaStops, setViaStops] = useState<ViaStop[]>([]);
  const [viaFinalMode, setViaFinalMode] = useState<ViaSegmentMode>('auto');
  const [showViaModal, setShowViaModal] = useState(false);

  const [sidebarTab, setSidebarTab] = useState<'discover' | 'planner' | 'weekends' | 'events'>('planner');
  const [weekendStoreVersion, setWeekendStoreVersion] = useState(0);
  const [activeWeekendTourId, setActiveWeekendTourId] = useState<string | null>(null);
  const [selectedSequenceId, setSelectedSequenceId] = useState<string | null>(null);
  const [sequencePickTarget, setSequencePickTarget] = useState<{
    sequenceId: string;
    field: SequenceMapPickField;
  } | null>(null);
  const [showKnowledgeOverlay, setShowKnowledgeOverlay] = useState(false);
  const [showJourneyMode, setShowJourneyMode] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showMoreRouteOptions, setShowMoreRouteOptions] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showQuickTripsModal, setShowQuickTripsModal] = useState(false);
  const [showPlannerOptions, setShowPlannerOptions] = useState(false);
  const [expandedTransfers, setExpandedTransfers] = useState<Record<string, boolean>>({});
  const [quickTripsVersion, setQuickTripsVersion] = useState(0);
  const [routeRatings, setRouteRatings] = useState<Record<string, RouteRatingValue>>(() =>
    loadRouteRatings()
  );
  const [regionalOnly, setRegionalOnly] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('spurwechsel_regional_only_v1') === '1';
    } catch {
      return false;
    }
  });
  const [legalModalTab, setLegalModalTab] = useState<LegalTab | null>(null);
  const [legalAck, setLegalAck] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('spurwechsel_legal_ack_v1') === '1';
    } catch {
      return false;
    }
  });
  const [personalProfile, setPersonalProfile] = useState<PersonalProfile>(() =>
    loadPersonalProfile()
  );
  const [favoritePlaces, setFavoritePlaces] = useState<FavoritePlace[]>(() =>
    loadFavoritePlaces()
  );
  // Mobile-First Map-First Bottom-Sheet: default 'peek' keeps >= 70% of mobile viewport on the map
  const [mobileSheetSnap, setMobileSheetSnap] = useState<MobileSheetSnap>('peek');
  const [mapFocusRequest, setMapFocusRequest] = useState<{
    nonce: number;
    coordinates?: [number, number];
    bounds?: [number, number][];
  } | null>(null);
  const activeRouteRef = useRef<ComputedRoute | null>(null);
  const { isKeyboardOpen } = useVisualViewport();
  const sidebarRef = useRef<HTMLElement | null>(null);
  const sheetTouchStartYRef = useRef<number | null>(null);
  const [sheetDragging, setSheetDragging] = useState(false);
  const setMobileView = useCallback((mode: 'planner' | 'map') => {
    setMobileSheetSnap(mode === 'map' ? 'peek' : 'half');
  }, []);
  const handleMinimizeSheetToMap = useCallback(
    (target?: { coordinates?: [number, number]; bounds?: [number, number][] }) => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      sheetTouchStartYRef.current = null;
      setSheetDragging(false);
      sidebarRef.current?.style.setProperty('--sheet-drag-y', '0px');
      setShowMoreMenu(false);
      setMobileSheetSnap('peek');

      if (target && (target.coordinates || (target.bounds && target.bounds.length >= 2))) {
        setMapFocusRequest({ nonce: Date.now(), ...target });
        return;
      }

      const route = activeRouteRef.current;
      if (route && route.legs.length > 0) {
        const allPts: [number, number][] = [];
        for (const leg of route.legs) {
          for (const pt of leg.geometry) {
            allPts.push([pt[0], pt[1]]);
          }
        }
        if (allPts.length >= 2) {
          setMapFocusRequest({ nonce: Date.now(), bounds: allPts });
        }
      }
    },
    []
  );
  const handleSheetTouchStart = useCallback((evt: React.TouchEvent) => {
    const startY = evt.touches[0]?.clientY ?? null;
    sheetTouchStartYRef.current = startY;
    if (startY !== null) {
      setSheetDragging(true);
      sidebarRef.current?.style.setProperty('--sheet-drag-y', '0px');
    }
  }, []);
  const handleSheetTouchMove = useCallback((evt: React.TouchEvent) => {
    const startY = sheetTouchStartYRef.current;
    if (startY === null) return;
    const currentY = evt.touches[0]?.clientY ?? startY;
    const deltaY = Math.max(-280, Math.min(360, currentY - startY));
    sidebarRef.current?.style.setProperty('--sheet-drag-y', `${Math.round(deltaY)}px`);
  }, []);
  const handleSheetTouchEnd = useCallback((evt: React.TouchEvent) => {
    const startY = sheetTouchStartYRef.current;
    sheetTouchStartYRef.current = null;
    setSheetDragging(false);
    sidebarRef.current?.style.setProperty('--sheet-drag-y', '0px');
    if (startY === null) return;
    const endY = evt.changedTouches[0]?.clientY ?? startY;
    const deltaY = endY - startY;
    if (deltaY < -36) {
      setMobileSheetSnap((prev) => resolveMobileSheetSnap(prev, 'drag_up'));
    } else if (deltaY > 36) {
      setMobileSheetSnap((prev) => resolveMobileSheetSnap(prev, 'drag_down'));
    }
  }, []);

  // Optional live BRouter OSM bike-geometry enrichment for curated routes
  const [osmOverrides, setOsmOverrides] = useState<
    Record<
      string,
      { coordinates: [number, number][]; distance_km: number; elevation_gain_m: number; duration_min: number }
    >
  >({});
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmMessage, setOsmMessage] = useState<{ kind: 'info' | 'warning'; text: string } | null>(null);

  // Load Knowledge Graph (dual-compatible: GitHub Pages static + Cloud Run /api/graph)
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
          if (!cancelled) {
            setGraph(data);
            const fr = data.nodes.find((n) => n.id === 'freiburg-hbf');
            const fallbackOrigin = fr ? nodeToEndpoint(fr) : null;
            if (fallbackOrigin && !userOverrodeStartRef.current) {
              setFromEndpoint(fallbackOrigin);
              if (!userOverrodeEndRef.current) {
                const pick = pickInspiringDestination(fallbackOrigin, data.nodes, 0);
                if (pick) setToEndpoint(pick);
              }
            }
            // Attempt automatic live GPS start (unless user picks an alternative start manually)
            setGpsLoading(true);
            getBrowserLiveLocation().then((liveEp) => {
              if (cancelled) return;
              setGpsLoading(false);
              if (liveEp && !userOverrodeStartRef.current) {
                setFromEndpoint(liveEp);
                if (!userOverrodeEndRef.current) {
                  const pick = pickInspiringDestination(liveEp, data.nodes, 0);
                  if (pick) setToEndpoint(pick);
                }
              }
            });
          }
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

  const existingNodeIds = useMemo(
    () => new Set(graph ? graph.nodes.map((n) => n.id) : []),
    [graph]
  );

  const commentDestinationNodes = useMemo(
    () => buildCustomDestinationNodes(comments, existingNodeIds),
    [comments, existingNodeIds]
  );

  // Events added by admins (public/data/events-extra.json) or by the user on this device
  const customEventNodes = useMemo(() => {
    const seen = new Set(existingNodeIds);
    const nodes: KnowledgeNode[] = [];
    for (const input of [...staticExtraEvents, ...customEvents]) {
      const node = eventInputToNode(input);
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      nodes.push(node);
    }
    return nodes;
  }, [staticExtraEvents, customEvents, existingNodeIds]);

  const favoritePlaceNodes = useMemo(
    () => favoritePlaces.map(favoritePlaceToNode),
    [favoritePlaces]
  );

  const catalogCategories = useMemo(
    () => mergeCatalogCategories(liveCustomCategories),
    [liveCustomCategories]
  );

  const categoryLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of catalogCategories) map.set(c.id, c.label);
    return map;
  }, [catalogCategories]);

  const mergedCatalogNodes = useMemo(() => {
    const publicMerged = mergePublicCatalogWithLive(curatedCatalogEntries, liveCatalogEntries);
    const merged = mergeCatalogWithUserEntries(publicMerged, [
      ...userCatalogEntries,
      ...privatePlaces,
    ]);
    return merged.entries.map((entry) => catalogEntryToNode(entry, categoryLabelMap));
  }, [
    curatedCatalogEntries,
    liveCatalogEntries,
    userCatalogEntries,
    privatePlaces,
    categoryLabelMap,
  ]);

  const customDestinationNodes = useMemo(() => {
    const seen = new Set(existingNodeIds);
    const seenNames = new Set(
      graph ? graph.nodes.map((n) => n.name.trim().toLowerCase()) : []
    );
    const merged: KnowledgeNode[] = [];
    for (const n of [
      ...favoritePlaceNodes,
      ...commentDestinationNodes,
      ...customEventNodes,
      ...eventsStaysNodes,
      ...mergedCatalogNodes,
    ]) {
      const normName = n.name.trim().toLowerCase();
      if (seen.has(n.id) || (normName && seenNames.has(normName))) continue;
      seen.add(n.id);
      if (normName) seenNames.add(normName);
      merged.push(n);
    }
    return merged;
  }, [
    favoritePlaceNodes,
    commentDestinationNodes,
    customEventNodes,
    eventsStaysNodes,
    mergedCatalogNodes,
    existingNodeIds,
    graph,
  ]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, KnowledgeNode>();
    if (graph) {
      for (const n of graph.nodes) map.set(n.id, n);
    }
    for (const c of customDestinationNodes) map.set(c.id, c);
    return map;
  }, [graph, customDestinationNodes]);

  // Index events & bike-friendly stays by nearest_hub_id (plus existing placeholders.linked_*)
  const linkedByHub = useMemo(() => {
    const map = new Map<string, { events: KnowledgeNode[]; accommodations: KnowledgeNode[] }>();
    const ensure = (hubId: string) => {
      let bucket = map.get(hubId);
      if (!bucket) {
        bucket = { events: [], accommodations: [] };
        map.set(hubId, bucket);
      }
      return bucket;
    };
    const pushUnique = (list: KnowledgeNode[], item: KnowledgeNode) => {
      if (!list.some((x) => x.id === item.id)) list.push(item);
    };

    for (const node of nodeMap.values()) {
      if (node.nearest_hub_id) {
        const bucket = ensure(node.nearest_hub_id);
        if (node.type === 'event') pushUnique(bucket.events, node);
        else if (node.type === 'accommodation') pushUnique(bucket.accommodations, node);
      }
      if (node.placeholders?.linked_events?.length) {
        const bucket = ensure(node.id);
        for (const eid of node.placeholders.linked_events) {
          const target = nodeMap.get(eid);
          if (target) pushUnique(bucket.events, target);
        }
      }
      if (node.placeholders?.linked_accommodations?.length) {
        const bucket = ensure(node.id);
        for (const aid of node.placeholders.linked_accommodations) {
          const target = nodeMap.get(aid);
          if (target) pushUnique(bucket.accommodations, target);
        }
      }
    }

    for (const bucket of map.values()) {
      bucket.events.sort((a, b) => (a.event_date || '').localeCompare(b.event_date || ''));
    }
    return map;
  }, [nodeMap]);

  const commentCountsByTarget = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of comments) {
      counts[c.targetId] = (counts[c.targetId] || 0) + 1;
    }
    return counts;
  }, [comments]);

  const quickTrips: QuickTrip[] = useMemo(() => {
    if (!graph) return [];
    return loadQuickTrips(graph);
  }, [graph, quickTripsVersion]);

  const handleSaveQuickTrips = useCallback((next: QuickTrip[]) => {
    saveQuickTrips(next);
    setQuickTripsVersion((v) => v + 1);
  }, []);

  const handleResetQuickTrips = useCallback(() => {
    resetQuickTripsStorage();
    setQuickTripsVersion((v) => v + 1);
  }, []);

  // Track browser online/offline state for clean snapshot failover
  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Load shareable group trip from URL fragment (#modum-trip=v1....)
  useEffect(() => {
    const applyHashTrip = () => {
      const decoded = decodeTripFromHash(window.location.hash);
      if (!decoded) return;
      if (!decoded.ok) {
        setImportNotice({ kind: 'warning', text: decoded.error });
        return;
      }
      const { trip, route, travelDate: hashDate } = decoded;
      const firstLeg = route.legs[0];
      const lastLeg = route.legs[route.legs.length - 1];
      const startCoord = firstLeg?.geometry[0] || [7.8414, 47.9977];
      const endCoord = lastLeg?.geometry[lastLeg.geometry.length - 1] || [7.5895, 47.5474];
      userOverrodeStartRef.current = true;
      userOverrodeEndRef.current = true;
      setFromEndpoint({
        kind: 'custom',
        id: firstLeg.fromNodeId,
        name: firstLeg.fromLabelOverride || firstLeg.fromNodeId,
        shortName: (firstLeg.fromLabelOverride || firstLeg.fromNodeId).split(',')[0],
        subtitle: 'Aus geteiltem Link',
        country: route.countries[0] || 'DE',
        coordinates: startCoord,
      });
      setToEndpoint({
        kind: 'custom',
        id: lastLeg.toNodeId,
        name: lastLeg.toLabelOverride || lastLeg.toNodeId,
        shortName: (lastLeg.toLabelOverride || lastLeg.toNodeId).split(',')[0],
        subtitle: 'Aus geteiltem Link',
        country: route.countries[route.countries.length - 1] || 'DE',
        coordinates: endCoord,
      });
      setIsNowMode(false);
      setTravelDate(hashDate);
      setDepartureTime(trip.departTime);
      setImportedRouteOverride({ route, sourceLabel: 'Gruppen-Link (#Hash)' });
      setImportNotice({
        kind: 'info',
        text: `Geteilte Tour „${trip.label}“ geladen (Puffer ${trip.bufferMin} Min.).`,
      });
      setSidebarTab('planner');
    };
    applyHashTrip();
    window.addEventListener('hashchange', applyHashTrip);
    return () => window.removeEventListener('hashchange', applyHashTrip);
  }, []);

  // Compute routes (curated graph, free endpoints, and optional via-stops!)
  useEffect(() => {
    if (!graph || !fromEndpoint || !toEndpoint) return;
    if (fromEndpoint.id === toEndpoint.id) {
      setBaseRoutes([]);
      setRoutingFailure(null);
      return;
    }

    let cancelled = false;
    const isFree =
      fromEndpoint.kind === 'custom' || toEndpoint.kind === 'custom' || viaStops.length > 0;
    if (isFree) setRoutingLoading(true);

    computeFreeIntermodalRoutes(
      graph,
      fromEndpoint,
      toEndpoint,
      departureTime,
      travelDate,
      profile,
      preference,
      bikeRoutingProfile,
      viaStops,
      viaFinalMode,
      regionalOnly
    )
      .then((computed) => {
        if (!cancelled) {
          setBaseRoutes(computed);
          setSelectedRouteIndex(0);
          setRoutingLoading(false);
          setOsmMessage(null);
          setRoutingFailure(getLastRoutingFailure());
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBaseRoutes([]);
          setRoutingLoading(false);
          setRoutingFailure(
            getLastRoutingFailure() || {
              kind: isOffline ? 'offline' : 'network_error',
              message: isOffline
                ? 'Keine Internetverbindung (Offline-Modus).'
                : 'Routing aktuell nicht erreichbar.',
              atMs: Date.now(),
            }
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    graph,
    fromEndpoint,
    toEndpoint,
    departureTime,
    travelDate,
    profile,
    preference,
    bikeRoutingProfile,
    viaStops,
    viaFinalMode,
    regionalOnly,
    routingRetryTick,
    isOffline,
  ]);

  // Apply optional manual OSM refinements, personal profile speeds/buffers, AND bike-share ranking
  const routes: ComputedRoute[] = useMemo(() => {
    const adjusted = baseRoutes.map((route) => {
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
          durationMin: override.duration_min,
          osmEnriched: true,
        };
      });

      const enrichedRoute = !updated
        ? route
        : {
            ...route,
            legs: nextLegs,
            totalDistanceKm: Number(
              nextLegs.reduce((sum, l) => sum + l.distanceKm, 0).toFixed(1)
            ),
            bikeDistanceKm: Number(
              nextLegs
                .filter((l) => l.mode === 'bike')
                .reduce((sum, l) => sum + l.distanceKm, 0)
                .toFixed(1)
            ),
            totalElevationGainM: nextLegs.reduce((sum, l) => sum + l.elevationGainM, 0),
          };

      return applyProfileToRoute(enrichedRoute, personalProfile);
    });

    const effectiveBikePref =
      preference === 'scenic_bike'
        ? 'high'
        : preference === 'fastest'
          ? 'last_mile'
          : personalProfile.bikeSharePreference || 'balanced';

    const isHandLuggageFolding = VEHICLE_SPECS[personalProfile.vehicleType].handLuggageFree;
    const filteredForVehicle =
      profile === 'bike' && !isHandLuggageFolding
        ? (() => {
            const noBus = adjusted.filter(
              (r) => !r.legs.some((l) => l.mode === 'bus' && !l.bikeCarriage?.allowed)
            );
            return noBus.length > 0 ? noBus : adjusted;
          })()
        : adjusted;

    return rankRoutesByBikeShare(
      filteredForVehicle,
      effectiveBikePref,
      (r) => getRouteRatingScoreOffset(routeRatings, r)
    );
  }, [baseRoutes, osmOverrides, personalProfile, preference, routeRatings]);

  const liveActiveRoute = routes[selectedRouteIndex] || routes[0] || null;
  const usingSnapshotFallback = Boolean(
    !importedRouteOverride &&
      !routingLoading &&
      !liveActiveRoute &&
      lastSnapshot &&
      (isOffline || routingFailure !== null)
  );
  const snapshotFallback = usingSnapshotFallback ? lastSnapshot : null;
  const activeRoute =
    importedRouteOverride?.route || liveActiveRoute || snapshotFallback?.route || null;
  activeRouteRef.current = activeRoute;

  // Persist last successful route as offline failover snapshot (never overwritten by failed requests)
  useEffect(() => {
    if (!liveActiveRoute || !fromEndpoint || !toEndpoint || liveActiveRoute.legs.length === 0) {
      return;
    }
    const saved = saveLastTourSnapshot({
      route: liveActiveRoute,
      nodeMap,
      from: fromEndpoint,
      to: toEndpoint,
      travelDate,
      departureTime,
    });
    if (saved.ok) {
      setLastSnapshot(loadLastTourSnapshot());
    }
  }, [liveActiveRoute, nodeMap, fromEndpoint, toEndpoint, travelDate, departureTime]);

  const activeBikeLegs = useMemo(
    () => (activeRoute ? activeRoute.legs.filter((l) => l.mode === 'bike' && l.geometry.length >= 2) : []),
    [activeRoute]
  );
  const bikeInfraKey =
    activeRoute && activeBikeLegs.length > 0
      ? `${activeRoute.id}|${activeBikeLegs.map((l) => `${l.distanceKm}:${l.geometry.length}`).join(',')}`
      : '';

  useEffect(() => {
    if (!showBikeInfra || !bikeInfraKey || activeBikeLegs.length === 0) return;
    let cancelled = false;
    setBikeInfraState((prev) =>
      prev.key === bikeInfraKey && prev.points.length > 0
        ? prev
        : { key: bikeInfraKey, points: [], loading: true, error: null }
    );
    fetchBikeInfraAlongRoute(activeBikeLegs, 650)
      .then((points) => {
        if (!cancelled) {
          setBikeInfraState({ key: bikeInfraKey, points, loading: false, error: null });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBikeInfraState({
            key: bikeInfraKey,
            points: [],
            loading: false,
            error: 'OpenStreetMap Overpass ist aktuell nicht erreichbar.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showBikeInfra, bikeInfraKey, activeBikeLegs]);

  const activeBikeInfraPoints =
    showBikeInfra && bikeInfraState.key === bikeInfraKey ? bikeInfraState.points : [];

  // Resolve official DB / SBB station IDs (static European index + live fallback) for prefilled booking links
  const bookingRouteKey = activeRoute
    ? `${activeRoute.id}|${activeRoute.legs.map((l) => `${l.fromNodeId}>${l.toNodeId}`).join(',')}`
    : '';

  useEffect(() => {
    if (!activeRoute) return;
    let cancelled = false;
    resolveRouteBookingStations(activeRoute, nodeMap)
      .then((stations) => {
        if (!cancelled) setResolvedBooking({ key: bookingRouteKey, stations });
      })
      .catch(() => {
        if (!cancelled) setResolvedBooking({ key: bookingRouteKey, stations: null });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingRouteKey, nodeMap]);

  const resolvedStations =
    resolvedBooking && resolvedBooking.key === bookingRouteKey ? resolvedBooking.stations : null;

  const bookingLinks = useMemo(
    () =>
      activeRoute
        ? getBookingLinks(
            activeRoute,
            nodeMap,
            travelDate,
            departureTime,
            profile === 'bike',
            resolvedStations
          )
        : [],
    [activeRoute, nodeMap, travelDate, departureTime, profile, resolvedStations]
  );

  const handleCopyBookingText = useCallback(async () => {
    if (!activeRoute) return;
    const text = formatBookingCopyText(
      activeRoute,
      nodeMap,
      travelDate,
      departureTime,
      profile === 'bike',
      resolvedStations
    );
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        // ignore
      }
      ta.remove();
    }
    setBookingCopied(true);
    window.setTimeout(() => setBookingCopied(false), 2000);
  }, [activeRoute, nodeMap, travelDate, departureTime, profile, resolvedStations]);

  const perLegHandoffs = useMemo(
    () =>
      activeRoute
        ? getPerLegBookingHandoffs(
            activeRoute,
            nodeMap,
            travelDate,
            profile === 'bike',
            resolvedStations
          )
        : [],
    [activeRoute, nodeMap, travelDate, profile, resolvedStations]
  );

  const perLegHandoffByIdx = useMemo(() => {
    const map = new Map<number, (typeof perLegHandoffs)[number]>();
    for (const h of perLegHandoffs) map.set(h.legIndex, h);
    return map;
  }, [perLegHandoffs]);

  const writeClipboardWithFallback = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        // ignore
      }
      ta.remove();
    }
  }, []);

  const handleCopyLegText = useCallback(
    async (legKey: string, text: string) => {
      await writeClipboardWithFallback(text);
      setCopiedLegKey(legKey);
      window.setTimeout(() => {
        setCopiedLegKey((curr) => (curr === legKey ? null : curr));
      }, 2000);
    },
    [writeClipboardWithFallback]
  );

  const handleCopyShareLink = useCallback(async () => {
    if (!activeRoute) return;
    const url = buildShareableTripUrl(activeRoute, nodeMap, travelDate, personalProfile);
    await writeClipboardWithFallback(url);
    setShareLinkCopied(true);
    setImportNotice({
      kind: 'info',
      text: 'Gruppen-Link (#Hash) kopiert – ohne Server direkt teilbar.',
    });
    window.setTimeout(() => setShareLinkCopied(false), 2200);
  }, [activeRoute, nodeMap, travelDate, personalProfile, writeClipboardWithFallback]);

  const handleShareSnapshotGpx = useCallback(async (snap: LastTourSnapshot) => {
    await shareOrDownloadGpx(
      `modum-snapshot-${snap.travelDate}.gpx`,
      snap.gpxXml,
      snap.route.label,
      'share'
    );
  }, []);

  const handleImportTripFile = useCallback(
    async (evt: React.ChangeEvent<HTMLInputElement>) => {
      const file = evt.target.files?.[0];
      evt.target.value = '';
      if (!file) return;

      const text = await file.text();
      const lowerName = file.name.toLowerCase();
      const allNodes = Array.from(nodeMap.values());

      if (lowerName.endsWith('.gpx') || /<gpx[\s>]/i.test(text)) {
        const res = parseGpxImport(text, allNodes);
        if (!res.ok) {
          setImportNotice({ kind: 'warning', text: res.error });
          return;
        }
        const { track } = res;
        const startCoord = track.coordinates[0];
        const endCoord = track.coordinates[track.coordinates.length - 1];
        userOverrodeStartRef.current = true;
        userOverrodeEndRef.current = true;
        setFromEndpoint({
          kind: 'custom',
          id: `gpx-start:${startCoord[0].toFixed(4)},${startCoord[1].toFixed(4)}`,
          name: `Start: ${track.name}`,
          shortName: track.name.slice(0, 22),
          subtitle: 'Aus GPX-Import',
          country: inferCountryFromCoords(startCoord[0], startCoord[1]),
          coordinates: startCoord,
        });
        setToEndpoint({
          kind: 'custom',
          id: `gpx-end:${endCoord[0].toFixed(4)},${endCoord[1].toFixed(4)}`,
          name: `Ziel: ${track.name}`,
          shortName: `Ziel ${track.name.slice(0, 16)}`,
          subtitle: 'Aus GPX-Import',
          country: inferCountryFromCoords(endCoord[0], endCoord[1]),
          coordinates: endCoord,
        });
        setViaStops([]);
        setViaFinalMode('auto');
        setImportedRouteOverride({
          route: track.route,
          sourceLabel: `GPX-Datei (${file.name})`,
          gpxTrack: track,
        });
        setImportNotice({
          kind: 'info',
          text: `GPX „${track.name}“ geladen (${track.distanceKm} km, +${track.elevationGainM} hm). Unten kannst du Start/Ziel mit Bahn-Hubs verknüpfen.`,
        });
        setSidebarTab('planner');
        return;
      }

      if (lowerName.endsWith('.ics') || /BEGIN:VCALENDAR/i.test(text)) {
        const res = parseIcsImport(text, allNodes);
        if (!res.ok) {
          setImportNotice({ kind: 'warning', text: res.error });
          return;
        }
        const { primaryEvent, matchedFrom, matchedTo } = res;
        const clamped = clampFutureDateTime(primaryEvent.dateIso, primaryEvent.departTime);
        setIsNowMode(false);
        setTravelDate(clamped.dateIso);
        setDepartureTime(clamped.timeHHMM);
        if (matchedFrom) {
          userOverrodeStartRef.current = true;
          setFromEndpoint(nodeToEndpoint(matchedFrom));
        }
        if (matchedTo) {
          userOverrodeEndRef.current = true;
          setToEndpoint(nodeToEndpoint(matchedTo));
        }
        setImportedRouteOverride(null);
        setImportNotice({
          kind: 'info',
          text: `Kalendertermin „${primaryEvent.summary}“ übernommen (${primaryEvent.dateIso}, ${primaryEvent.departTime} Uhr).`,
        });
        setSidebarTab('planner');
        return;
      }

      const catalogImport = parseImportedCatalogJson(text, file.name);
      if (catalogImport.isCatalog) {
        if (!catalogImport.ok) {
          setImportNotice({ kind: 'warning', text: catalogImport.error });
          return;
        }
        const merged = mergeCatalogWithUserEntries(userCatalogEntries, catalogImport.entries);
        // Keep all surviving entries marked as source: 'user'
        const nextUserEntries = merged.entries.map((entry) => ({
          ...entry,
          source: 'user' as const,
        }));
        saveUserCatalogEntries(nextUserEntries);
        setUserCatalogEntries(nextUserEntries);
        const errorSample = catalogImport.errors.slice(0, 2).join(' | ');
        const droppedNote =
          catalogImport.dropped > 0
            ? ` (${catalogImport.dropped} fehlerhafte verworfen${errorSample ? `: ${errorSample}` : ''})`
            : '';
        setImportNotice({
          kind: catalogImport.dropped > 0 ? 'warning' : 'info',
          text: `Katalog importiert: ${catalogImport.entries.length} gültige Einträge übernommen${droppedNote}.`,
        });
        if (catalogImport.entries.some((e) => e.kind === 'event')) {
          setSidebarTab('events');
        }
        return;
      }

      const res = parseModumTripJson(text);
      if (!res.ok) {
        setImportNotice({ kind: 'warning', text: res.error });
        return;
      }
      const { trip, route, travelDate: importedDate } = res;
      const firstLeg = route.legs[0];
      const lastLeg = route.legs[route.legs.length - 1];
      const startCoord = firstLeg?.geometry[0] || [7.8414, 47.9977];
      const endCoord = lastLeg?.geometry[lastLeg.geometry.length - 1] || [7.5895, 47.5474];
      userOverrodeStartRef.current = true;
      userOverrodeEndRef.current = true;
      setFromEndpoint({
        kind: 'custom',
        id: firstLeg.fromNodeId,
        name: firstLeg.fromLabelOverride || firstLeg.fromNodeId,
        shortName: (firstLeg.fromLabelOverride || firstLeg.fromNodeId).split(',')[0],
        subtitle: 'Aus modum-trip.json',
        country: route.countries[0] || 'DE',
        coordinates: startCoord,
      });
      setToEndpoint({
        kind: 'custom',
        id: lastLeg.toNodeId,
        name: lastLeg.toLabelOverride || lastLeg.toNodeId,
        shortName: (lastLeg.toLabelOverride || lastLeg.toNodeId).split(',')[0],
        subtitle: 'Aus modum-trip.json',
        country: route.countries[route.countries.length - 1] || 'DE',
        coordinates: endCoord,
      });
      setIsNowMode(false);
      setTravelDate(importedDate);
      setDepartureTime(trip.departTime);
      setImportedRouteOverride({ route, sourceLabel: file.name });
      setImportNotice({
        kind: 'info',
        text: `modum-trip.json „${trip.label}“ importiert (${route.legs.length} Etappen, Puffer ${trip.bufferMin} Min.).`,
      });
      setSidebarTab('planner');
    },
    [nodeMap, userCatalogEntries]
  );

  const handleLinkGpxToHubs = useCallback(
    (mode: 'to_start' | 'from_end' | 'both') => {
      const track = importedRouteOverride?.gpxTrack;
      if (!track) return;
      const startCoord = track.coordinates[0];
      const endCoord = track.coordinates[track.coordinates.length - 1];
      const gpxStartEp: RouteEndpoint = {
        kind: 'custom',
        id: `gpx-start:${startCoord[0].toFixed(4)},${startCoord[1].toFixed(4)}`,
        name: `Start: ${track.name}`,
        shortName: `Start ${track.name.slice(0, 14)}`,
        subtitle: 'GPX-Einstieg',
        country: inferCountryFromCoords(startCoord[0], startCoord[1]),
        coordinates: startCoord,
      };
      const gpxEndEp: RouteEndpoint = {
        kind: 'custom',
        id: `gpx-end:${endCoord[0].toFixed(4)},${endCoord[1].toFixed(4)}`,
        name: `Ziel: ${track.name}`,
        shortName: `Ziel ${track.name.slice(0, 14)}`,
        subtitle: 'GPX-Ausstieg',
        country: inferCountryFromCoords(endCoord[0], endCoord[1]),
        coordinates: endCoord,
      };

      userOverrodeStartRef.current = true;
      userOverrodeEndRef.current = true;
      setProfile('bike');
      setImportedRouteOverride(null);

      if (mode === 'to_start' && track.nearestStartHub) {
        setFromEndpoint(nodeToEndpoint(track.nearestStartHub));
        setToEndpoint(gpxStartEp);
        setViaStops([]);
        setViaFinalMode('bike');
      } else if (mode === 'from_end' && track.nearestEndHub) {
        setFromEndpoint(gpxEndEp);
        setToEndpoint(nodeToEndpoint(track.nearestEndHub));
        setViaStops([]);
        setViaFinalMode('bike');
      } else if (mode === 'both' && track.nearestStartHub && track.nearestEndHub) {
        setFromEndpoint(nodeToEndpoint(track.nearestStartHub));
        setToEndpoint(nodeToEndpoint(track.nearestEndHub));
        setViaStops([
          { id: `via-gpx-start-${Date.now()}`, endpoint: gpxStartEp, incomingMode: 'bike' },
          { id: `via-gpx-end-${Date.now()}`, endpoint: gpxEndEp, incomingMode: 'bike' },
        ]);
        setViaFinalMode('transit');
      }
      setImportNotice({
        kind: 'info',
        text: 'GPX-Track mit nächstgelegenen Bahn-Hubs verknüpft – Route wird berechnet.',
      });
    },
    [importedRouteOverride]
  );

  const liveTransitPair = useMemo(() => {
    if (!activeRoute) return null;
    const transitLegs = activeRoute.legs.filter(
      (l) => (l.mode === 'rail' || l.mode === 'sbahn' || l.mode === 'bus') && !l.liveTransit
    );
    if (transitLegs.length === 0) return null;
    const fromNode = nodeMap.get(transitLegs[0].fromNodeId);
    const toNode = nodeMap.get(transitLegs[transitLegs.length - 1].toNodeId);
    if (!fromNode || !toNode) return null;
    return { fromNode, toNode };
  }, [activeRoute, nodeMap]);

  const handleUpdatePersonalProfile = useCallback(
    (next: PersonalProfile) => {
      setPersonalProfile(next);
      savePersonalProfile(next);

      if (profileSyncTimerRef.current !== null) {
        window.clearTimeout(profileSyncTimerRef.current);
        profileSyncTimerRef.current = null;
      }

      if (!authUser) {
        setProfileSyncState('local');
        return;
      }

      const uid = authUser.uid;
      setProfileSyncState('saving');
      profileSyncTimerRef.current = window.setTimeout(() => {
        profileSyncTimerRef.current = null;
        saveCloudProfile(uid, next)
          .then(() => setProfileSyncState('saved'))
          .catch(() => setProfileSyncState('error'));
      }, 600);
    },
    [authUser]
  );

  const handleAddFavoritePlace = useCallback((ep: RouteEndpoint, tag?: string) => {
    const [lng, lat] = ep.coordinates;
    const rounded: [number, number] = [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
    const nextPlace: FavoritePlace = {
      id: ep.id || `fav-${Math.round(lng * 1000)}-${Math.round(lat * 1000)}`,
      name: ep.name,
      shortName: ep.shortName || ep.name,
      coordinates: rounded,
      country: ep.country || inferCountryFromCoords(lng, lat),
      tag: tag?.trim() || undefined,
    };
    setFavoritePlaces((prev) => {
      const idx = prev.findIndex(
        (p) =>
          p.id === nextPlace.id ||
          (Math.abs(p.coordinates[0] - rounded[0]) < 0.0005 &&
            Math.abs(p.coordinates[1] - rounded[1]) < 0.0005)
      );
      const next = [...prev];
      if (idx >= 0) {
        next[idx] = { ...next[idx], ...nextPlace };
      } else {
        next.unshift(nextPlace);
      }
      saveFavoritePlaces(next);
      return next;
    });
  }, []);

  const handleRemoveFavoritePlace = useCallback((id: string) => {
    setFavoritePlaces((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveFavoritePlaces(next);
      return next;
    });
  }, []);

  const handleGetProfileBackup = useCallback((): ModumProfileBundle => {
    let railLayer = false;
    let bikeLayer = false;
    try {
      railLayer = window.localStorage.getItem('modum_map_layer_rail') === '1';
      bikeLayer = window.localStorage.getItem('modum_map_layer_bike') === '1';
    } catch {
      // Ignore storage access errors
    }
    return buildProfileBackup({
      personalProfile,
      preferences: {
        regionalOnly,
        railLayer,
        bikeLayer,
        bikeSurfaceProfile: bikeRoutingProfile,
        profile,
      },
      favoritePlaces,
      quickTrips,
      routeRatings,
      customEvents,
      comments,
    });
  }, [
    personalProfile,
    regionalOnly,
    bikeRoutingProfile,
    profile,
    favoritePlaces,
    quickTrips,
    routeRatings,
    customEvents,
    comments,
  ]);

  const handleImportProfileBundle = useCallback(
    (bundle: ModumProfileBundle) => {
      if (bundle.personalProfile) {
        const mergedProfile: PersonalProfile = {
          ...getDefaultPersonalProfile(),
          ...personalProfile,
          ...bundle.personalProfile,
        };
        handleUpdatePersonalProfile(mergedProfile);
      }
      if (bundle.preferences) {
        if (typeof bundle.preferences.regionalOnly === 'boolean') {
          setRegionalOnly(bundle.preferences.regionalOnly);
          try {
            window.localStorage.setItem(
              'spurwechsel_regional_only_v1',
              bundle.preferences.regionalOnly ? '1' : '0'
            );
          } catch {
            // Ignore storage errors
          }
        }
        if (bundle.preferences.bikeSurfaceProfile) {
          setBikeRoutingProfile(bundle.preferences.bikeSurfaceProfile);
        }
        if (bundle.preferences.profile) {
          setProfile(bundle.preferences.profile);
        }
        if (typeof bundle.preferences.railLayer === 'boolean') {
          try {
            window.localStorage.setItem(
              'modum_map_layer_rail',
              bundle.preferences.railLayer ? '1' : '0'
            );
          } catch {
            // Ignore storage errors
          }
        }
        if (typeof bundle.preferences.bikeLayer === 'boolean') {
          try {
            window.localStorage.setItem(
              'modum_map_layer_bike',
              bundle.preferences.bikeLayer ? '1' : '0'
            );
          } catch {
            // Ignore storage errors
          }
        }
      }
      if (bundle.favoritePlaces && bundle.favoritePlaces.length > 0) {
        setFavoritePlaces((prev) => {
          const next = [...prev];
          for (const item of bundle.favoritePlaces!) {
            const idx = next.findIndex((p) => p.id === item.id);
            if (idx >= 0) next[idx] = item;
            else next.push(item);
          }
          saveFavoritePlaces(next);
          return next;
        });
      }
      if (bundle.quickTrips && bundle.quickTrips.length > 0) {
        const mergedTrips = [...quickTrips];
        for (const trip of bundle.quickTrips) {
          const idx = mergedTrips.findIndex((t) => t.id === trip.id);
          if (idx >= 0) mergedTrips[idx] = trip;
          else mergedTrips.unshift(trip);
        }
        handleSaveQuickTrips(mergedTrips);
      }
      if (bundle.routeRatings && Object.keys(bundle.routeRatings).length > 0) {
        const mergedRatings = { ...routeRatings, ...bundle.routeRatings };
        saveRouteRatings(mergedRatings);
        setRouteRatings(mergedRatings);
      }
      if (bundle.customEvents && bundle.customEvents.length > 0) {
        setCustomEvents(addCustomEvents(bundle.customEvents));
      }
      if (bundle.comments && bundle.comments.length > 0) {
        setComments((prev) => {
          const byId = new Map<string, NodeComment>();
          for (const c of prev) byId.set(c.id, c);
          for (const c of bundle.comments!) byId.set(c.id, c);
          const next = Array.from(byId.values());
          saveComments(next);
          return next;
        });
      }
    },
    [
      personalProfile,
      handleUpdatePersonalProfile,
      quickTrips,
      handleSaveQuickTrips,
      routeRatings,
    ]
  );

  const handleApplyAssistMode = useCallback((mode: AssistLevel) => {
    setPersonalProfile((prev) => {
      const next = { ...prev, assistMode: mode };
      savePersonalProfile(next);
      return next;
    });
  }, []);

  const routeProfileAssessment = useMemo(
    () =>
      activeRoute ? evaluateRouteForProfile(activeRoute, personalProfile, nodeMap) : null,
    [activeRoute, personalProfile, nodeMap]
  );

  const { tours: weekendTours, editedCuratedIds } = useMemo(
    () => loadMergedWeekendTours(graph?.weekend_tours || []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [graph, weekendStoreVersion]
  );

  const activeWeekendTour = useMemo(
    () =>
      activeWeekendTourId
        ? weekendTours.find((t) => t.id === activeWeekendTourId) || null
        : null,
    [weekendTours, activeWeekendTourId]
  );

  const hubNodes = useMemo(
    () => (graph ? graph.nodes.filter((n) => n.type === 'hub') : []),
    [graph]
  );

  const eventNodes2027 = useMemo(() => {
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const result: KnowledgeNode[] = [];
    const candidates = [
      ...(graph ? graph.nodes.filter((n) => n.type === 'event') : []),
      ...customEventNodes,
      ...eventsStaysNodes.filter((n) => n.type === 'event'),
      ...mergedCatalogNodes.filter((n) => n.type === 'event'),
    ];
    for (const node of candidates) {
      const normName = node.name.trim().toLowerCase();
      if (seenIds.has(node.id) || (normName && seenNames.has(normName))) continue;
      seenIds.add(node.id);
      if (normName) seenNames.add(normName);
      result.push(node);
    }
    return result;
  }, [graph, customEventNodes, eventsStaysNodes, mergedCatalogNodes]);

  const discoverCatalog = useMemo(
    () =>
      graph
        ? buildDiscoverCatalog(graph, weekendTours, customDestinationNodes, comments)
        : [],
    [graph, weekendTours, customDestinationNodes, comments]
  );

  const handleSelectSidebarTab = (tab: 'discover' | 'planner' | 'weekends' | 'events') => {
    setSidebarTab(tab);
    setMapPickMode(null);
    setSequencePickTarget(null);
    if (tab === 'planner') {
      setActiveWeekendTourId(null);
      setSelectedSequenceId(null);
      setShowKnowledgeOverlay(false);
    } else if (tab === 'weekends') {
      setActiveWeekendTourId((prev) => prev || weekendTours[0]?.id || null);
      setShowKnowledgeOverlay(false);
    } else if (tab === 'events' || tab === 'discover') {
      setActiveWeekendTourId(null);
      setSelectedSequenceId(null);
      setShowKnowledgeOverlay(true);
    }
  };

  const handlePlanTripToDiscoverItem = (item: DiscoverItem) => {
    const freiburg = nodeMap.get('freiburg-hbf');
    let targetEndpoint: RouteEndpoint;
    if (item.node) {
      targetEndpoint = nodeToEndpoint(item.node);
    } else if (item.tour) {
      const startNode = item.tour.start_station.node_id
        ? nodeMap.get(item.tour.start_station.node_id)
        : undefined;
      targetEndpoint = startNode
        ? nodeToEndpoint(startNode)
        : {
            kind: 'custom',
            id: `wknd-start:${item.tour.id}`,
            name: item.tour.start_station.name,
            shortName: item.tour.start_station.short_name,
            subtitle: `Startbahnhof · ${item.tour.region}`,
            country: item.tour.start_station.country,
            coordinates: item.tour.start_station.coordinates,
          };
    } else {
      targetEndpoint = {
        kind: 'custom',
        id: item.id,
        name: item.title,
        shortName: item.title.slice(0, 22),
        subtitle: item.subtitle,
        country: item.countries[0] || 'DE',
        coordinates: item.coordinates,
      };
    }

    if (freiburg && (!fromEndpoint || fromEndpoint.id === targetEndpoint.id)) {
      setFromEndpoint(nodeToEndpoint(freiburg));
    }
    setToEndpoint(targetEndpoint);
    if (item.dateIso) {
      const clamped = clampFutureDateTime(item.dateIso, '08:30');
      setIsNowMode(false);
      setTravelDate(clamped.dateIso);
      setDepartureTime(clamped.timeHHMM);
    }
    setProfile('bike');
    setShowKnowledgeOverlay(false);
    setActiveWeekendTourId(null);
    setSelectedSequenceId(null);
    setSequencePickTarget(null);
    setInspectedNode(null);
    setSidebarTab('planner');
    setMobileView('planner');
  };

  const handleStartWeekendFromDiscoverItem = (item: DiscoverItem) => {
    if (!graph) return;
    if (item.tour) {
      setActiveWeekendTourId(item.tour.id);
      setSelectedSequenceId(ensureTourSequences(item.tour)[0]?.id || null);
      setSequencePickTarget(null);
      setSidebarTab('weekends');
      setMobileView('planner');
      return;
    }

    const generated = createWeekendTourFromDiscoverItem(item, graph);
    saveWeekendTour(generated);
    setWeekendStoreVersion((v) => v + 1);
    setActiveWeekendTourId(generated.id);
    setSelectedSequenceId(generated.sequences?.[0]?.id || null);
    setSequencePickTarget(null);
    setInspectedNode(null);
    setSidebarTab('weekends');
    setMobileView('planner');
  };

  const handleFocusDiscoverItemOnMap = (item: DiscoverItem) => {
    if (item.tour) {
      setActiveWeekendTourId(item.tour.id);
      setSelectedSequenceId(null);
      setSidebarTab('weekends');
      setMobileView('map');
      return;
    }
    setShowKnowledgeOverlay(true);
    setActiveWeekendTourId(null);
    setSelectedSequenceId(null);
    if (item.node) {
      setInspectedNode(item.node);
    }
    setMobileView('map');
  };

  const handleUpdateWeekendTour = useCallback((updatedTour: WeekendTour) => {
    saveWeekendTour(updatedTour);
    setWeekendStoreVersion((v) => v + 1);
  }, []);

  const handleCreateWeekendTour = useCallback((newTour: WeekendTour) => {
    saveWeekendTour(newTour);
    setWeekendStoreVersion((v) => v + 1);
    setActiveWeekendTourId(newTour.id);
    setSelectedSequenceId(newTour.sequences?.[0]?.id || null);
  }, []);

  const handleResetCuratedTour = useCallback((tourId: string) => {
    resetCuratedWeekendTour(tourId);
    setWeekendStoreVersion((v) => v + 1);
    setSelectedSequenceId(null);
  }, []);

  const handleDeleteCustomTour = useCallback(
    (tourId: string) => {
      deleteCustomWeekendTour(tourId);
      setWeekendStoreVersion((v) => v + 1);
      setSelectedSequenceId(null);
      const remaining = weekendTours.filter((t) => t.id !== tourId);
      setActiveWeekendTourId(remaining[0]?.id || null);
    },
    [weekendTours]
  );

  const handleOpenTransitSequenceInPlanner = (seq: TourSequence, dateIso: string) => {
    const resolveEndpoint = (
      nodeId: string | undefined,
      name: string | undefined,
      coords: [number, number] | undefined,
      fallbackId: string
    ): RouteEndpoint | null => {
      if (nodeId && nodeMap.has(nodeId)) {
        return nodeToEndpoint(nodeMap.get(nodeId)!);
      }
      if (!coords) return null;
      const cleanName = name || 'Bahnhof';
      return {
        kind: 'custom',
        id: `${fallbackId}:${coords[0].toFixed(4)},${coords[1].toFixed(4)}`,
        name: cleanName,
        shortName: cleanName.split('(')[0].trim() || cleanName,
        subtitle: 'Wochenend-Sequenz',
        country: inferCountryFromCoords(coords[0], coords[1]),
        coordinates: coords,
      };
    };

    const nextFrom = resolveEndpoint(
      seq.from_node_id,
      seq.from_name,
      seq.from_coordinates,
      `seq-from-${seq.id}`
    );
    const nextTo = resolveEndpoint(
      seq.to_node_id,
      seq.to_name,
      seq.to_coordinates,
      `seq-to-${seq.id}`
    );

    if (nextFrom) setFromEndpoint(nextFrom);
    if (nextTo) setToEndpoint(nextTo);
    if (dateIso || seq.departure_time) {
      const clamped = clampFutureDateTime(dateIso || travelDate, seq.departure_time || nowLocalHHMM());
      setIsNowMode(false);
      setTravelDate(clamped.dateIso);
      setDepartureTime(clamped.timeHHMM);
    }
    setProfile('bike');
    setActiveWeekendTourId(null);
    setSelectedSequenceId(null);
    setSequencePickTarget(null);
    setSidebarTab('planner');
    setMobileView('planner');
  };

  const handlePlanEventArrival = (eventNode: KnowledgeNode) => {
    const targetEndpoint = nodeToEndpoint(eventNode);
    const freiburg = nodeMap.get('freiburg-hbf');
    if (freiburg && (!fromEndpoint || fromEndpoint.id === targetEndpoint.id)) {
      setFromEndpoint(nodeToEndpoint(freiburg));
    }
    setToEndpoint(targetEndpoint);
    if (eventNode.event_date) {
      const clamped = clampFutureDateTime(eventNode.event_date, '08:15');
      setIsNowMode(false);
      setTravelDate(clamped.dateIso);
      setDepartureTime(clamped.timeHHMM);
    }
    setProfile('bike');
    setShowKnowledgeOverlay(false);
    setActiveWeekendTourId(null);
    setSelectedSequenceId(null);
    setSequencePickTarget(null);
    setInspectedNode(null);
    setSidebarTab('planner');
    setMobileView('planner');
  };

  const handleSwap = () => {
    if (!fromEndpoint || !toEndpoint) return;
    userOverrodeStartRef.current = true;
    userOverrodeEndRef.current = true;
    setFromEndpoint(toEndpoint);
    setToEndpoint(fromEndpoint);
    setViaStops((prev) => (prev.length > 1 ? [...prev].reverse() : prev));
    setImportedRouteOverride(null);
  };

  const handleAddComment = useCallback((input: NewCommentInput) => {
    const updated = addComment(input);
    setComments(updated);
  }, []);

  const handleDeleteComment = useCallback((commentId: string) => {
    const updated = deleteComment(commentId);
    setComments(updated);
  }, []);

  const handleAcknowledgeLegal = useCallback(() => {
    setLegalAck(true);
    try {
      window.localStorage.setItem('spurwechsel_legal_ack_v1', '1');
    } catch {
      // Ignore storage failures in private browsing modes
    }
  }, []);

  const handleClearLocalData = useCallback(() => {
    try {
      [
        'spurwechsel_personal_profile_v1',
        'spurwechsel_comments_v1',
        'spurwechsel_weekend_overrides_v1',
        'spurwechsel_weekend_custom_v1',
        'spurwechsel_legal_ack_v1',
        QUICK_TRIPS_STORAGE_KEY,
        FAVORITE_PLACES_STORAGE_KEY,
        USER_CATALOG_STORAGE_KEY,
      ].forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
    clearUserCatalogEntries();
    setUserCatalogEntries([]);
    clearCloudConsent();
    setCloudConsentState(false);
    clearLastTourSnapshot();
    setLastSnapshot(null);
    setComments([]);
    setFavoritePlaces([]);
    setPersonalProfile(loadPersonalProfile());
    setWeekendStoreVersion((v) => v + 1);
    setQuickTripsVersion((v) => v + 1);
    setActiveWeekendTourId(null);
    setSelectedSequenceId(null);
    setLegalAck(false);
  }, []);

  const handleMapClickLocation = useCallback(
    async (lng: number, lat: number) => {
      if (!isWithinPilotRegion(lng, lat)) {
        setMapNotice(
          'Bitte wähle einen Punkt innerhalb von Deutschland, Schweiz, Frankreich, Österreich oder Norditalien.'
        );
        return;
      }
      setMapNotice(null);

      if (coordPickTarget === 'admin-catalog') {
        setPickedAdminCoords([lat, lng]);
        setCoordPickTarget(null);
        setShowAdminCatalogModal(true);
        return;
      }
      if (coordPickTarget === 'private-place') {
        setPickedPrivateCoords([lat, lng]);
        setCoordPickTarget(null);
        setShowAccountModal(true);
        return;
      }

      const endpoint = await reverseGeocodeRegionalPoint(lng, lat);

      if (sequencePickTarget && activeWeekendTour) {
        const seqs = ensureTourSequences(activeWeekendTour);
        const nextSeqs = seqs.map((seq) => {
          if (seq.id !== sequencePickTarget.sequenceId) return seq;
          if (sequencePickTarget.field === 'from') {
            const nextFromCoords: [number, number] = [lng, lat];
            return {
              ...seq,
              from_name: endpoint.name,
              from_coordinates: nextFromCoords,
              from_node_id: endpoint.nodeId,
              osm_enriched: false,
              geometry:
                seq.kind === 'bike_stage' && seq.to_coordinates
                  ? [nextFromCoords, seq.to_coordinates]
                  : seq.geometry,
            };
          }
          if (sequencePickTarget.field === 'to') {
            const nextToCoords: [number, number] = [lng, lat];
            return {
              ...seq,
              to_name: endpoint.name,
              to_coordinates: nextToCoords,
              to_node_id: endpoint.nodeId,
              osm_enriched: false,
              geometry:
                seq.kind === 'bike_stage' && seq.from_coordinates
                  ? [seq.from_coordinates, nextToCoords]
                  : seq.geometry,
            };
          }
          return {
            ...seq,
            location_name: endpoint.name,
            location_coordinates: [lng, lat] as [number, number],
          };
        });
        handleUpdateWeekendTour({ ...activeWeekendTour, sequences: nextSeqs });
        setSequencePickTarget(null);
        setMobileView('planner');
        return;
      }

      if (mapPickMode === 'start') {
        setFromEndpoint(endpoint);
        setMapPickMode(null);
        setMobileView('planner');
        return;
      }
      if (mapPickMode === 'end') {
        setToEndpoint(endpoint);
        setMapPickMode(null);
        setMobileView('planner');
        return;
      }
      if (mapPickMode === 'via') {
        setViaStops((prev) =>
          prev.some((v) => v.endpoint.id === endpoint.id)
            ? prev
            : [
                ...prev,
                {
                  id: `via-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  endpoint,
                  incomingMode: 'auto',
                },
              ]
        );
        setMapPickMode(null);
        setMobileView('planner');
        setShowViaModal(true);
        return;
      }

      // Normal map click -> open inspector so user can set Start, set Destination, or add a Comment!
      const existing = nodeMap.get(endpoint.id);
      setInspectedNode(existing || endpointToInspectableNode(endpoint));
    },
    [mapPickMode, sequencePickTarget, activeWeekendTour, handleUpdateWeekendTour, nodeMap, coordPickTarget]
  );

  const handleEnrichBikeLegsWithOsm = async () => {
    if (!activeRoute) return;
    const bikeLegs = activeRoute.legs.filter((l) => l.mode === 'bike');
    if (bikeLegs.length === 0) return;

    setOsmLoading(true);
    setOsmMessage(null);

    let enrichedCount = 0;
    let lastError = '';
    const nextOverrides: typeof osmOverrides = {};
    const brouterProfile = mapBikeProfileToBrouter(bikeRoutingProfile);

    for (const leg of bikeLegs) {
      const fromCoords: [number, number] | undefined =
        nodeMap.get(leg.fromNodeId)?.coordinates ||
        (leg.geometry.length >= 2 ? leg.geometry[0] : undefined) ||
        (fromEndpoint && leg.fromNodeId === fromEndpoint.id ? fromEndpoint.coordinates : undefined);

      const toCoords: [number, number] | undefined =
        nodeMap.get(leg.toNodeId)?.coordinates ||
        (leg.geometry.length >= 2 ? leg.geometry[leg.geometry.length - 1] : undefined) ||
        (toEndpoint && leg.toNodeId === toEndpoint.id ? toEndpoint.coordinates : undefined);

      if (!fromCoords || !toCoords) continue;

      try {
        const resolved = await fetchResilientOsmRoute(fromCoords, toCoords, 'bike', brouterProfile);
        if (resolved) {
          const key = `${leg.edgeId}:${leg.fromNodeId}->${leg.toNodeId}`;
          nextOverrides[key] = {
            coordinates: resolved.coordinates,
            distance_km: resolved.distanceKm,
            elevation_gain_m: resolved.elevationGainM,
            duration_min: resolved.durationMin,
          };
          enrichedCount += 1;
        } else {
          lastError = 'BRouter & OSRM-Radrouting konnten diese Etappe aktuell nicht berechnen.';
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Netzwerkfehler';
      }
    }

    if (enrichedCount > 0) {
      setOsmOverrides((prev) => ({ ...prev, ...nextOverrides }));
      setOsmMessage({
        kind: 'info',
        text: `${enrichedCount} Rad-Etappe(n) im Profil „${BIKE_ROUTING_PROFILES[bikeRoutingProfile].shortLabel}“ mit OSM-Streckenführung & Höhenmetern aktualisiert.`,
      });
    } else {
      setOsmMessage({
        kind: 'warning',
        text: lastError || 'OSM-Radrouting aktuell nicht erreichbar – bisherige Streckenführung bleibt aktiv.',
      });
    }

    setOsmLoading(false);
  };

  if (loadError) {
    if (lastSnapshot) {
      return (
        <main style={{ padding: 20, maxWidth: 580, margin: '24px auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="snapshot-banner" role="status" aria-label="Offline-Snapshot geladen">
            <div className="snapshot-banner-head">
              <WifiOff size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Offline-Snapshot aktiv</strong>
                <div className="snapshot-banner-meta">
                  Zuletzt gespeichert: {formatSnapshotTimestampDe(lastSnapshot.savedAt)} ({loadError})
                </div>
              </div>
            </div>
            <div className="snapshot-banner-actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => handleShareSnapshotGpx(lastSnapshot)}
              >
                <Share2 size={14} /> Snapshot-GPX teilen
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => window.location.reload()}
              >
                <RefreshCw size={14} /> Erneut laden
              </button>
            </div>
          </section>

          <section className="itinerary-card">
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{lastSnapshot.route.label}</h2>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
              {lastSnapshot.from.shortName} → {lastSnapshot.to.shortName} ·{' '}
              {lastSnapshot.route.departTime}–{lastSnapshot.route.arriveTime} ·{' '}
              {lastSnapshot.route.totalDistanceKm} km
            </p>
            {lastSnapshot.hubHints.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong style={{ fontSize: '0.8rem' }}>Gespeicherte Umstiegs-Hinweise</strong>
                {lastSnapshot.hubHints.map((h) => (
                  <div key={h.hubId} className="transfer-card" style={{ padding: 10 }}>
                    <strong>{h.hubName} ({h.bufferMin} Min.)</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
                      {h.elevatorNotes}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
      );
    }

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

  if (!graph || !fromEndpoint || !toEndpoint) {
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
        Lade MODUM …
      </main>
    );
  }

  const hasUnenrichedBikeLegs = Boolean(
    activeRoute?.legs.some((l) => l.mode === 'bike' && !l.osmEnriched)
  );

  const inspectedComments = inspectedNode
    ? comments.filter((c) => c.targetId === inspectedNode.id)
    : [];

  const feedbackPrompt = evaluateFeedbackContext(activeRoute, travelDate, nodeMap);

  return (
    <div
      className={`app-shell app-shell--sheet-${mobileSheetSnap}${isKeyboardOpen ? ' app-shell--kb-open' : ''}`}
    >
      <aside
        ref={sidebarRef}
        className={`sidebar${sheetDragging ? ' sidebar--dragging' : ''}`}
        aria-label="MODUM Planer und Reiseinfos"
      >
        {/* Mobile-First Bottom-Sheet Handle & Thumb-Zone Summary (hidden on desktop) */}
        <div className="mobile-sheet-chrome">
          <div className="mobile-sheet-top">
            <button
              id="btn-mobile-sheet-handle"
              type="button"
              className="mobile-sheet-handle-btn"
              aria-label={
                mobileSheetSnap === 'peek'
                  ? 'Planer aufziehen'
                  : mobileSheetSnap === 'half'
                    ? 'Planer auf Vollansicht vergrößern'
                    : 'Planer auf halbe Ansicht verkleinern'
              }
              aria-expanded={mobileSheetSnap !== 'peek'}
              onTouchStart={handleSheetTouchStart}
              onTouchMove={handleSheetTouchMove}
              onTouchEnd={handleSheetTouchEnd}
              onTouchCancel={handleSheetTouchEnd}
              onClick={() =>
                setMobileSheetSnap((prev) => resolveMobileSheetSnap(prev, 'cycle_handle'))
              }
            >
              <span className="mobile-sheet-grabber" aria-hidden="true" />
              <span className="mobile-sheet-state-label">
                {getMobileSheetHandleLabel(mobileSheetSnap)}
              </span>
            </button>

            <button
              id="btn-mobile-sheet-map-toggle"
              type="button"
              className="mobile-sheet-snap-btn"
              onClick={() => {
                if (mobileSheetSnap === 'peek') {
                  setMobileSheetSnap(resolveMobileSheetSnap(mobileSheetSnap, 'toggle_map'));
                } else {
                  handleMinimizeSheetToMap();
                }
              }}
            >
              {mobileSheetSnap === 'peek' ? (
                <>
                  <ChevronUp size={16} aria-hidden="true" /> Planen
                </>
              ) : (
                <>
                  <MapIcon size={15} aria-hidden="true" /> Karte
                </>
              )}
            </button>
          </div>

          {mobileSheetSnap === 'peek' && (
            <div className="mobile-sheet-peek-body">
              <div className="mobile-sheet-peek-route">
                <div className="mobile-sheet-peek-places">
                  <strong>{fromEndpoint.shortName || fromEndpoint.name}</strong>
                  <span aria-hidden="true">→</span>
                  <strong>{toEndpoint.shortName || toEndpoint.name}</strong>
                </div>
                {activeRoute ? (
                  <div className="mobile-sheet-peek-meta">
                    <span className="mobile-sheet-peek-time">
                      {activeRoute.departTime} → {activeRoute.arriveTime}
                    </span>
                    <span>· {formatDuration(activeRoute.totalDurationMin)}</span>
                    <span>· {activeRoute.transferCount} Umst.</span>
                  </div>
                ) : (
                  <div className="mobile-sheet-peek-meta">
                    <span>Start &amp; Ziel im Planer wählen</span>
                  </div>
                )}
              </div>

              <div className="mobile-sheet-peek-actions">
                <button
                  id="btn-mobile-peek-plan"
                  type="button"
                  className="btn"
                  onClick={() => setMobileSheetSnap('half')}
                >
                  <SlidersHorizontal size={15} aria-hidden="true" /> Route ändern
                </button>
                {activeRoute ? (
                  <button
                    id="btn-mobile-peek-journey"
                    type="button"
                    className="btn btn--primary"
                    onClick={() => setShowJourneyMode(true)}
                  >
                    <Navigation size={15} aria-hidden="true" /> Live
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => setMobileSheetSnap('full')}
                  >
                    <Route size={15} aria-hidden="true" /> Öffnen
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <header className="brand-header">
          <div className="brand-title-group" style={{ minWidth: 0 }}>
            <div className="brand-mark" aria-hidden="true">
              <img
                src="./brand/app-icon.svg"
                alt=""
                width={36}
                height={36}
                className="brand-mark-img"
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1>MODUM</h1>
              <p className="brand-subtitle" title={graph.pilot_region.name}>
                Intermodale Mobilität
              </p>
            </div>
          </div>

          <button
            id="btn-open-profile"
            type="button"
            className="header-profile-btn"
            onClick={() => {
              setShowMoreMenu(false);
              setShowProfileModal(true);
            }}
            title={`${VEHICLE_SPECS[personalProfile.vehicleType].shortLabel} · ${
              BIKE_SHARE_SPECS[personalProfile.bikeSharePreference || 'balanced'].shortLabel
            }${
              personalProfile.isElectric
                ? ` · ${getUsableBatteryWh(personalProfile)} Wh (${ASSIST_SPECS[personalProfile.assistMode].label})`
                : ` · ${personalProfile.humanPowerW} W`
            } – Profil anpassen`}
          >
            {personalProfile.isElectric ? (
              <Zap size={13} color="var(--pine-700)" style={{ flexShrink: 0 }} />
            ) : (
              <SlidersHorizontal size={13} color="var(--pine-700)" style={{ flexShrink: 0 }} />
            )}
            <span className="header-profile-label">
              {VEHICLE_SPECS[personalProfile.vehicleType].shortLabel}
            </span>
          </button>
        </header>

        <nav className="sidebar-tabs sidebar-tabs--clean" aria-label="Bereiche">
          <button
            id="tab-planner"
            type="button"
            className={`sidebar-tab${sidebarTab === 'planner' ? ' sidebar-tab--active' : ''}`}
            onClick={() => {
              setShowMoreMenu(false);
              handleSelectSidebarTab('planner');
            }}
          >
            <Route size={13} />
            <span>Planer</span>
          </button>
          <button
            id="tab-discover"
            type="button"
            className={`sidebar-tab${sidebarTab === 'discover' ? ' sidebar-tab--active' : ''}`}
            onClick={() => {
              setShowMoreMenu(false);
              handleSelectSidebarTab('discover');
            }}
          >
            <Search size={13} />
            <span>Entdecken</span>
          </button>
          <div className="more-menu-wrap">
            <button
              id="tab-more-menu"
              type="button"
              className={`sidebar-tab sidebar-tab--subtle${
                sidebarTab === 'weekends' || sidebarTab === 'events' || showMoreMenu
                  ? ' sidebar-tab--active'
                  : ''
              }`}
              aria-expanded={showMoreMenu}
              aria-haspopup="menu"
              onClick={() => setShowMoreMenu((v) => !v)}
            >
              {sidebarTab === 'weekends' ? (
                <>
                  <Tent size={12} />
                  <span>Mehrtagestour</span>
                </>
              ) : sidebarTab === 'events' ? (
                <>
                  <Calendar size={12} />
                  <span>Events</span>
                </>
              ) : (
                <>
                  <MoreHorizontal size={13} />
                  <span>Mehr</span>
                </>
              )}
              <ChevronDown size={11} />
            </button>

            {showMoreMenu && (
              <div className="more-menu-popover" role="menu" aria-label="Weitere Bereiche">
                <button
                  id="tab-weekends"
                  type="button"
                  role="menuitem"
                  className={`more-menu-item${sidebarTab === 'weekends' ? ' more-menu-item--active' : ''}`}
                  onClick={() => {
                    setShowMoreMenu(false);
                    handleSelectSidebarTab('weekends');
                  }}
                >
                  <Tent size={14} color="var(--pine-700)" />
                  <span>
                    <strong>Mehrtages-Touren</strong>
                    <small>Wochenend- &amp; Etappenplaner ({weekendTours.length})</small>
                  </span>
                </button>
                <button
                  id="tab-events-2027"
                  type="button"
                  role="menuitem"
                  className={`more-menu-item${sidebarTab === 'events' ? ' more-menu-item--active' : ''}`}
                  onClick={() => {
                    setShowMoreMenu(false);
                    handleSelectSidebarTab('events');
                  }}
                >
                  <Calendar size={14} color="var(--rail-700)" />
                  <span>
                    <strong>Rad-Events 2027</strong>
                    <small>{eventNodes2027.length} Termine mit Bahnanreise</small>
                  </span>
                </button>
                <div className="more-menu-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="more-menu-item"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowQuickTripsModal(true);
                  }}
                >
                  <Bookmark size={14} color="var(--pine-700)" />
                  <span>
                    <strong>Schnelltouren</strong>
                    <small>Favoriten starten &amp; bearbeiten ({quickTrips.length})</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="more-menu-item"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowProfileModal(true);
                  }}
                >
                  <SlidersHorizontal size={14} color="var(--ink-secondary)" />
                  <span>
                    <strong>Mobilitätsprofil</strong>
                    <small>Fahrzeug, Fitness &amp; E-Bike-Akku</small>
                  </span>
                </button>
                <button
                  id="menu-account-cloud"
                  type="button"
                  role="menuitem"
                  className="more-menu-item"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowAccountModal(true);
                  }}
                >
                  <Cloud size={14} color="var(--rail-700)" />
                  <span>
                    <strong>{authUser ? 'Konto & Privat' : 'Konto anbinden (Opt-in)'}</strong>
                    <small>
                      {authUser
                        ? `${privateRoutes.length} Routen · ${privatePlaces.length} Orte`
                        : 'Optional, 0 € Spark, kein Tracking'}
                    </small>
                  </span>
                </button>
                {isAdminUser(authUser) && (
                  <button
                    id="menu-admin-catalog"
                    type="button"
                    role="menuitem"
                    className="more-menu-item"
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowAdminCatalogModal(true);
                    }}
                  >
                    <Shield size={14} color="var(--pine-700)" />
                    <span>
                      <strong>Admin-Katalog (Live)</strong>
                      <small>{liveCatalogEntries.length} live · Karten-Picker</small>
                    </span>
                  </button>
                )}
                <button
                  id="menu-import-trip-file"
                  type="button"
                  role="menuitem"
                  className="more-menu-item"
                  onClick={() => {
                    setShowMoreMenu(false);
                    fileInputRef.current?.click();
                  }}
                >
                  <Upload size={14} color="var(--rail-700)" />
                  <span>
                    <strong>Tour / GPX / ICS importieren</strong>
                    <small>Tracks mit Bahn-Hubs verknüpfen</small>
                  </span>
                </button>
              </div>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.gpx,.ics,application/json,application/gpx+xml,text/calendar,text/xml"
            style={{ display: 'none' }}
            aria-label="GPX-, ICS- oder modum-trip.json-Datei importieren"
            onChange={handleImportTripFile}
          />
        </nav>

        {!legalAck && (
          <div className="legal-banner" role="note" aria-label="Hinweis zu Fahrplandaten und Datenschutz">
            <span>
              <strong>Hinweis:</strong> Fahrpläne, Radrouten &amp; Akku-Werte sind unverbindlich.
              Karte &amp; Suche nutzen offene Dritt-APIs; deine Einstellungen bleiben lokal.
            </span>
            <div className="legal-banner-actions">
              <button
                type="button"
                className="btn btn--secondary"
                style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                onClick={() => setLegalModalTab('privacy')}
              >
                Datenschutz &amp; Haftung
              </button>
              <button
                type="button"
                className="btn btn--primary"
                style={{ padding: '4px 9px', fontSize: '0.72rem' }}
                onClick={handleAcknowledgeLegal}
              >
                Verstanden
              </button>
            </div>
          </div>
        )}

        <div className="sidebar-scroll" onClick={() => showMoreMenu && setShowMoreMenu(false)}>
          {importNotice && (
            <div
              role={importNotice.kind === 'warning' ? 'alert' : 'status'}
              className={`alert-banner ${
                importNotice.kind === 'warning' ? 'alert-banner--warning' : 'alert-banner--info'
              }`}
              style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}
            >
              <span>{importNotice.text}</span>
              <button
                type="button"
                className="close-btn"
                aria-label="Hinweis schließen"
                onClick={() => setImportNotice(null)}
              >
                <X size={14} />
              </button>
            </div>
          )}
          {sidebarTab === 'discover' ? (
            <DiscoverSearchPanel
              catalog={discoverCatalog}
              onPlanTripToItem={handlePlanTripToDiscoverItem}
              onStartWeekendFromItem={handleStartWeekendFromDiscoverItem}
              onFocusItemOnMap={handleFocusDiscoverItemOnMap}
            />
          ) : sidebarTab === 'weekends' ? (
            <WeekendToursPanel
              tours={weekendTours}
              editedCuratedIds={editedCuratedIds}
              activeTour={activeWeekendTour}
              selectedSequenceId={selectedSequenceId}
              activePickTarget={sequencePickTarget}
              hubNodes={hubNodes}
              nodeMap={nodeMap}
              personalProfile={personalProfile}
              onSelectTour={(tour) => {
                setActiveWeekendTourId(tour.id);
                setSelectedSequenceId(null);
                setSequencePickTarget(null);
              }}
              onSelectSequence={(seqId) => {
                setSelectedSequenceId(seqId);
                setSequencePickTarget(null);
              }}
              onUpdateTour={handleUpdateWeekendTour}
              onCreateTour={handleCreateWeekendTour}
              onResetCuratedTour={handleResetCuratedTour}
              onDeleteCustomTour={handleDeleteCustomTour}
              onRequestSequenceMapPick={(sequenceId, field) => {
                setSequencePickTarget((curr) =>
                  curr && curr.sequenceId === sequenceId && curr.field === field
                    ? null
                    : { sequenceId, field }
                );
                setMapPickMode(null);
                setMobileView('map');
              }}
              onOpenTransitInPlanner={handleOpenTransitSequenceInPlanner}
              onDownloadTourGpx={downloadWeekendTourGpx}
              onDownloadSequenceGpx={downloadSequenceGpx}
              onDownloadTourIcs={downloadWeekendTourIcs}
              onDownloadTourJson={downloadWeekendTourJson}
              onApplyAssistMode={handleApplyAssistMode}
              onOpenProfileModal={() => setShowProfileModal(true)}
            />
          ) : sidebarTab === 'events' ? (
            <Events2027Panel
              events={eventNodes2027}
              commentCountsByTarget={commentCountsByTarget}
              onInspectEvent={(evt) => {
                setShowKnowledgeOverlay(true);
                setInspectedNode(evt);
                setMobileView('map');
              }}
              onPlanArrivalToEvent={handlePlanEventArrival}
              onAddEvent={() => setShowAddEvent(true)}
              onDeleteCustomEvent={(id) => setCustomEvents(deleteCustomEvent(id))}
            />
          ) : (
            <>
          {/* Free Route Planner Controls */}
          <section className="planner-card" aria-label="Freie intermodale Routenplanung">
            <div className="station-inputs">
              <div className="station-stack">
                <PlaceSearchInput
                  id="input-from"
                  label="Start"
                  dotVariant="start"
                  value={fromEndpoint}
                  graphNodes={graph.nodes}
                  customNodes={customDestinationNodes}
                  pickingOnMap={mapPickMode === 'start'}
                  onInputFocus={() => setMobileSheetSnap('full')}
                  onSelect={(ep) => {
                    userOverrodeStartRef.current = true;
                    setFromEndpoint(ep);
                    setMapPickMode(null);
                    setImportedRouteOverride(null);
                  }}
                  onStartMapPick={() => {
                    setMapPickMode((m) => (m === 'start' ? null : 'start'));
                    setMobileView('map');
                  }}
                />

                <PlaceSearchInput
                  id="input-to"
                  label="Ziel"
                  dotVariant="end"
                  value={toEndpoint}
                  graphNodes={graph.nodes}
                  customNodes={customDestinationNodes}
                  pickingOnMap={mapPickMode === 'end'}
                  onInputFocus={() => setMobileSheetSnap('full')}
                  onSelect={(ep) => {
                    userOverrodeEndRef.current = true;
                    setToEndpoint(ep);
                    setMapPickMode(null);
                    setImportedRouteOverride(null);
                    // Picking an event as destination jumps to its date (future dates only)
                    const evtDate = nodeMap.get(ep.id)?.event_date;
                    if (evtDate) {
                      const clamped = clampFutureDateTime(evtDate, '08:15');
                      setIsNowMode(false);
                      setTravelDate(clamped.dateIso);
                      setDepartureTime(clamped.timeHHMM);
                    }
                  }}
                  onStartMapPick={() => {
                    setMapPickMode((m) => (m === 'end' ? null : 'end'));
                    setMobileView('map');
                  }}
                />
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

            <div className="planner-compact-bar">
              <button
                id="btn-toggle-planner-options"
                type="button"
                className={`planner-pill-btn${showPlannerOptions ? ' planner-pill-btn--active' : ''}`}
                aria-expanded={showPlannerOptions}
                onClick={() => setShowPlannerOptions((v) => !v)}
              >
                <SlidersHorizontal size={13} />
                <span className="planner-pill-summary">
                  {isNowMode
                    ? `Jetzt · ${departureTime}`
                    : travelDate === todayIso()
                      ? `Heute · ${departureTime}`
                      : `${formatShortDate(travelDate)} ${departureTime}`}
                  {profile === 'walk'
                    ? ' · Fuß'
                    : profile === 'accessible'
                      ? ' · Stufenarm'
                      : ''}
                </span>
                {showPlannerOptions ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>

              <button
                id="btn-open-via-modal"
                type="button"
                className={`planner-pill-btn planner-pill-btn--via${viaStops.length > 0 ? ' planner-pill-btn--active' : ''}`}
                onClick={() => setShowViaModal(true)}
                aria-haspopup="dialog"
                title="Optionale Zwischenstation (Via) hinzufügen oder bearbeiten"
              >
                <Plus size={13} />
                <span>{viaStops.length > 0 ? `Via (${viaStops.length})` : 'Via'}</span>
              </button>

              <button
                id="btn-open-quick-trips"
                type="button"
                className="planner-pill-btn planner-pill-btn--accent"
                onClick={() => setShowQuickTripsModal(true)}
                aria-haspopup="dialog"
                aria-label={`Schnelltouren öffnen (${quickTrips.length})`}
                title="Schnelltouren öffnen & bearbeiten"
              >
                <Bookmark size={13} />
                <span>Touren ({quickTrips.length})</span>
              </button>
            </div>

            <label
              className={`regio-toggle${regionalOnly ? ' regio-toggle--active' : ''}`}
              htmlFor="chk-regional-only"
              title="Nur Regionalzüge, S-Bahn, Tram & Bus (ohne ICE/IC/EC/TGV) – für Fahrräder meist ohne Reservierung"
            >
              <input
                id="chk-regional-only"
                type="checkbox"
                checked={regionalOnly}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setRegionalOnly(checked);
                  try {
                    window.localStorage.setItem('spurwechsel_regional_only_v1', checked ? '1' : '0');
                  } catch {
                    // ignore storage errors
                  }
                }}
              />
              <span>Ohne Fernverkehr</span>
              <span className="regio-toggle-hint">nur Regio · meist ohne Reservierung</span>
            </label>

            <div className="location-quick-row">
              <button
                id="btn-use-live-location"
                type="button"
                className="location-quick-btn"
                disabled={gpsLoading}
                onClick={async () => {
                  userOverrodeStartRef.current = false;
                  setGpsLoading(true);
                  const liveEp = await getBrowserLiveLocation();
                  setGpsLoading(false);
                  if (liveEp) {
                    setFromEndpoint(liveEp);
                    setMapNotice(null);
                  } else {
                    setMapNotice(
                      'Live-Standort nicht verfügbar oder außerhalb DE/CH/FR/AT/Nord-IT – du kannst Start frei eingeben.'
                    );
                  }
                }}
              >
                <LocateFixed size={13} />
                <span>{gpsLoading ? 'Standort …' : 'Live-Standort'}</span>
              </button>
              <button
                id="btn-inspire-under-3h"
                type="button"
                className="location-quick-btn"
                onClick={() => {
                  if (!graph || !fromEndpoint) return;
                  const nextCycle = inspireCycle + 1;
                  setInspireCycle(nextCycle);
                  userOverrodeEndRef.current = false;
                  const pool = [...graph.nodes, ...eventsStaysNodes];
                  const pick = pickInspiringDestination(fromEndpoint, pool, nextCycle);
                  if (pick) setToEndpoint(pick);
                }}
                title="Ein spannendes Ziel vorschlagen, das per Zug & Rad gut in unter 3 Std. erreichbar ist"
              >
                <Sparkles size={13} />
                <span>Anderes &lt; 3 h Ziel</span>
              </button>
            </div>

            {viaStops.length > 0 && (
              <div className="via-active-strip" role="region" aria-label="Aktive Zwischenstationen">
                <button
                  type="button"
                  className="via-active-main"
                  onClick={() => setShowViaModal(true)}
                >
                  <span className="badge badge--bus">Via</span>
                  <span className="via-active-names">
                    {viaStops.map((v) => v.endpoint.shortName || v.endpoint.name).join(' → ')}
                  </span>
                </button>
                <button
                  type="button"
                  className="via-active-clear"
                  onClick={() => {
                    setViaStops([]);
                    setViaFinalMode('auto');
                  }}
                  aria-label="Alle Zwischenstationen entfernen"
                  title="Zwischenstationen entfernen"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {showPlannerOptions && (
              <div className="planner-options-drawer">
                <div>
                  <div className="field-label" style={{ marginBottom: 5 }}>
                    Abfahrt (jetzt oder Zukunft)
                  </div>
                  <div className="presets-bar" style={{ marginBottom: 8 }}>
                    <button
                      type="button"
                      className={`preset-chip${isNowMode ? ' preset-chip--active' : ''}`}
                      onClick={handleSelectNow}
                    >
                      Jetzt
                    </button>
                    <button
                      type="button"
                      className="preset-chip"
                      onClick={() => {
                        const next = addMinutesFromNow(30);
                        setIsNowMode(false);
                        setTravelDate(next.dateIso);
                        setDepartureTime(next.timeHHMM);
                      }}
                    >
                      +30 Min.
                    </button>
                    <button
                      type="button"
                      className={`preset-chip${!isNowMode && travelDate === tomorrowIso() && departureTime === '08:00' ? ' preset-chip--active' : ''}`}
                      onClick={() => {
                        setIsNowMode(false);
                        setTravelDate(tomorrowIso());
                        setDepartureTime('08:00');
                      }}
                    >
                      Morgen 08:00
                    </button>
                  </div>

                  <div className="control-grid">
                    <label className="compact-input" htmlFor="input-travel-date">
                      <span className="field-label">Datum</span>
                      <input
                        id="input-travel-date"
                        type="date"
                        min={todayIso()}
                        value={travelDate}
                        onChange={(e) => handleChangeTravelDate(e.target.value)}
                      />
                    </label>

                    <label className="compact-input" htmlFor="input-departure-time">
                      <span className="field-label">Uhrzeit</span>
                      <input
                        id="input-departure-time"
                        type="time"
                        min={travelDate === todayIso() ? nowLocalHHMM() : undefined}
                        value={departureTime}
                        onChange={(e) => handleChangeDepartureTime(e.target.value)}
                      />
                    </label>
                  </div>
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
                  <label className="compact-input" htmlFor="select-preference">
                    <span className="field-label">Priorität</span>
                    <select
                      id="select-preference"
                      value={preference}
                      onChange={(e) => setPreference(e.target.value as RoutePreference)}
                    >
                      <option value="balanced">Empfohlen</option>
                      <option value="fastest">Schnellste</option>
                      <option value="scenic_bike">Mehr Rad</option>
                    </select>
                  </label>

                  {profile === 'bike' && (
                    <label className="compact-input" htmlFor="select-bike-surface">
                      <span className="field-label">Wegtyp</span>
                      <select
                        id="select-bike-surface"
                        value={bikeRoutingProfile}
                        onChange={(e) => {
                          setBikeRoutingProfile(e.target.value as BikeSurfaceProfile);
                          setOsmOverrides({});
                        }}
                      >
                        {(['trekking', 'gravel', 'fastbike', 'safety'] as BikeSurfaceProfile[]).map(
                          (bp) => (
                            <option key={bp} value={bp}>
                              {BIKE_ROUTING_PROFILES[bp].shortLabel}
                            </option>
                          )
                        )}
                      </select>
                    </label>
                  )}
                </div>
              </div>
            )}
          </section>

          {mapNotice && (
            <div role="alert" className="alert-banner alert-banner--warning">
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{mapNotice}</span>
            </div>
          )}

          {importedRouteOverride && (
            <section className="import-hub-card" aria-label="Importierte Tour">
              <div className="import-hub-title">
                Import aktiv: {importedRouteOverride.sourceLabel}
              </div>
              {importedRouteOverride.gpxTrack && (
                <>
                  <div className="import-hub-meta">
                    Track: <strong>{importedRouteOverride.gpxTrack.name}</strong> ·{' '}
                    {importedRouteOverride.gpxTrack.distanceKm} km · +
                    {importedRouteOverride.gpxTrack.elevationGainM} hm (
                    {importedRouteOverride.gpxTrack.pointCount} Punkte)
                    {importedRouteOverride.gpxTrack.nearestStartHub && (
                      <>
                        <br />
                        Nächster Start-Hub:{' '}
                        <strong>{importedRouteOverride.gpxTrack.nearestStartHub.short_name}</strong> (
                        {importedRouteOverride.gpxTrack.startHubDistKm} km)
                      </>
                    )}
                    {importedRouteOverride.gpxTrack.nearestEndHub && (
                      <>
                        <br />
                        Nächster Ziel-Hub:{' '}
                        <strong>{importedRouteOverride.gpxTrack.nearestEndHub.short_name}</strong> (
                        {importedRouteOverride.gpxTrack.endHubDistKm} km)
                      </>
                    )}
                  </div>
                  <div className="import-hub-actions">
                    {importedRouteOverride.gpxTrack.nearestStartHub && (
                      <button
                        type="button"
                        className="preset-chip preset-chip--active"
                        onClick={() => handleLinkGpxToHubs('to_start')}
                      >
                        Bahn → GPX-Start
                      </button>
                    )}
                    {importedRouteOverride.gpxTrack.nearestEndHub && (
                      <button
                        type="button"
                        className="preset-chip preset-chip--active"
                        onClick={() => handleLinkGpxToHubs('from_end')}
                      >
                        GPX-Ziel → Bahn
                      </button>
                    )}
                    {importedRouteOverride.gpxTrack.nearestStartHub &&
                      importedRouteOverride.gpxTrack.nearestEndHub && (
                        <button
                          type="button"
                          className="preset-chip"
                          onClick={() => handleLinkGpxToHubs('both')}
                        >
                          Beide Hubs verknüpfen
                        </button>
                      )}
                  </div>
                </>
              )}
              <div className="import-hub-actions">
                <button
                  type="button"
                  className="preset-chip"
                  onClick={() => {
                    setImportedRouteOverride(null);
                    setRoutingRetryTick((t) => t + 1);
                  }}
                >
                  <RefreshCw size={11} /> Live neu berechnen
                </button>
              </div>
            </section>
          )}

          {snapshotFallback && (
            <section className="snapshot-banner" role="status" aria-label="Offline-Snapshot aktiv">
              <div className="snapshot-banner-head">
                <WifiOff size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>
                    {isOffline
                      ? 'Offline – letzte gespeicherte Route aktiv'
                      : routingFailure?.kind === 'rate_limited'
                        ? 'API überlastet (HTTP 429) – Snapshot aktiv'
                        : routingFailure?.kind === 'timeout'
                          ? 'Zeitüberschreitung – Snapshot aktiv'
                          : 'Netzwerkfehler – Snapshot aktiv'}
                  </strong>
                  <div className="snapshot-banner-meta">
                    Snapshot vom {formatSnapshotTimestampDe(snapshotFallback.savedAt)} (14 Tage gültig).
                    Der letzte gültige Stand wird nicht überschrieben.
                  </div>
                </div>
              </div>
              <div className="snapshot-banner-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => handleShareSnapshotGpx(snapshotFallback)}
                >
                  <Share2 size={14} /> Snapshot-GPX
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRoutingRetryTick((t) => t + 1)}
                >
                  <RefreshCw size={14} /> Erneut versuchen
                </button>
              </div>
            </section>
          )}

          {/* Route Alternatives */}
          {fromEndpoint.id === toEndpoint.id && !importedRouteOverride ? (
            <div role="alert" className="alert-banner alert-banner--warning">
              <AlertTriangle size={16} />
              <span>Bitte wähle unterschiedliche Start- und Zielpunkte.</span>
            </div>
          ) : routingLoading && !importedRouteOverride ? (
            <div className="alert-banner alert-banner--info">
              <Compass size={16} style={{ flexShrink: 0 }} />
              <span>
                Berechne intermodale Verbindungen …
              </span>
            </div>
          ) : routes.length === 0 && !importedRouteOverride && !snapshotFallback ? (
            <div role="alert" className="alert-banner alert-banner--warning">
              <AlertTriangle size={16} />
              <span>
                Für dieses Profil konnte keine Route berechnet werden – probiere „Mit Rad“ oder
                wähle einen anderen Start-/Zielpunkt in der Region.
              </span>
            </div>
          ) : importedRouteOverride || snapshotFallback ? null : (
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
                      onClick={() => {
                        setSelectedRouteIndex(idx);
                        setOsmMessage(null);
                      }}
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

                      <IntermodalTimelineBar route={route} compact />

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
          {activeRoute && (!routingLoading || importedRouteOverride || snapshotFallback) && (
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

              {/* 1-Tap Route Rating (boosts/demotes corridor locally) & Favorite Shortcut */}
              {(() => {
                const currentRating = getRouteRating(routeRatings, activeRoute);
                const existingFav = quickTrips.find(
                  (t) => t.from.id === fromEndpoint.id && t.to.id === toEndpoint.id
                );
                const isFav = Boolean(existingFav);
                return (
                  <div className="route-feedback-bar" role="group" aria-label="Route bewerten oder als Favorit speichern">
                    <button
                      id="btn-rate-route-up"
                      type="button"
                      className={`route-feedback-btn${currentRating === 'up' ? ' route-feedback-btn--up' : ''}`}
                      aria-pressed={currentRating === 'up'}
                      onClick={() =>
                        setRouteRatings((prev) => toggleRouteRating(prev, activeRoute, 'up'))
                      }
                      title="Route künftig höher gewichten"
                    >
                      <ThumbsUp size={14} />
                      <span>{currentRating === 'up' ? 'Hochgewichtet' : 'Gut'}</span>
                    </button>
                    <button
                      id="btn-rate-route-down"
                      type="button"
                      className={`route-feedback-btn${currentRating === 'down' ? ' route-feedback-btn--down' : ''}`}
                      aria-pressed={currentRating === 'down'}
                      onClick={() =>
                        setRouteRatings((prev) => toggleRouteRating(prev, activeRoute, 'down'))
                      }
                      title="Route künftig weiter unten anzeigen"
                    >
                      <ThumbsDown size={14} />
                      <span>{currentRating === 'down' ? 'Abgewertet' : 'Meiden'}</span>
                    </button>
                    <button
                      id="btn-toggle-favorite-route"
                      type="button"
                      className={`route-feedback-btn${isFav ? ' route-feedback-btn--fav' : ''}`}
                      aria-pressed={isFav}
                      onClick={() => {
                        if (existingFav) {
                          handleSaveQuickTrips(quickTrips.filter((t) => t.id !== existingFav.id));
                        } else {
                          const newFav: QuickTrip = {
                            id: `fav-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            label: `${fromEndpoint.shortName} → ${toEndpoint.shortName}`,
                            from: fromEndpoint,
                            to: toEndpoint,
                            profile,
                          };
                          handleSaveQuickTrips([newFav, ...quickTrips]);
                        }
                      }}
                      title="Verbindung unter Touren / Favoriten speichern"
                    >
                      <Star size={14} fill={isFav ? 'currentColor' : 'none'} />
                      <span>{isFav ? 'Favorit' : 'Speichern'}</span>
                    </button>
                  </div>
                );
              })()}

              {activeBikeLegs.length > 0 && (() => {
                const chargingCount = activeBikeInfraPoints.filter((p) => p.kind === 'charging').length;
                const repairCount = activeBikeInfraPoints.filter((p) => p.kind === 'repair').length;
                const waterCount = activeBikeInfraPoints.filter((p) => p.kind === 'water').length;
                const isLoadingInfra = showBikeInfra && bikeInfraState.key === bikeInfraKey && bikeInfraState.loading;
                const infraError = showBikeInfra && bikeInfraState.key === bikeInfraKey ? bikeInfraState.error : null;
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <button
                      id="btn-toggle-bike-infra"
                      type="button"
                      className={`regio-toggle${showBikeInfra ? ' regio-toggle--active' : ''}`}
                      style={{ marginTop: 0, width: '100%' }}
                      aria-pressed={showBikeInfra}
                      onClick={() => setShowBikeInfra((v) => !v)}
                    >
                      <Zap size={14} />
                      <span>
                        {isLoadingInfra
                          ? 'Lade Rad-POIs (OSM) …'
                          : showBikeInfra
                            ? `Rad-POIs aktiv · ⚡ ${chargingCount} · 🔧 ${repairCount} · 💧 ${waterCount}`
                            : 'Rad-POIs auf Karte (Laden · Reparatur · Wasser)'}
                      </span>
                    </button>
                    {infraError && (
                      <div role="status" className="alert-banner alert-banner--warning">
                        <span>{infraError}</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {routeProfileAssessment && (
                <div
                  className={`profile-check-card${
                    routeProfileAssessment.batteryEstimate?.status === 'charge_needed' ||
                    routeProfileAssessment.railStatus === 'warning'
                      ? ' profile-check-card--danger'
                      : routeProfileAssessment.batteryEstimate?.status === 'tight' ||
                          routeProfileAssessment.railStatus === 'caution'
                        ? ' profile-check-card--warn'
                        : ''
                  }`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.77rem', fontWeight: 800 }}>
                      {personalProfile.isElectric ? (
                        <Zap size={13} color="var(--pine-700)" />
                      ) : (
                        <Bike size={13} color="var(--pine-700)" />
                      )}
                      <span>
                        Profil: {routeProfileAssessment.vehicleSpec.shortLabel} ({getTotalSystemMassKg(personalProfile)} kg ·{' '}
                        {personalProfile.humanPowerW} W)
                      </span>
                    </span>
                    <button
                      type="button"
                      className="discover-quick-tag"
                      onClick={() => setShowProfileModal(true)}
                    >
                      Anpassen
                    </button>
                  </div>

                  {routeProfileAssessment.railAdvice.map((note) => (
                    <div
                      key={note}
                      style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', lineHeight: 1.4 }}
                    >
                      🚆 {note}
                    </div>
                  ))}

                  {routeProfileAssessment.bikeTotalDistanceKm > 0 && (
                    <div style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)', lineHeight: 1.42 }}>
                      🚲 Radanteil ({routeProfileAssessment.bikeTotalDistanceKm} km
                      {routeProfileAssessment.bikeTotalElevationM > 0
                        ? `, ↗ ${routeProfileAssessment.bikeTotalElevationM} hm`
                        : ''}
                      ): realistisch{' '}
                      <strong>~{formatDuration(routeProfileAssessment.personalBikeDurationMin)}</strong>
                      {routeProfileAssessment.batteryEstimate && (
                        <>
                          <br />
                          ⚡ Akku ({ASSIST_SPECS[personalProfile.assistMode].label}):{' '}
                          <strong>
                            {routeProfileAssessment.batteryEstimate.startSocPct} % →{' '}
                            {Math.max(0, routeProfileAssessment.batteryEstimate.endSocPct)} %
                          </strong>{' '}
                          (~{routeProfileAssessment.batteryEstimate.energyWh} Wh,{' '}
                          {routeProfileAssessment.batteryEstimate.whPerKm} Wh/km)
                          {routeProfileAssessment.batteryEstimate.status === 'ok' && (
                            <span className="badge battery-pill--ok" style={{ marginLeft: 6, fontSize: '0.68rem' }}>
                              Reicht locker
                            </span>
                          )}
                          {routeProfileAssessment.batteryEstimate.status === 'tight' && (
                            <span className="badge battery-pill--tight" style={{ marginLeft: 6, fontSize: '0.68rem' }}>
                              Knapp (Reserve)
                            </span>
                          )}
                          {routeProfileAssessment.batteryEstimate.status === 'charge_needed' && (
                            <span className="badge battery-pill--charge" style={{ marginLeft: 6, fontSize: '0.68rem' }}>
                              Ladestopp ~{routeProfileAssessment.batteryEstimate.chargeMinutesNeeded} Min. @ {personalProfile.chargerAmps} A
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {routeProfileAssessment.batteryEstimate?.recommendedLowerAssist && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--pine-700)', fontWeight: 600 }}>
                        Smart-Tipp: Stufe „
                        {routeProfileAssessment.batteryEstimate.recommendedLowerAssist.assistLabel}“
                        reicht ohne Ladestopp (Rest ca.{' '}
                        {routeProfileAssessment.batteryEstimate.recommendedLowerAssist.endSocPct} %)
                      </span>
                      <button
                        type="button"
                        className="preset-chip"
                        onClick={() =>
                          handleApplyAssistMode(
                            routeProfileAssessment.batteryEstimate!.recommendedLowerAssist!.assistMode
                          )
                        }
                      >
                        Wechseln
                      </button>
                    </div>
                  )}
                </div>
              )}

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
                  const fromLabel = leg.fromLabelOverride || fromNode?.name || leg.fromNodeId;
                  const toLabel = leg.toLabelOverride || toNode?.name || leg.toNodeId;
                  const modeMeta = MODE_META[leg.mode];

                  return (
                    <div
                      key={`${leg.edgeId}-${idx}`}
                      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                    >
                      {leg.transferBefore && (() => {
                        const transfer = leg.transferBefore;
                        const transferKey = `${leg.edgeId}-${idx}-${transfer.hubId}`;
                        const isExpanded = Boolean(expandedTransfers[transferKey]);
                        const primaryStats = getTransferPrimaryStatus(transfer);
                        const transferNode = nodeMap.get(transfer.hubId);
                        return (
                          <div
                            className={`transfer-card${
                              transfer.elevatorStatus === 'caution'
                                ? ' transfer-card--caution'
                                : ''
                            }`}
                          >
                            <div className="transfer-header">
                              <span>Umstieg in {transfer.hubName}</span>
                              <button
                                type="button"
                                className="transfer-details-toggle"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  setExpandedTransfers((prev) => ({
                                    ...prev,
                                    [transferKey]: !prev[transferKey],
                                  }))
                                }
                              >
                                <span>{isExpanded ? 'Weniger' : 'Details'}</span>
                                {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                              </button>
                            </div>

                            <div className="transfer-primary-grid" aria-label="3 Kerninfos zum Umstieg">
                              {primaryStats.map((stat) => (
                                <div
                                  key={stat.key}
                                  className={`transfer-stat transfer-stat--${stat.tone}`}
                                >
                                  <span className="transfer-stat-label">
                                    {stat.key === 'transfer' ? (
                                      <Clock size={12} aria-hidden="true" />
                                    ) : stat.key === 'bike' ? (
                                      <Bike size={12} aria-hidden="true" />
                                    ) : (
                                      <Accessibility size={12} aria-hidden="true" />
                                    )}
                                    <span>{stat.label}</span>
                                  </span>
                                  <strong className="transfer-stat-value">
                                    {stat.value}
                                    {stat.tone === 'ok' ? (
                                      <CheckCircle2 size={12} color="var(--trail-700)" aria-hidden="true" />
                                    ) : stat.tone === 'warn' ? (
                                      <AlertCircle size={12} color="var(--bus-700)" aria-hidden="true" />
                                    ) : stat.tone === 'danger' ? (
                                      <AlertCircle size={12} color="var(--danger-700)" aria-hidden="true" />
                                    ) : null}
                                  </strong>
                                </div>
                              ))}
                            </div>

                            {isExpanded && (
                              <div className="transfer-expanded-body">
                                <p style={{ margin: 0, color: 'var(--ink-secondary)', lineHeight: 1.42 }}>
                                  {transfer.elevatorNotes}
                                </p>
                                {transferNode && (
                                  <button
                                    type="button"
                                    className="transfer-hub-link"
                                    onClick={() => {
                                      setInspectedNode(transferNode);
                                      setMobileSheetSnap('peek');
                                    }}
                                  >
                                    Bahnhof auf Karte &amp; alle Infos öffnen
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {leg.stayOnBoardFromPrevious && (
                        <div
                          style={{
                            fontSize: '0.74rem',
                            color: 'var(--pine-700)',
                            fontWeight: 600,
                            paddingLeft: 66,
                          }}
                        >
                          {leg.mode === 'bike' || leg.mode === 'walk'
                            ? `↳ Direkte Weiterfahrt über ${fromNode?.short_name || fromLabel}`
                            : `↳ Durchgehende Verbindung – sitzen bleiben in ${
                                fromNode?.short_name || fromLabel
                              }`}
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
                            onClick={() => {
                              if (fromNode) {
                                setInspectedNode(fromNode);
                              } else if (idx === 0) {
                                setInspectedNode(endpointToInspectableNode(fromEndpoint));
                              }
                            }}
                          >
                            {fromLabel}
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
                            {leg.osmEnriched && <span className="badge badge--walk">Radroute</span>}
                            {leg.liveTransit && <span className="badge badge--rail">Live-ÖPNV</span>}
                          </div>

                          <div className="leg-note">
                            <strong>Rad &amp; Zugang:</strong> {leg.bikeCarriage.cost}.{' '}
                            {leg.bikeCarriage.notes}
                          </div>

                          {leg.mode === 'bike' && leg.geometry.length >= 2 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                <button
                                  type="button"
                                  className="preset-chip"
                                  onClick={() => exportSingleBikeLegGpx(leg, nodeMap, 'share')}
                                  title="Nur diese Rad-Etappe (ohne Zug) als reine .gpx-Datei über das Teilen-Menü senden"
                                >
                                  <Share2 size={11} /> GPX teilen
                                </button>
                                <button
                                  type="button"
                                  className="preset-chip"
                                  onClick={() => downloadSingleBikeLegGpx(leg, nodeMap)}
                                  title="Rad-Etappe als .gpx-Datei lokal sichern (z. B. in iOS Dateien → OsmAnd öffnen)"
                                >
                                  <Download size={11} /> In Dateien sichern
                                </button>
                                <a
                                  className="preset-chip"
                                  href={getOsmAndDirectUrl(
                                    leg.geometry[leg.geometry.length - 1][1],
                                    leg.geometry[leg.geometry.length - 1][0],
                                    toLabel,
                                    'navigate'
                                  )}
                                  style={{ textDecoration: 'none' }}
                                  title="Öffnet OsmAnd Maps direkt am Etappenziel (separat vom GPX-Export)"
                                >
                                  <ExternalLink size={11} /> Ziel in OsmAnd
                                </a>
                              </div>
                              <p className="gpx-ios-hint gpx-ios-hint--muted">
                                Falls OsmAnd nicht im Share-Menü liegt: „In Dateien sichern“ → in OsmAnd öffnen.
                              </p>
                            </div>
                          )}

                          {leg.bookingProvider !== 'none' && (() => {
                            const handoff = perLegHandoffByIdx.get(idx);
                            if (!handoff) return null;
                            const legCopyKey = `${activeRoute.id}:${idx}`;
                            const isLegCopied = copiedLegKey === legCopyKey;
                            return (
                              <div className="leg-handoff-row" aria-label={`Buchung & Übergabe Etappe ${idx + 1}`}>
                                {handoff.links.map((link) => (
                                  <a
                                    key={`${legCopyKey}-${link.label}`}
                                    className="preset-chip leg-handoff-link"
                                    href={link.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={link.scope}
                                  >
                                    <ExternalLink size={11} aria-hidden="true" /> {link.label}
                                  </a>
                                ))}
                                <button
                                  type="button"
                                  className={`preset-chip${handoff.preferCopyOverDeepLink ? ' preset-chip--active' : ''}`}
                                  onClick={() => handleCopyLegText(legCopyKey, handoff.copyText)}
                                  title={handoff.copyText}
                                >
                                  {isLegCopied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}{' '}
                                  {isLegCopied ? 'Kopiert' : handoff.copyTargetLabel}
                                </button>
                              </div>
                            );
                          })()}

                          <button
                            type="button"
                            className="leg-station-btn"
                            onClick={() => {
                              if (toNode) {
                                setInspectedNode(toNode);
                              } else if (idx === activeRoute.legs.length - 1) {
                                setInspectedNode(endpointToInspectableNode(toEndpoint));
                              }
                            }}
                          >
                            {toLabel}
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
                  onApplyDepartureTime={(hhmm) => handleChangeDepartureTime(hhmm)}
                />
              )}

              {/* Primary User Actions */}
              <div className="action-row">
                <button
                  id="btn-start-journey-mode"
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setShowJourneyMode(true)}
                >
                  <Navigation size={15} /> Live
                </button>
                {activeRoute.bikeDistanceKm > 0 ? (
                  <button
                    id="btn-share-osmand-bike-gpx"
                    type="button"
                    className="btn"
                    onClick={() => exportBikeOnlyGpx(activeRoute, nodeMap, 'share')}
                    title="Rad-Etappe(n) als GPX an OsmAnd Plus oder deine Navi-App teilen"
                  >
                    <Share2 size={14} /> Rad-GPX teilen
                  </button>
                ) : (
                  <button
                    id="btn-export-ics"
                    type="button"
                    className="btn"
                    onClick={() => downloadRouteIcs(activeRoute, nodeMap, travelDate)}
                  >
                    <CalendarPlus size={14} /> Kalender (.ics)
                  </button>
                )}
              </div>

              {/* Subtle Collapsible Secondary Route Options */}
              <div className="route-more-wrap">
                <button
                  id="btn-toggle-more-route-options"
                  type="button"
                  className="route-more-toggle"
                  aria-expanded={showMoreRouteOptions}
                  onClick={() => setShowMoreRouteOptions((v) => !v)}
                >
                  <span>Weitere Optionen (Export &amp; Hinweis)</span>
                  {showMoreRouteOptions ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>

                {showMoreRouteOptions && (
                  <div className="route-more-drawer">
                    {activeRoute.bikeDistanceKm > 0 && (
                      <div className="action-row">
                        <a
                          id="btn-open-osmand-direct"
                          className="btn"
                          href={getOsmAndDirectUrl(
                            toEndpoint.coordinates[1],
                            toEndpoint.coordinates[0],
                            toEndpoint.name,
                            'navigate'
                          )}
                          title="Öffnet OsmAnd Maps direkt für die Navigation zum Ziel"
                        >
                          <ExternalLink size={14} /> Ziel in OsmAnd
                        </a>
                        <button
                          id="btn-export-ics"
                          type="button"
                          className="btn"
                          onClick={() => downloadRouteIcs(activeRoute, nodeMap, travelDate)}
                        >
                          <CalendarPlus size={14} /> Kalender (.ics)
                        </button>
                      </div>
                    )}

                    <div className="action-row">
                      <button
                        id="btn-export-gpx"
                        type="button"
                        className="btn"
                        onClick={() => downloadRouteGpx(activeRoute, nodeMap)}
                      >
                        <Download size={14} /> Gesamt-GPX
                      </button>
                      <button
                        id="btn-export-trip-json"
                        type="button"
                        className="btn"
                        onClick={() =>
                          downloadModumTripJson(activeRoute, nodeMap, travelDate, personalProfile)
                        }
                        title="Kompaktes modum-trip.json Austauschformat (inkl. Etappen, Radpolitik, Puffer & GPX-Referenz)"
                      >
                        <FileJson size={14} /> modum-trip.json
                      </button>
                    </div>

                    <div className="action-row">
                      <button
                        id="btn-copy-share-hash"
                        type="button"
                        className="btn"
                        onClick={handleCopyShareLink}
                        title="Teilbaren Gruppen-Link ohne Server (URL-Fragment #Hash) kopieren"
                      >
                        {shareLinkCopied ? <Check size={14} /> : <Link2 size={14} />}
                        {shareLinkCopied ? 'Link kopiert ✓' : 'Gruppen-Link'}
                      </button>
                      <button
                        id="btn-import-trip-file"
                        type="button"
                        className="btn"
                        onClick={() => fileInputRef.current?.click()}
                        title="Bestehende GPX-, ICS- oder modum-trip.json-Datei importieren"
                      >
                        <Upload size={14} /> Import (.gpx/.ics)
                      </button>
                    </div>

                    <button
                      id="btn-save-private-route"
                      type="button"
                      className="btn btn--full"
                      onClick={() => setShowAccountModal(true)}
                      title="Route privat in deinem optionalen Account speichern (kein Login-Zwang)"
                    >
                      <Cloud size={14} /> {authUser ? 'Route privat speichern' : 'Konto: Privat speichern'}
                    </button>

                    <button
                      id="btn-comment-destination"
                      type="button"
                      className="btn btn--full"
                      onClick={() => {
                        const target =
                          nodeMap.get(toEndpoint.id) || endpointToInspectableNode(toEndpoint);
                        setInspectedNode(target);
                        setMobileView('map');
                      }}
                    >
                      <MessageSquarePlus size={14} /> Hinweis geben
                    </button>

                    {(hasUnenrichedBikeLegs || activeRoute.bikeDistanceKm > 0) && (
                      <button
                        id="btn-enrich-osm"
                        type="button"
                        className="btn btn--full"
                        disabled={osmLoading}
                        onClick={handleEnrichBikeLegsWithOsm}
                      >
                        <RefreshCw size={14} />
                        {osmLoading
                          ? `Berechne Radstrecke (${BIKE_ROUTING_PROFILES[bikeRoutingProfile].shortLabel}) …`
                          : `Radstrecke neu berechnen (${BIKE_ROUTING_PROFILES[bikeRoutingProfile].shortLabel})`}
                      </button>
                    )}

                    {activeRoute.bikeDistanceKm > 0 && (
                      <>
                        <button
                          id="btn-download-bike-gpx"
                          type="button"
                          className="btn btn--full"
                          onClick={() => downloadBikeOnlyGpx(activeRoute, nodeMap)}
                        >
                          <Download size={14} /> Rad-GPX in Dateien sichern
                        </button>
                        <p className="gpx-ios-hint gpx-ios-hint--muted">
                          Falls OsmAnd nicht im Share-Menü liegt: „In Dateien sichern“ → in OsmAnd öffnen.
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Booking Deep-Links */}
              {bookingLinks.length > 0 && (
                <div>
                  <div className="booking-header">
                    <div className="field-label">Direkt zu Fahrplan &amp; Ticket</div>
                    <button
                      id="btn-copy-booking"
                      type="button"
                      className="booking-copy-btn"
                      onClick={handleCopyBookingText}
                      title="Start, Ziel, Datum und Uhrzeit kopieren – zum Einfügen in Apps ohne Direktlink"
                    >
                      {bookingCopied ? <Check size={14} /> : <Copy size={14} />}
                      {bookingCopied ? 'Kopiert ✓' : 'Verbindung kopieren'}
                    </button>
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
                          <strong>
                            {link.label}
                            {link.prefilled && (
                              <span className="prefilled-pill">Vorausgefüllt</span>
                            )}
                          </strong>
                          <span className="deeplink-scope">{link.scope}</span>
                        </div>
                        <ExternalLink size={14} color="var(--rail-700)" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Context-Sensitive Non-Blocking 1-Click Feedback (silent during active transfers) */}
              {feedbackPrompt && !feedbackPrompt.silent && (
                <ContextFeedbackCard
                  prompt={feedbackPrompt}
                  onSubmitFeedback={handleAddComment}
                />
              )}
            </section>
          )}
            </>
          )}
        </div>

        <footer className="legal-footer" aria-label="Rechtliche Hinweise">
          <div className="legal-footer-links">
            <button
              type="button"
              className="legal-footer-link"
              onClick={() => setLegalModalTab('disclaimer')}
            >
              Haftung
            </button>
            <span>·</span>
            <button
              type="button"
              className="legal-footer-link"
              onClick={() => setLegalModalTab('privacy')}
            >
              Datenschutz
            </button>
            <span>·</span>
            <button
              type="button"
              className="legal-footer-link"
              onClick={() => setLegalModalTab('rules')}
            >
              Regeln
            </button>
            <span>·</span>
            <button
              type="button"
              className="legal-footer-link"
              onClick={() => setLegalModalTab('imprint')}
            >
              Impressum
            </button>
          </div>
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="legal-footer-link"
            title="OpenStreetMap-Mitwirkende (ODbL)"
          >
            © OSM
          </a>
        </footer>
      </aside>

      <MapView
        graph={graph}
        customDestinationNodes={customDestinationNodes}
        commentCountsByTarget={commentCountsByTarget}
        activeRoute={activeRoute}
        bikeInfraPoints={activeBikeInfraPoints}
        activeWeekendTour={activeWeekendTour}
        selectedSequenceId={selectedSequenceId}
        fromEndpoint={fromEndpoint}
        toEndpoint={toEndpoint}
        viaStops={viaStops}
        selectedNodeId={inspectedNode?.id || null}
        focusRequest={mapFocusRequest}
        showKnowledgeOverlay={showKnowledgeOverlay}
        isModalOpen={
          showProfileModal ||
          showQuickTripsModal ||
          showViaModal ||
          showJourneyMode ||
          showAccountModal ||
          showAdminCatalogModal ||
          legalModalTab !== null
        }
        mapPickMode={mapPickMode}
        sequencePickLabel={
          coordPickTarget === 'admin-catalog'
            ? 'Katalog-Koordinate (Admin)'
            : coordPickTarget === 'private-place'
              ? 'Privater Ort'
              : sequencePickTarget
                ? sequencePickTarget.field === 'from'
                  ? 'Etappenstart / Abfahrt'
                  : sequencePickTarget.field === 'to'
                    ? 'Etappenziel / Ankunft'
                    : 'Unterkunft-Standort'
                : null
        }
        onCancelMapPick={() => {
          setMapPickMode(null);
          setSequencePickTarget(null);
          setCoordPickTarget(null);
        }}
        mapMenu={{
          isSignedIn: Boolean(authUser),
          isAdmin: isAdminUser(authUser),
          profileShortLabel: VEHICLE_SPECS[personalProfile.vehicleType].shortLabel,
          privateRoutesCount: privateRoutes.length,
          privatePlacesCount: privatePlaces.length,
          quickTripsCount: quickTrips.length,
          onOpenAccount: () => setShowAccountModal(true),
          onOpenAdminCatalog: () => setShowAdminCatalogModal(true),
          onOpenProfile: () => setShowProfileModal(true),
          onOpenQuickTrips: () => setShowQuickTripsModal(true),
          onImportFile: () => fileInputRef.current?.click(),
          onGiveHint: () => {
            const target =
              nodeMap.get(toEndpoint.id) || endpointToInspectableNode(toEndpoint);
            setInspectedNode(target);
            setMobileView('map');
          },
          onOpenLegal: (tab) => setLegalModalTab(tab),
        }}
        onToggleKnowledgeOverlay={() => setShowKnowledgeOverlay((v) => !v)}
        onOverrideRouteSegment={(leg, _legIndex, targetMode) => {
          const coords = leg.geometry;
          if (!coords || coords.length < 2) return;
          const startCoord = coords[0];
          const endCoord = coords[coords.length - 1];

          const approxDistKm = (a: [number, number], b: [number, number]) => {
            const R = 6371;
            const dLat = ((b[1] - a[1]) * Math.PI) / 180;
            const dLng = ((b[0] - a[0]) * Math.PI) / 180;
            const s1 = Math.sin(dLat / 2);
            const s2 = Math.sin(dLng / 2);
            const h =
              s1 * s1 +
              Math.cos((a[1] * Math.PI) / 180) *
                Math.cos((b[1] * Math.PI) / 180) *
                s2 *
                s2;
            return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
          };

          const makeEp = (
            nodeId: string,
            labelOverride: string | undefined,
            coord: [number, number],
            tag: string
          ): RouteEndpoint => {
            const known = nodeMap.get(nodeId);
            if (known) return nodeToEndpoint(known);
            const name = (labelOverride || nodeId || tag).trim();
            return {
              kind: 'custom',
              id: `seg-${tag}-${coord[0].toFixed(4)}-${coord[1].toFixed(4)}`,
              name,
              shortName: name.split(',')[0].slice(0, 26),
              subtitle: 'Streckenpunkt aus Karte',
              country: inferCountryFromCoords(coord[0], coord[1]),
              coordinates: coord,
            };
          };

          const nearStart = approxDistKm(startCoord, fromEndpoint.coordinates) < 0.8;
          const nearEnd = approxDistKm(endCoord, toEndpoint.coordinates) < 0.8;
          const segStartEp = makeEp(leg.fromNodeId, leg.fromLabelOverride, startCoord, 'start');
          const segEndEp = makeEp(leg.toNodeId, leg.toLabelOverride, endCoord, 'end');

          if (targetMode === 'bike' && profile === 'walk') {
            setProfile('bike');
          }

          if (nearStart && nearEnd) {
            setViaStops([]);
            setViaFinalMode(targetMode);
          } else if (nearStart) {
            setViaStops([
              { id: `via-${Date.now()}-end`, endpoint: segEndEp, incomingMode: targetMode },
            ]);
            setViaFinalMode('auto');
          } else if (nearEnd) {
            setViaStops([
              { id: `via-${Date.now()}-start`, endpoint: segStartEp, incomingMode: 'auto' },
            ]);
            setViaFinalMode(targetMode);
          } else {
            setViaStops([
              { id: `via-${Date.now()}-start`, endpoint: segStartEp, incomingMode: 'auto' },
              { id: `via-${Date.now()}-end`, endpoint: segEndEp, incomingMode: targetMode },
            ]);
            setViaFinalMode('auto');
          }

          setActiveWeekendTourId(null);
          setSelectedSequenceId(null);
          setMobileSheetSnap('peek');
        }}
        onSelectSequence={(seqId) => {
          setSelectedSequenceId(seqId);
          setSequencePickTarget(null);
          if (seqId) setMobileView('planner');
        }}
        onShareSequenceGpx={(seq) => {
          if (activeWeekendTour) {
            downloadSequenceGpx(activeWeekendTour, seq);
          }
        }}
        onSetStartNode={(node) => {
          setFromEndpoint(nodeToEndpoint(node));
          setInspectedNode(null);
          setActiveWeekendTourId(null);
          setSelectedSequenceId(null);
          setShowKnowledgeOverlay(false);
          setSidebarTab('planner');
          setMobileView('planner');
        }}
        onSetEndNode={(node) => {
          if (node.type === 'event') {
            handlePlanEventArrival(node);
            return;
          }
          setToEndpoint(nodeToEndpoint(node));
          setInspectedNode(null);
          setActiveWeekendTourId(null);
          setSelectedSequenceId(null);
          setShowKnowledgeOverlay(false);
          setSidebarTab('planner');
          setMobileView('planner');
        }}
        onSelectNode={(node) => {
          if (sequencePickTarget && activeWeekendTour) {
            const seqs = ensureTourSequences(activeWeekendTour);
            const nextSeqs = seqs.map((seq) => {
              if (seq.id !== sequencePickTarget.sequenceId) return seq;
              if (sequencePickTarget.field === 'from') {
                return {
                  ...seq,
                  from_name: node.name,
                  from_coordinates: node.coordinates,
                  from_node_id: node.id,
                  osm_enriched: false,
                  geometry:
                    seq.kind === 'bike_stage' && seq.to_coordinates
                      ? [node.coordinates, seq.to_coordinates]
                      : seq.geometry,
                };
              }
              if (sequencePickTarget.field === 'to') {
                return {
                  ...seq,
                  to_name: node.name,
                  to_coordinates: node.coordinates,
                  to_node_id: node.id,
                  osm_enriched: false,
                  geometry:
                    seq.kind === 'bike_stage' && seq.from_coordinates
                      ? [seq.from_coordinates, node.coordinates]
                      : seq.geometry,
                };
              }
              return {
                ...seq,
                location_name: node.name,
                location_coordinates: node.coordinates,
              };
            });
            handleUpdateWeekendTour({ ...activeWeekendTour, sequences: nextSeqs });
            setSequencePickTarget(null);
            setMobileView('planner');
            return;
          }
          if (mapPickMode === 'start') {
            setFromEndpoint(nodeToEndpoint(node));
            setMapPickMode(null);
            setActiveWeekendTourId(null);
            setSelectedSequenceId(null);
            setSidebarTab('planner');
            setMobileView('planner');
            return;
          }
          if (mapPickMode === 'end') {
            setToEndpoint(nodeToEndpoint(node));
            setMapPickMode(null);
            setActiveWeekendTourId(null);
            setSelectedSequenceId(null);
            setSidebarTab('planner');
            setMobileView('planner');
            return;
          }
          if (mapPickMode === 'via') {
            const viaEp = nodeToEndpoint(node);
            setViaStops((prev) =>
              prev.some((v) => v.endpoint.id === viaEp.id)
                ? prev
                : [
                    ...prev,
                    {
                      id: `via-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      endpoint: viaEp,
                      incomingMode: 'auto',
                    },
                  ]
            );
            setMapPickMode(null);
            setActiveWeekendTourId(null);
            setSelectedSequenceId(null);
            setSidebarTab('planner');
            setMobileView('planner');
            setShowViaModal(true);
            return;
          }
          setInspectedNode(node);
        }}
        onMapClickLocation={handleMapClickLocation}
      />

      {inspectedNode && (
        <HubInspector
          node={inspectedNode}
          comments={inspectedComments}
          linkedEvents={linkedByHub.get(inspectedNode.id)?.events || []}
          linkedAccommodations={linkedByHub.get(inspectedNode.id)?.accommodations || []}
          onSelectNode={(target) => setInspectedNode(target)}
          onClose={() => setInspectedNode(null)}
          onSetStart={(node) => {
            setFromEndpoint(nodeToEndpoint(node));
            setInspectedNode(null);
            setActiveWeekendTourId(null);
            setSelectedSequenceId(null);
            setSidebarTab('planner');
            setMobileView('planner');
          }}
          onSetEnd={(node) => {
            if (node.type === 'event') {
              handlePlanEventArrival(node);
              return;
            }
            setToEndpoint(nodeToEndpoint(node));
            setInspectedNode(null);
            setActiveWeekendTourId(null);
            setSelectedSequenceId(null);
            setSidebarTab('planner');
            setMobileView('planner');
          }}
          onAddComment={handleAddComment}
          onDeleteComment={handleDeleteComment}
          onOpenLegalRules={() => setLegalModalTab('rules')}
        />
      )}

      {showJourneyMode && activeRoute && (
        <ModalPortal onClose={() => setShowJourneyMode(false)}>
          <JourneyModeModal
            route={activeRoute}
            nodeMap={nodeMap}
            personalProfile={personalProfile}
            travelProfile={profile}
            travelDate={travelDate}
            resolvedStations={resolvedStations}
            snapshotSavedAt={lastSnapshot?.savedAt ?? null}
            onClose={() => setShowJourneyMode(false)}
            onAddComment={handleAddComment}
            onFocusMapTarget={(target) => {
              setShowJourneyMode(false);
              handleMinimizeSheetToMap(target);
            }}
            onTriggerPlanBNextConnection={(nextDepartTime, hubName) => {
              handleChangeDepartureTime(nextDepartTime);
              setImportedRouteOverride(null);
              setImportNotice({
                kind: 'info',
                text: `Plan B aktiv: Abfahrt auf ${nextDepartTime} Uhr verschoben (nächster Anschluss ab ${hubName}).`,
              });
            }}
            onTriggerPlanBEarlierExit={(hub) => {
              const hubEp: RouteEndpoint = {
                kind: nodeMap.has(hub.hubId) && (nodeMap.get(hub.hubId)!.type === 'hub' || nodeMap.get(hub.hubId)!.type === 'region') ? 'node' : 'custom',
                id: hub.hubId,
                name: hub.hubName,
                shortName: hub.hubName,
                subtitle: 'Plan B: Früherer Ausstieg',
                country: inferCountryFromCoords(hub.coordinates[0], hub.coordinates[1]),
                coordinates: hub.coordinates,
                nodeId: nodeMap.has(hub.hubId) ? hub.hubId : undefined,
              };
              setProfile('bike');
              setViaStops([
                {
                  id: `plan-b-exit-${Date.now()}`,
                  endpoint: hubEp,
                  incomingMode: 'transit',
                },
              ]);
              setViaFinalMode('bike');
              setImportedRouteOverride(null);
              setImportNotice({
                kind: 'info',
                text: `Plan B aktiv: Früherer Ausstieg in ${hub.hubName}, Reststrecke per Rad.`,
              });
            }}
          />
        </ModalPortal>
      )}

      {showProfileModal && (
        <ModalPortal onClose={() => setShowProfileModal(false)}>
          <PersonalProfileModal
            profile={personalProfile}
            favoritePlaces={favoritePlaces}
            currentFrom={fromEndpoint}
            currentTo={toEndpoint}
            isSignedIn={Boolean(authUser)}
            profileSyncState={profileSyncState}
            onChange={handleUpdatePersonalProfile}
            onResetToDefault={() => handleUpdatePersonalProfile(getDefaultPersonalProfile())}
            onOpenAccount={() => {
              setShowProfileModal(false);
              setShowAccountModal(true);
            }}
            onAddFavoritePlace={handleAddFavoritePlace}
            onRemoveFavoritePlace={handleRemoveFavoritePlace}
            onBuildBackup={handleGetProfileBackup}
            onImportBackup={handleImportProfileBundle}
            onClose={() => setShowProfileModal(false)}
          />
        </ModalPortal>
      )}

      {showQuickTripsModal && (
        <ModalPortal onClose={() => setShowQuickTripsModal(false)}>
          <QuickTripsModal
            trips={quickTrips}
            currentFrom={fromEndpoint}
            currentTo={toEndpoint}
            currentProfile={profile}
            graphNodes={graph.nodes}
            customNodes={customDestinationNodes}
            onSelectTrip={(trip) => {
              setFromEndpoint(trip.from);
              setToEndpoint(trip.to);
              setProfile(trip.profile);
              setViaStops([]);
              setViaFinalMode('auto');
              setActiveWeekendTourId(null);
              setSelectedSequenceId(null);
            }}
            onSaveTrips={handleSaveQuickTrips}
            onResetDefaults={handleResetQuickTrips}
            onClose={() => setShowQuickTripsModal(false)}
          />
        </ModalPortal>
      )}

      {showAddEvent && (
        <ModalPortal onClose={() => setShowAddEvent(false)}>
          <AddEventModal
            graphNodes={graph.nodes}
            customNodes={customDestinationNodes}
            existingCustomEvents={customEvents}
            onSave={(events) => setCustomEvents(addCustomEvents(events))}
            onClose={() => setShowAddEvent(false)}
          />
        </ModalPortal>
      )}

      {showViaModal && (
        <ModalPortal onClose={() => setShowViaModal(false)}>
          <ViaStopsModal
            fromEndpoint={fromEndpoint}
            toEndpoint={toEndpoint}
            viaStops={viaStops}
            finalMode={viaFinalMode}
            graphNodes={graph.nodes}
            customNodes={customDestinationNodes}
            onApply={(nextVias, nextFinalMode) => {
              setViaStops(nextVias);
              setViaFinalMode(nextFinalMode);
              setActiveWeekendTourId(null);
              setSelectedSequenceId(null);
            }}
            onStartMapPickVia={() => {
              setMapPickMode('via');
              setMobileView('map');
            }}
            onClose={() => setShowViaModal(false)}
          />
        </ModalPortal>
      )}

      {showAccountModal && (
        <ModalPortal onClose={() => setShowAccountModal(false)}>
          <AccountModal
            user={authUser}
            personalProfile={personalProfile}
            activeRoute={activeRoute}
            nodeMap={nodeMap}
            travelDate={travelDate}
            privateRoutes={privateRoutes}
            privatePlaces={privatePlaces}
            localUserPlaces={userCatalogEntries}
            categories={catalogCategories}
            pickedCoords={pickedPrivateCoords}
            onClearPickedCoords={() => setPickedPrivateCoords(null)}
            onRequestMapPick={() => {
              setShowAccountModal(false);
              setCoordPickTarget('private-place');
              setMobileView('map');
            }}
            onSavePrivateRoute={async (route) => {
              if (!authUser) return;
              await savePrivateRoute(authUser.uid, route);
            }}
            onDeletePrivateRoute={async (routeId) => {
              if (!authUser) return;
              await deletePrivateRoute(authUser.uid, routeId);
            }}
            onLoadPrivateRoute={(savedRoute) => {
              const parsed = parseModumTripJson(savedRoute.tripJson);
              if (!parsed.ok) {
                setImportNotice({ kind: 'warning', text: parsed.error });
                return;
              }
              setIsNowMode(false);
              setTravelDate(parsed.travelDate);
              setDepartureTime(savedRoute.departTime);
              setImportedRouteOverride({
                route: parsed.route,
                sourceLabel: `Privat: ${savedRoute.label}`,
              });
              setImportNotice({
                kind: 'info',
                text: `Private Route „${savedRoute.label}“ in den Planer geladen.`,
              });
              setSidebarTab('planner');
              setShowAccountModal(false);
            }}
            onSavePrivatePlace={async (entry) => {
              if (!authUser) return;
              await savePrivatePlace(authUser.uid, entry);
            }}
            onDeletePrivatePlace={async (placeId) => {
              if (!authUser) return;
              await deletePrivatePlace(authUser.uid, placeId);
            }}
            onSyncProfileToCloud={async () => {
              if (!authUser) return;
              await saveCloudProfile(authUser.uid, personalProfile);
            }}
            onDeleteAllCloudData={async () => {
              if (!authUser) return;
              await deleteAllUserCloudData(authUser.uid);
              setPrivateRoutes([]);
              setPrivatePlaces([]);
            }}
            onOpenAdminCatalog={() => {
              setShowAccountModal(false);
              setShowAdminCatalogModal(true);
            }}
            onOpenPrivacyDocs={() => {
              setShowAccountModal(false);
              setLegalModalTab('privacy');
            }}
            onConsentChanged={(accepted) => setCloudConsentState(accepted)}
            onClose={() => setShowAccountModal(false)}
          />
        </ModalPortal>
      )}

      {showAdminCatalogModal && isAdminUser(authUser) && authUser && (
        <ModalPortal onClose={() => setShowAdminCatalogModal(false)}>
          <AdminCatalogModal
            liveItems={liveCatalogEntries}
            staticItems={curatedCatalogEntries}
            categories={catalogCategories}
            pickedCoords={pickedAdminCoords}
            onClearPickedCoords={() => setPickedAdminCoords(null)}
            onRequestMapPick={() => {
              setShowAdminCatalogModal(false);
              setCoordPickTarget('admin-catalog');
              setMobileView('map');
            }}
            onSaveItem={async (entry) => {
              await upsertCatalogItem(entry, authUser.uid);
            }}
            onDeleteItem={async (itemId) => {
              await deleteCatalogItem(itemId);
            }}
            onSaveCategory={async (cat) => {
              await upsertCatalogCategory(cat, authUser.uid);
            }}
            onDeleteCategory={async (categoryId) => {
              await deleteCatalogCategory(categoryId);
            }}
            onSeedFromStatic={async () => {
              const existingIds = new Set(liveCatalogEntries.map((i) => i.id));
              return seedCatalogFromStatic(curatedCatalogEntries, authUser.uid, existingIds);
            }}
            onClose={() => setShowAdminCatalogModal(false)}
          />
        </ModalPortal>
      )}

      {legalModalTab && (
        <ModalPortal onClose={() => setLegalModalTab(null)}>
          <LegalModal
            initialTab={legalModalTab}
            onClose={() => setLegalModalTab(null)}
            onClearLocalData={handleClearLocalData}
            schemaVersion={graph.schema_version}
          />
        </ModalPortal>
      )}
    </div>
  );
}
