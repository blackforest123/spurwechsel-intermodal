export type CountryCode = 'DE' | 'FR' | 'CH' | 'AT' | 'IT';

export type TransportMode = 'rail' | 'sbahn' | 'bus' | 'tram' | 'bike' | 'walk';

export type NodeType = 'hub' | 'region' | 'poi' | 'accommodation' | 'event' | 'custom_destination';

export type ElevatorStatus = 'step_free' | 'ramp_only' | 'operational' | 'caution';

export type TravelProfile = 'bike' | 'walk' | 'accessible';

export type RoutePreference = 'balanced' | 'fastest' | 'scenic_bike';

export type CommentCategory = 'accessibility' | 'bike' | 'transfer' | 'tip';

export interface KnowledgeNode {
  id: string;
  type: NodeType;
  is_core_hub: boolean;
  name: string;
  short_name: string;
  region_label: string;
  country: CountryCode;
  coordinates: [number, number]; // [lng, lat]
  elevation_m: number;
  db_ibnr?: string;
  db_name?: string;
  sbb_id?: string;
  available_modes: TransportMode[];
  platforms?: number;
  accessibility_notes: string;
  elevator_status: ElevatorStatus;
  elevator_notes: string;
  bike_transfer_rating: number; // 1.0 - 5.0
  recommended_transfer_min: Record<TravelProfile, number>;
  bike_infrastructure: string[];
  community_notes: string[];
  last_verified_at: string;
  event_date?: string;
  event_date_label?: string;
  event_url?: string;
  event_category?: string;
  /** Optional link to the nearest rail backbone hub ID (used by slim event/stay records) */
  nearest_hub_id?: string;
  placeholders: {
    community_feedback_count: number;
    linked_accommodations: string[];
    linked_events: string[];
  };
}

export interface WeekendTourDay {
  day_label: 'Freitag' | 'Samstag' | 'Sonntag';
  stage_title: string;
  train_summary?: string;
  bike_duration_h: number;
  distance_km: number;
  elevation_gain_m: number;
  overnight?: {
    name: string;
    type: 'Hütte / Refuge' | 'Camping' | 'Gîte / Gasthof' | 'Heimreise';
    notes: string;
  };
  waypoint: [number, number]; // [lng, lat]
}

export type SequenceKind = 'transit' | 'bike_stage' | 'overnight';
export type SequenceStatus = 'planned' | 'requested' | 'booked' | 'verified';
export type BikeSurfaceProfile = 'trekking' | 'gravel' | 'fastbike' | 'safety';

export interface TourSequence {
  id: string;
  order: number;
  day_label: 'Freitag' | 'Samstag' | 'Sonntag';
  kind: SequenceKind;
  title: string;
  status: SequenceStatus;
  summary: string;
  notes: string;
  checklist?: string[];
  // Transit or bike endpoints
  from_name?: string;
  from_coordinates?: [number, number];
  from_node_id?: string;
  to_name?: string;
  to_coordinates?: [number, number];
  to_node_id?: string;
  // Overnight point
  location_name?: string;
  location_coordinates?: [number, number];
  // Transit details
  train_duration_h?: number;
  departure_time?: string;
  bike_carriage_note?: string;
  transfer_buffer_min?: number;
  // Bike stage details
  bike_duration_h?: number;
  distance_km?: number;
  elevation_gain_m?: number;
  bike_profile?: BikeSurfaceProfile;
  surface_note?: string;
  bailout_station?: string;
  geometry?: [number, number][];
  osm_enriched?: boolean;
  // Overnight details
  overnight_type?: 'Hütte / Refuge' | 'Camping' | 'Gîte / Gasthof' | 'Hotel / Pension';
  checkin_note?: string;
  bike_storage_note?: string;
  booking_url?: string;
}

export interface WeekendTour {
  id: string;
  title: string;
  region: string;
  countries: Array<CountryCode>;
  bike_type: string;
  difficulty: 'Mittel' | 'Sportlich' | 'Einsteigerfreundlich';
  summary: string;
  rail_tip: string;
  start_date?: string; // optional Friday YYYY-MM-DD
  is_custom?: boolean;
  updated_at?: string;
  start_station: {
    name: string;
    short_name: string;
    country: CountryCode;
    coordinates: [number, number];
    node_id?: string;
  };
  end_station: {
    name: string;
    short_name: string;
    country: CountryCode;
    coordinates: [number, number];
    node_id?: string;
  };
  days: WeekendTourDay[];
  sequences?: TourSequence[];
  geometry: [number, number][];
}

export interface RouteEndpoint {
  kind: 'node' | 'custom';
  id: string;
  name: string;
  shortName: string;
  subtitle: string;
  country: CountryCode;
  coordinates: [number, number]; // [lng, lat]
  nodeId?: string;
}

export type ViaSegmentMode = 'auto' | 'transit' | 'bike';

export interface ViaStop {
  id: string;
  endpoint: RouteEndpoint;
  /** Preferred transport mode to reach this via stop from the preceding waypoint */
  incomingMode: ViaSegmentMode;
}

export interface NodeComment {
  id: string;
  targetId: string;
  targetType: 'hub' | 'region' | 'poi' | 'custom_destination';
  targetName: string;
  targetCoordinates: [number, number];
  targetCountry: CountryCode;
  category: CommentCategory;
  rating?: number; // 1..5 optional
  tags: string[];
  text: string;
  authorLabel: string;
  createdAt: string;
  storage: 'local_prototype';
}

export interface BikeCarriagePolicy {
  allowed: boolean;
  rating: 'excellent' | 'good' | 'caution' | 'restricted';
  cost: string;
  notes: string;
}

export interface KnowledgeEdge {
  id: string;
  from: string;
  to: string;
  bidirectional: boolean;
  mode: Exclude<TransportMode, 'tram'>;
  line_name: string;
  operator: string;
  frequency_min: number;
  duration_min: number;
  distance_km: number;
  elevation_gain_m: number;
  bike_carriage: BikeCarriagePolicy;
  accessibility: string;
  booking_provider: 'db' | 'sbb' | 'sncf' | 'oebb' | 'trenitalia' | 'flix' | 'none';
  geometry: [number, number][]; // [lng, lat][]
}

export interface KnowledgeGraph {
  schema_version: string;
  pilot_region: {
    id: string;
    name: string;
    center: [number, number];
    default_zoom: number;
    bounds: [[number, number], [number, number]];
  };
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  weekend_tours?: WeekendTour[];
}

export interface RouteLeg {
  edgeId: string;
  fromNodeId: string;
  toNodeId: string;
  fromLabelOverride?: string;
  toLabelOverride?: string;
  mode: KnowledgeEdge['mode'];
  lineName: string;
  operator: string;
  durationMin: number;
  distanceKm: number;
  elevationGainM: number;
  departTime: string;
  arriveTime: string;
  bikeCarriage: BikeCarriagePolicy;
  accessibility: string;
  bookingProvider: KnowledgeEdge['booking_provider'];
  geometry: [number, number][];
  osmEnriched?: boolean;
  liveTransit?: boolean;
  stayOnBoardFromPrevious?: boolean;
  transferBefore?: {
    hubId: string;
    hubName: string;
    bufferMin: number;
    elevatorStatus: ElevatorStatus;
    elevatorNotes: string;
    bikeRating: number;
    warning?: string;
  };
}

export interface ComputedRoute {
  id: string;
  label: string;
  subtitle: string;
  legs: RouteLeg[];
  totalDurationMin: number;
  totalDistanceKm: number;
  totalElevationGainM: number;
  transferCount: number;
  bikeDistanceKm: number;
  railDistanceKm: number;
  busDistanceKm: number;
  walkDistanceKm: number;
  departTime: string;
  arriveTime: string;
  co2TripKg: number;
  co2CarKg: number;
  co2SavedKg: number;
  crossBorder: boolean;
  countries: Array<CountryCode>;
  bikeFriendlyScore: 'hoch' | 'mittel' | 'eingeschränkt';
  warnings: string[];
  isFreeRoute?: boolean;
}

export interface LiveDepartureConnection {
  id: string;
  provider: 'sbb-opendata' | 'db-transitous';
  providerLabel: string;
  fromName: string;
  toName: string;
  departTime: string; // "HH:MM"
  arriveTime: string; // "HH:MM"
  durationMin: number;
  transfers: number;
  platform?: string;
  delayMin?: number | null;
  products: string[];
  realTime?: boolean;
}

export type VehicleType =
  | 'folding_handluggage'
  | 'standard_bike'
  | 'ebike'
  | 'compact_cargo_185'
  | 'long_bike_199';

export type FitnessLevel = 'locker' | 'moderat' | 'ballern';
export type AssistLevel = 'eco' | 'tour' | 'sport' | 'sport_plus' | 'boost';
export type BikeSharePreference = 'last_mile' | 'balanced' | 'high';

export interface PersonalProfile {
  vehicleType: VehicleType;
  isElectric: boolean;
  fitnessLevel: FitnessLevel;
  bikeSharePreference: BikeSharePreference;
  humanPowerW: number;
  riderWeightKg: number;
  bikeWeightKg: number;
  luggageWeightKg: number;
  batteryWh: number;
  dualBattery: boolean;
  startSocPct: number;
  reserveSocPct: number;
  assistMode: AssistLevel;
  chargerAmps: number;
  tempC: number;
  updatedAt?: string;
}
