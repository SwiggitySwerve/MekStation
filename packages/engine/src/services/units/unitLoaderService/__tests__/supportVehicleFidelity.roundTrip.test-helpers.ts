/** Fixtures for supportVehicleFidelity.roundTrip.test.ts, which holds the pins. */

import type { VehicleState } from '@/unit-editor/vehicleState';

import { Era } from '@/types/temporal/Era';

import supportValidityFixtures from '../../handlers/__tests__/fixtures/support-handler-validity.pinned-sources.json';
import { saveAsJson as saveLibraryJson } from './vehicleCatalog.test-helpers';
export {
  importBlkSuccess,
  readCanonicalVehicle,
} from './vehicleCatalog.test-helpers';

export function findPinnedBlk(suffix: string): string {
  const row = supportValidityFixtures.rows.find((entry) =>
    entry.path.endsWith(suffix),
  );
  if (!row) throw new Error(`Missing pinned support BLK fixture: ${suffix}`);
  return row.content;
}

export const saveAsJson = (state: VehicleState, id: string) =>
  saveLibraryJson(state, id, Era.DARK_AGE);
