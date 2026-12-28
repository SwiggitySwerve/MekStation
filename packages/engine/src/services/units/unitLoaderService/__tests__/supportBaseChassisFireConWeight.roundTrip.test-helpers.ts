/** Fixtures for supportBaseChassisFireConWeight.roundTrip.test.ts, which holds
 * the pins. */

import smallSupportSources from '@/utils/construction/vehicle/__tests__/supportSmallVehicle.pinned.json';
export { resolveCatalog } from '@/utils/construction/vehicle/__tests__/supportFireControlActionsAndValidation.test-helpers';
export {
  importBlkSuccess,
  readCanonicalVehicle,
  saveAsJson,
} from './vehicleCatalog.test-helpers';

export function findPinnedSmallSupport(suffix: string) {
  const row = smallSupportSources.find((entry) => entry.path.endsWith(suffix));
  if (!row) throw new Error(`Missing pinned small support fixture: ${suffix}`);
  return row;
}
