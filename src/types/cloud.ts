import type { CatalogEntry } from '../types/catalog';
import type { PersonalProfile } from '../types/graph';

export type PrivateRouteStatus = 'planned' | 'done' | 'favorite';

export interface CloudPrivateRoute {
  id: string;
  ownerId: string;
  label: string;
  subtitle: string;
  /** ISO date YYYY-MM-DD */
  travelDate: string;
  departTime: string;
  status: PrivateRouteStatus;
  notes: string;
  /** Compact serialized `ModumTripJson` (<= 65536 chars) */
  tripJson: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudAccountExport {
  schemaVersion: 1;
  format: 'modum-account-export';
  exportedAt: string;
  uid: string;
  personalProfile: PersonalProfile;
  privateRoutes: CloudPrivateRoute[];
  privatePlaces: CatalogEntry[];
}
