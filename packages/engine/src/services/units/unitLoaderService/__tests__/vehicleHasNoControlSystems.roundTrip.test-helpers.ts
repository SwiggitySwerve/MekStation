/**
 * P0 trailer/vehicle `hasNoControlSystems` fidelity across UnitContract,
 * BLK import, native handler, editor mapping, weight/validation, save/reopen,
 * and BLK export.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) and `mm-data`
 * (`50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `BLKTankFile.java:268-274` (`dataFile.exists("hasNoControlSystems")`)
 * - `BLKLargeSupportTankFile.java:188-190`, `BLKSupportVTOLFile.java:189-191`
 * - `BLKVTOLFile.java:140-200`, `BLKSupportTankFile.java:160-206` (never read tag)
 * - `BLKFile.java:1289-1301` (`writeBlockData("hasNoControlSystems", 1)`)
 * - `BuildingBlock.java:148,773-779` (case-insensitive block presence)
 * - `TestTank.java:243-250,415-418` (`getWeightControls()` returns `0` iff `hasNoControlSystems()`)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { Era } from '@/types/temporal/Era';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import pinnedVehicles from './fixtures/vehicles.pinned.json';

export function readCatalogVehicle(fileName: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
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

export const j27Blk = pinnedVehicles.rows.find((row) =>
  row.path.endsWith('J-27 Ordnance Transport (Trailer).blk'),
)!.content;
