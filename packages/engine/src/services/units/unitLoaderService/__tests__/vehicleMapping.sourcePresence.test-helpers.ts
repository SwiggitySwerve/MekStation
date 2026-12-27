import type { VehicleState } from '@/unit-editor/vehicleState';

import { mapToVehicleState } from '../vehicleMapping';
import {
  readCanonicalVehicle,
  saveAsJson,
} from './vehicleCatalog.test-helpers';

export type Definition = {
  movement: Record<string, number>;
  armor: { byLocation: Record<string, number> };
} & Record<string, unknown>;

export const manticore = () =>
  readCanonicalVehicle('Manticore Heavy Tank.json') as Definition;

/** Library save as JSON, as the custom-unit route stores it. */
export const save = (state: VehicleState) =>
  saveAsJson(state, 'source-presence') as Definition;

/** First save, reopen, unedited second save, reopen: both saves returned. */
export function twice(state: VehicleState): [Definition, Definition] {
  const first = save(state);
  const second = save(mapToVehicleState(first));
  // The second save reopens too.
  mapToVehicleState(second);
  return [first, second];
}
