/**
 * Which seats of a table accept custom equipment.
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
