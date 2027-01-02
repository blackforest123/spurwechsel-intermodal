import type { CountryCode } from './graph';

export type CatalogKind = 'event' | 'camp' | 'shelter' | 'hub';

export type BuiltInCatalogCategory =
  | 'brevet'
  | 'gravel'
  | 'mtb'
  | 'postfossil'
  | 'camp_bike'
  | 'alt_place';

/** Category ID slug (`^[a-z0-9][a-z0-9_-]{1,39}$`). Built-in or admin-created via `/catalog_categories`. */
export type CatalogCategory = string;

export interface CatalogCategoryDef {
  id: string;
  label: string;
  builtIn?: boolean;
  updatedAt?: string;
}

export type CatalogSource = 'curated' | 'user';

export type CatalogSeasonality = 'year_round' | 'seasonal' | 'unconfirmed';

/**
 * Versioned catalog entry stored in `public/data/modum-catalog-2027.json` (curated)
 * or `localStorage` (`source: 'user'`).
 *
 * Coordinate order: `coords` is ALWAYS WGS84 `[lat, lon]` (`coordOrder: "lat-lon"`).
 * Note: `KnowledgeNode.coordinates` in `src/types/graph.ts` uses GeoJSON `[lon, lat]`,
 * so `catalogEntryToNode` swaps the tuple when mapping onto the graph.
 */
export interface CatalogEntry {
  id: string;
  kind: CatalogKind;
  category: CatalogCategory;
  country: CountryCode;
  name: string;
  /** WGS84 coordinates in `[lat, lon]` order (swapped to `[lon, lat]` for KnowledgeNode). */
  coords: [number, number];
  railAccess: string;
  bikeNotes: string;
  sourceUrl: string;
  /** ISO calendar date `YYYY-MM-DD`. */
  verifiedAt: string;
  /** Optional ISO calendar date `YYYY-MM-DD`. */
  startDate?: string;
  /** Optional ISO calendar date `YYYY-MM-DD`, must be >= `startDate`. */
  endDate?: string;
  seasonality?: CatalogSeasonality;
  seasonNote?: string;
  nearestHubId?: string;
  regionLabel?: string;
  source?: CatalogSource;
  /** Marks single coordinates that still need on-site verification. */
  needsCoordCheck?: boolean;
  /** When true, hides the item from public map, search, and events (admin can re-enable anytime). */
  hidden?: boolean;
}

export interface ModumCatalogFile {
  schemaVersion: 1;
  exportedAt: string;
  corridor: string;
  coordOrder: 'lat-lon';
  items: CatalogEntry[];
}
