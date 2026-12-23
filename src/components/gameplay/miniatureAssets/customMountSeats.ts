/**
 * Which seats of a table accept custom equipment.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '../miniatureHierarchy/hardpoints';

import { isPrimarySeat } from '../miniatureHierarchy/hardpoints';

export function customMountSeats(
  table: IChassisHardpointTable,
): ISeatHardpoint[] {
  return table.hardpoints.filter(isPrimarySeat);
}
