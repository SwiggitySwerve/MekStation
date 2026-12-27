import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { Era } from '@/types/temporal/Era';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

export function readCanonicalVehicle(
  fileName: string,
): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
}

export async function importBlkSuccess(sourceText: string) {
  const result = await importBLKDefinition(sourceText);
  if (!result.success) {
    throw new Error(
      `Expected BLK import success: ${result.error.message} (${result.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  return result.data.definition;
}

/** Library save as JSON, as the custom-unit route stores it. */
export function saveAsJson(
  state: VehicleState,
  id: string,
  era: Era = Era.LATE_SUCCESSION_WARS,
): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id,
        chassis: state.chassis,
        variant: state.model,
        era,
      }),
    ),
  ) as Record<string, unknown>;
}
