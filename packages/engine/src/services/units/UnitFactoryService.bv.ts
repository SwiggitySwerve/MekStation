/**
 * Unit Factory Service - Battle Value Helper
 *
 * Computes BattleMech Battle Value through the single verified BV owner
 * (`packages/engine/src/utils/construction/bvAdapter.ts:calculateUnitBV`) after validating
 * serialized construction completeness via `prepareSerializedMechFacts`.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:103-120` (`getBVCalculator` family dispatch)
 *   - `battlevalue/BVCalculator.java:131-168,190-194` (`calculateBaseBV` base unit BV)
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` — only destroyed carcasses yield 0)
 *   - `battlevalue/MekBVCalculator.java:80-115,455-503` (BattleMech BV assembly & summary)
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `data/mekfiles/UnitVerifierOptions.xml:43-45` (`<mek>` failed-equipment ignore list)
 *
 * Contract note: `IBattleMech` extends `IValuedComponent` (`readonly battleValue: number`).
 * Rather than widening that shared contract or fabricating a `0` sentinel, incomplete
 * or invalid designs return `Number.NaN` (matching `totalWeight`, `remainingTonnage`,
 * and `gyro.weight` fail-closed semantics, and causing `isValuedComponent(mech)` to
 * return `false`).
 *
 * @module services/units/UnitFactoryService.bv
 */

import type { ArmorTypeEnum } from '@/types/construction';
import type {
  IEngineConfiguration,
  IGyroConfiguration,
  IHeatSinkConfiguration,
} from '@/types/unit/BattleMechInterfaces';
import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { validateEngineRating } from '@/utils/construction/engineCalculations';
import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';
import { isValidWeight } from '@/utils/physical/weightUtils';

import { parseTechBase } from './EnumParserRegistry';
import { prepareSerializedMechFacts } from './UnitFactoryService.weight';
import {
  mapArmorType,
  mapEngineType,
  mapGyroType,
} from './unitLoaderService/componentMappers';

function hasRequiredMechBVStructure(data: ISerializedUnit): boolean {
  return (
    typeof data.tonnage === 'number' &&
    Number.isFinite(data.tonnage) &&
    data.tonnage > 0 &&
    data.engine !== null &&
    typeof data.engine === 'object' &&
    typeof data.engine.type === 'string' &&
    data.engine.type.length > 0 &&
    data.armor !== null &&
    typeof data.armor === 'object' &&
    typeof data.armor.type === 'string' &&
    data.armor.type.length > 0 &&
    data.armor.allocation !== null &&
    typeof data.armor.allocation === 'object' &&
    data.heatSinks !== null &&
    typeof data.heatSinks === 'object' &&
    typeof data.heatSinks.type === 'string' &&
    data.heatSinks.type.length > 0 &&
    data.movement !== null &&
    typeof data.movement === 'object' &&
    isValidWeight(data.movement.walk) &&
    Array.isArray(data.equipment)
  );
}

/**
 * Compute base Battle Value for a serialized BattleMech using already-parsed
 * factory configurations. Returns `Number.NaN` when required facts are missing,
 * invalid, or unresolved.
 */
export function computeSerializedUnitBV(
  data: ISerializedUnit,
  engine: Pick<IEngineConfiguration, 'type' | 'rating'>,
  gyro: Pick<IGyroConfiguration, 'type' | 'weight'>,
  heatSinks: Pick<IHeatSinkConfiguration, 'total'>,
  armorType: ArmorTypeEnum,
): number {
  if (!hasRequiredMechBVStructure(data)) {
    return Number.NaN;
  }

  let prepared: ReturnType<typeof prepareSerializedMechFacts>;
  try {
    prepared = prepareSerializedMechFacts(
      data,
      engine,
      gyro,
      heatSinks.total,
      armorType,
    );
  } catch {
    return Number.NaN;
  }
  if (!prepared) {
    return Number.NaN;
  }

  try {
    const bv = calculateUnitBV(data);
    return Number.isFinite(bv) && bv > 0 ? bv : Number.NaN;
  } catch {
    return Number.NaN;
  }
}

/**
 * Compute base Battle Value directly from a serialized BattleMech payload
 * without instantiating a full `IBattleMech`. Shares the exact same
 * completeness guard and verified `calculateUnitBV` path as `UnitFactoryService`.
 */
export function computeSerializedMechBV(data: ISerializedUnit): number {
  if (!hasRequiredMechBVStructure(data)) {
    return Number.NaN;
  }

  const techBase = parseTechBase(data.techBase ?? 'INNER_SPHERE');
  const engineType = mapEngineType(data.engine.type, techBase);
  const gyroType = mapGyroType(data.gyro?.type ?? 'STANDARD');
  const armorType = mapArmorType(data.armor.type, techBase);
  const gyroWeight = validateEngineRating(data.engine.rating).isValid
    ? calculateGyroWeight(data.engine.rating, gyroType)
    : Number.NaN;

  const normalizedData: ISerializedUnit = {
    ...data,
    gyro: data.gyro ?? { type: 'STANDARD' },
    cockpit: data.cockpit ?? 'STANDARD',
    structure: data.structure ?? { type: 'STANDARD' },
    criticalSlots: data.criticalSlots ?? {},
  };

  return computeSerializedUnitBV(
    normalizedData,
    { type: engineType, rating: data.engine.rating },
    { type: gyroType, weight: gyroWeight },
    { total: data.heatSinks.count },
    armorType,
  );
}
