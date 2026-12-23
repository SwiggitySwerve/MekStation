/**
 * Support vehicle fidelity across BLK import, canonical load, live store edits,
 * duplication, draft persistence, library save/reopen, and BLK export/reopen.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) and `mm-data`
 * (`50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `BLKSupportTankFile.java:89,96-98,141-152,174-188`
 * - `BLKSupportVTOLFile.java:89,96-98,125,139-150,170-195`
 * - `BLKLargeSupportTankFile.java:89,96-98,144-155,176-194`
 * - `BLKTankFile.java:217-250`, `BLKVTOLFile.java:180-195` (no `<fuel>` tag)
 * - `BLKFile.java:858-878,1272-1305` (transporters, base-chassis allowances, fuel)
 * - `TestSupportVehicle.java:773-774,798-804,818-834` (fuel + quarters controls)
 * - `TestEntity.java:1995-2003` (carrying space excludes quarters)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { Era } from '@/types/temporal/Era';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import supportValidityFixtures from '../../handlers/__tests__/fixtures/support-handler-validity.pinned-sources.json';

export function findPinnedBlk(suffix: string): string {
  const row = supportValidityFixtures.rows.find((entry) =>
    entry.path.endsWith(suffix),
  );
  if (!row) throw new Error(`Missing pinned support BLK fixture: ${suffix}`);
  return row.content;
}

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

export function saveAsJson(
  state: VehicleState,
  id: string,
): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id,
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      }),
    ),
  ) as Record<string, unknown>;
}
