/**
 * Roadmap 1.2 (preserve-design-and-campaign-unit-identity): a vehicle save
 * writes back the movement and armor facts its source stated. An explicit
 * zero stays zero, an absent fact stays absent, and the editor's own edits
 * are written as edited, through save, reopen and a second save and reopen.
 */
import * as fs from 'fs';
import * as path from 'path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { Era } from '@/types/temporal/Era';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { mapToVehicleState } from '../vehicleMapping';

export type Definition = {
  movement: Record<string, number>;
  armor: { byLocation: Record<string, number> };
} & Record<string, unknown>;

export const manticore = (): Definition =>
  JSON.parse(
    fs.readFileSync(
      path.join(
        process.cwd(),
        'public/data/units/vehicles/Manticore Heavy Tank.json',
      ),
      'utf8',
    ),
  );

/** Library save as JSON, as the custom-unit route stores it. */
export function save(state: VehicleState): Definition {
  return JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id: 'source-presence',
        chassis: state.chassis,
        variant: state.model,
        era: Era.LATE_SUCCESSION_WARS,
      }),
    ),
  );
}

/** First save, reopen, unedited second save, reopen: both saves returned. */
export function twice(state: VehicleState): [Definition, Definition] {
  const first = save(state);
  const second = save(mapToVehicleState(first));
  // The second save reopens too.
  mapToVehicleState(second);
  return [first, second];
}
