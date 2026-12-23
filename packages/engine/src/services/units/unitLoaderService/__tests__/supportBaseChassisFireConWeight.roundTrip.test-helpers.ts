/**
 * Support vehicle `baseChassisFireConWeight` end-to-end fidelity across:
 * BLK import -> vehicle loader -> store -> live mounted weight -> duplicate ->
 * draft persistence -> custom serializer -> BLK export -> BLK reopen.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) and `mm-data`
 * (`50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `Entity.java:344,17897-17908` (`baseChassisFireConWeight` default 0.0, getter/setter)
 * - `BLKSupportTankFile.java:186-188` (loads `baseChassisFireConWeight`)
 * - `BLKSupportVTOLFile.java:193-195` (loads `baseChassisFireConWeight`, no 2nd turret)
 * - `BLKLargeSupportTankFile.java:192-194` (loads `baseChassisFireConWeight`)
 * - `BLKTankFile.java:240-255`, `BLKVTOLFile.java:175-196` (never load `baseChassisFireConWeight`)
 * - `MiscType.java:706-724` (positive `baseChassisFireConWeight` wins; 0/absent falls back to 5%/10% weapon weight)
 * - `BLKFile.java:1285-1287` (writes `baseChassisFireConWeight` for Omni support vehicles)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { Era } from '@/types/temporal/Era';
import smallSupportSources from '@/utils/construction/vehicle/__tests__/supportSmallVehicle.pinned.json';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

export function findPinnedSmallSupport(suffix: string) {
  const row = smallSupportSources.find((entry) => entry.path.endsWith(suffix));
  if (!row) throw new Error(`Missing pinned small support fixture: ${suffix}`);
  return row;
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
        era: Era.LATE_SUCCESSION_WARS,
      }),
    ),
  ) as Record<string, unknown>;
}

export function resolveCatalog(id: string, isAmmo?: boolean) {
  return getEquipmentLookupService().getMountedById(id, isAmmo === true);
}
