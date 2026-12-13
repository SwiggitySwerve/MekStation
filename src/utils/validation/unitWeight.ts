/**
 * Shared unit overweight tolerance rule sourced from pinned MegaMek & mm-data.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - mm-data: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 *
 * Java citations (`megamek/src/megamek/common/...` at `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `verifier/TestXMLOption.java:54-55,148-150`: `maxOverweight` defaults to `0.25` t.
 * - `verifier/EntityVerifier.java:79-95`: six JAXB fields (`mekOption`, `protomekOption`,
 *   `tankOption`, `aeroOption`, `baOption`, `infOption`) default via `new TestXMLOption()`.
 * - `megamek/testresources/data/mekfiles/UnitVerifierOptions.xml:34-36,84-86,135-137`
 *   (byte-identical to `mm-data/data/mekfiles/UnitVerifierOptions.xml`, blob
 *   `1c4633f146b5afc1ef516c7159bdb3199ae96918`): defines `<maxOverweight>0</maxOverweight>`
 *   for `<mek>`, `<protomek>`, and `<tank>` only. `<aero>` is omitted, so JAXB retains
 *   `aeroOption.maxOverweight = 0.25` (asserted in `EntityVerifierTest.java:72`).
 * - `verifier/TestEntity.java:137-163` (`getEntityVerifier`):
 *   - `:143-144` `ETYPE_MEK` -> `TestMek(mekOption -> 0)`
 *   - `:145-146` `ETYPE_PROTOMEK` -> `TestProtoMek(protomekOption -> 0)`
 *   - `:147-148` `unit.isSupportVehicle()` -> `TestSupportVehicle(tankOption -> 0)`
 *     (evaluated BEFORE `ETYPE_SMALL_CRAFT`, `ETYPE_JUMPSHIP`, and `ETYPE_AERO`)
 *   - `:149-150` `ETYPE_TANK` -> `TestTank(tankOption -> 0)`
 *   - `:151-152` `ETYPE_SMALL_CRAFT` (`SmallCraft`, `Dropship`) -> `TestSmallCraft(aeroOption -> 0.25)`
 *   - `:153-154` `ETYPE_JUMPSHIP` (`Jumpship`, `Warship`, `SpaceStation`) -> `TestAdvancedAerospace(aeroOption -> 0.25)`
 *   - `:155-156` `ETYPE_AERO` (`AeroSpaceFighter`, non-FWS `ConvFighter`) -> `TestAero(aeroOption -> 0.25)`
 * - `units/FixedWingSupport.java:57,131-133`: `FixedWingSupport extends ConvFighter` and
 *   overrides `isSupportVehicle()` to return `true`, so it routes to `TestSupportVehicle`
 *   with `tankOption` (`0` t), NOT `TestAero` (`0.25` t).
 * - `verifier/TestEntity.java:246-248,1063-1094` (`correctWeight`): rejects iff
 *   `(weight + getMaxOverweight()) < weightSum`, called by `TestAero.java:793`,
 *   `TestSmallCraft.java:560`, `TestAdvancedAerospace.java:661`, `TestSupportVehicle.java:1006`.
 */

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { resolveAerospaceChassisFamily } from '@/utils/construction/aerospace/sourceFamily';

/** TestXMLOption.java:54-55, EntityVerifier.java:88-93. Both aero and
 * battle armor retain the default. TestBattleArmor.java:1038,1050-1052
 * applies it only to the whole squad. */
const DEFAULT_MAX_OVERWEIGHT_TONS = 0.25;
export const AERO_MAX_OVERWEIGHT_TONS = DEFAULT_MAX_OVERWEIGHT_TONS;

/** Strict `0` t tolerance for `<mek>`, `<protomek>`, `<tank>` (including support vehicles & FWS) and fallback. */
export const STRICT_MAX_OVERWEIGHT_TONS = 0;

/**
 * Unit classification facts needed to resolve `getMaxOverweight` under
 * `TestEntity.getEntityVerifier` (`TestEntity.java:137-163`).
 */
export interface IUnitOverweightContext {
  readonly unitType?: string;
  readonly sourceUnitType?: string;
  readonly subType?: string;
  readonly isFixedWingSupport?: boolean;
  readonly isSupportVehicle?: boolean;
}

/** Extract unit overweight classification fields from an arbitrary unit record. */
export function unitOverweightContextFromRecord(
  unit: unknown,
): IUnitOverweightContext {
  if (!unit || typeof unit !== 'object') return {};
  const record = unit as Record<string, unknown>;
  const nativeSource =
    record.nativeAerospaceConstruction &&
    typeof record.nativeAerospaceConstruction === 'object'
      ? (record.nativeAerospaceConstruction as Record<string, unknown>)
      : undefined;
  return {
    unitType: typeof record.unitType === 'string' ? record.unitType : undefined,
    sourceUnitType:
      typeof nativeSource?.unitType === 'string'
        ? nativeSource.unitType
        : undefined,
    subType: typeof record.subType === 'string' ? record.subType : undefined,
    isFixedWingSupport: record.isFixedWingSupport === true,
    isSupportVehicle: record.isSupportVehicle === true,
  };
}

/**
 * Return the pinned MegaMek `getMaxOverweight()` tolerance in tons for a unit context.
 *
 * Fails closed to `0` t for omitted, unknown, support-vehicle (including Fixed-Wing Support),
 * or conflicting unit descriptors.
 */
export function getMaxOverweight(context?: IUnitOverweightContext): number {
  if (!context) return STRICT_MAX_OVERWEIGHT_TONS;
  if (context.isFixedWingSupport === true || context.isSupportVehicle === true)
    return STRICT_MAX_OVERWEIGHT_TONS;

  const candidates = [
    context.sourceUnitType,
    context.unitType,
    context.subType,
  ];
  let family: ReturnType<typeof resolveAerospaceChassisFamily> | 'battleArmor';
  for (const name of candidates) {
    if (name === undefined) continue;
    if (typeof name !== 'string') return STRICT_MAX_OVERWEIGHT_TONS;
    const candidate =
      name === UnitType.BATTLE_ARMOR || name === 'BattleArmor'
        ? 'battleArmor'
        : resolveAerospaceChassisFamily(name);
    if (!candidate || (family && candidate !== family))
      return STRICT_MAX_OVERWEIGHT_TONS;
    family = candidate;
  }
  return family ? DEFAULT_MAX_OVERWEIGHT_TONS : STRICT_MAX_OVERWEIGHT_TONS;
}

/**
 * Pinned `TestEntity.correctWeight` overweight predicate (`TestEntity.java:1083`):
 * `(weight + getMaxOverweight()) < weightSum`.
 *
 * Fails closed (`true`) for non-finite inputs and withholds tolerance when `tonnage <= 0`.
 */
export function assessUnitWeight(
  totalWeight: number,
  tonnage: number,
  context?: IUnitOverweightContext,
): { readonly limit: number; readonly overweight: boolean } {
  const limit =
    Number.isFinite(tonnage) && tonnage > 0
      ? tonnage + getMaxOverweight(context)
      : tonnage;
  return {
    limit,
    overweight:
      !Number.isFinite(totalWeight) ||
      !Number.isFinite(limit) ||
      limit < totalWeight,
  };
}

export function isUnitOverweight(
  totalWeight: number,
  tonnage: number,
  context?: IUnitOverweightContext,
): boolean {
  return assessUnitWeight(totalWeight, tonnage, context).overweight;
}

/** Total-mass rule used by AbstractUnitTypeHandler.validate and shared consumers. */
export function unitOverweightErrors(
  totalWeight: number,
  tonnage: number,
  context?: IUnitOverweightContext,
): string[] {
  if (!Number.isFinite(totalWeight) || !Number.isFinite(tonnage)) {
    return [
      `Invalid weight comparison: total weight (${totalWeight}) and tonnage (${tonnage}) must be finite numbers`,
    ];
  }
  return isUnitOverweight(totalWeight, tonnage, context)
    ? [
        `Total weight (${totalWeight.toFixed(2)}t) exceeds tonnage (${tonnage}t)`,
      ]
    : [];
}
