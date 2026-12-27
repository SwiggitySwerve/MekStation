/** Fixtures for vehicleHasNoControlSystems.roundTrip.test.ts, which holds the
 * pins. */

import pinnedVehicles from './fixtures/vehicles.pinned.json';
export {
  readCanonicalVehicle as readCatalogVehicle,
  saveAsJson,
} from './vehicleCatalog.test-helpers';

export const j27Blk = pinnedVehicles.rows.find((row) =>
  row.path.endsWith('J-27 Ordnance Transport (Trailer).blk'),
)!.content;
