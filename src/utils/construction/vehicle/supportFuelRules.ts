import type { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

/**
 * Single shared owner for ground/VTOL Support Vehicle fuel requirement rules
 * (`TestSupportVehicle.java:1020-1025`, `Tank.java:3068-3088`), consumed by
 * both native BLK handlers and live editor projections through
 * `validateVehicleSourceRules`.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestSupportVehicle.java:1020-1025` (Tank support vehicle fuel check)
 *   - `Tank.java:3068-3088` (`fuelTonnagePer100km`: STEAM, COMBUSTION_ENGINE, BATTERY, FUEL_CELL)
 *   - `Engine.java:109-190,238-253,396-404,452-475,563-584` (`SV_ENGINE_RATINGS`, `getWeightEngine`)
 *   - `RoundWeight.java:50-52,70-76` (`SV_ENGINE`: `NEAREST_KG` < 5 t, `NEAREST_HALF_TON` >= 5 t)
 *   - `SupportTank.java:59,329-399`, `SupportVTOL.java:56,123-152`, `LargeSupportTank.java:74,453-460`
 *   - `BLKSupportTankFile.java:96-98`, `BLKSupportVTOLFile.java:96-98`, `BLKLargeSupportTankFile.java:96-98`
 *   - `BuildingBlock.java:342-372` (`getDataAsDouble`)
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `SVStructureTab.java:915-922` (`refreshFuel` delegates to `Tank.fuelTonnagePer100km()`)
 */
import { findBlkField } from '@/services/conversion/blkConstructionFields';
import {
  blkEngineCode,
  decodeBlkVehicleEngine,
} from '@/services/conversion/blkEngineIdentity';
import { isValidWeight } from '@/utils/physical/weightUtils';

import { computeSupportVehicleEngineWeight } from './engine';

const STRICT_DECIMAL_TOKEN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Engines with positive `Tank.fuelTonnagePer100km()` (`Tank.java:3072-3085`):
 * STEAM (`* 0.03`), ICE (`* 0.01` / `* 0.0125`), BATTERY (`* 0.05`), and
 * FUEL_CELL (`* 0.015`). Every other engine type returns `0.0`.
 */
const SUPPORT_FUEL_ENGINE_LABELS: Readonly<Partial<Record<number, string>>> = {
  [blkEngineCode('ICE')]: 'ICE',
  [blkEngineCode('FUEL_CELL')]: 'Fuel Cell',
  [blkEngineCode('STEAM')]: 'Steam',
  [blkEngineCode('BATTERY')]: 'Battery',
};

export interface SupportFuelRuleInput {
  readonly tonnage: number;
  readonly motionType: GroundMotionType;
  readonly movement: { readonly cruiseMP: number };
  readonly engineType: number;
  readonly engineRating: number;
  readonly engineTechRating?: number;
  readonly fuelTonnage?: number;
}

/**
 * Resolve support-vehicle `<fuel>` tonnage at the native BLK boundary without
 * conflating absent partial inputs, authoritative native zero, and malformed
 * `<fuel>` blocks (`BLKSupportTankFile.java:96-98`, `SupportTank.java:59`,
 * `BuildingBlock.java:342-372`).
 */
export function resolveSupportBlkFuelTonnage(
  rawTags: Readonly<Record<string, string | readonly string[]>> | undefined,
  typedFuel: number | undefined,
  hasNativeHeader: boolean,
): number | undefined {
  const rawLines = findBlkField(rawTags, 'fuel');
  if (rawLines !== undefined) {
    const token = rawLines[0];
    if (token === undefined || !STRICT_DECIMAL_TOKEN.test(token)) {
      return Number.NaN;
    }
    const rawValue = Number(token);
    if (!Number.isFinite(rawValue)) return Number.NaN;
    return typedFuel !== undefined ? typedFuel : rawValue;
  }
  if (typedFuel !== undefined) return typedFuel;
  return hasNativeHeader ? 0 : undefined;
}

/**
 * Validate ground/VTOL support vehicle fuel allocation (`TestSupportVehicle.java:1020-1025`).
 *
 * - Absent partial input (`fuelTonnage === undefined`): abstain.
 * - Malformed input (`!isValidWeight(fuelTonnage)`, i.e. `NaN`, `±Infinity`, `< 0`):
 *   abstain here so malformed fuel fails closed as invalid weight rather than
 *   masquerading as an authoritative zero fuel allocation.
 * - Authoritative zero (`fuelTonnage === 0`): fail iff `Tank.fuelTonnagePer100km() > 0`,
 *   i.e. one of `{ICE, Fuel Cell, Steam, Battery}` with positive rounded
 *   `Engine.getWeightEngine(this)` from the shared support engine owner.
 */
export function validateSupportVehicleFuelRules(
  unit: SupportFuelRuleInput,
): string[] {
  if (unit.fuelTonnage === undefined) return [];
  if (!isValidWeight(unit.fuelTonnage) || unit.fuelTonnage > 0) return [];
  if (
    !Number.isFinite(unit.tonnage) ||
    unit.tonnage <= 0 ||
    !Number.isFinite(unit.movement.cruiseMP) ||
    unit.movement.cruiseMP < 0
  ) {
    return [];
  }

  const label = SUPPORT_FUEL_ENGINE_LABELS[unit.engineType];
  if (label === undefined) return [];

  const engineWeight = computeSupportVehicleEngineWeight(
    unit.engineRating,
    decodeBlkVehicleEngine(unit.engineType, false),
    {
      tonnage: unit.tonnage,
      motionType: unit.motionType,
      cruiseMP: unit.movement.cruiseMP,
      engineTechRating: unit.engineTechRating,
    },
  );
  if (!Number.isFinite(engineWeight) || engineWeight <= 0) return [];

  return [
    `Support vehicles with ${label} engine must allocate some weight for fuel.`,
  ];
}
