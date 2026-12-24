/**
 * BLK handler runtime integration for pinned MegaMek failed-equipment validation.
 *
 * Bridges parsed native BLK documents (`IBlkDocument`) and handler unit records
 * (`IBaseUnit`) to the single validation owner in `@/utils/validation/failedEquipment`
 * without altering independent mass diagnostics or sparse synthetic mocks.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json` `goalPins`:
 * `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `units/Entity.java:710,5186-5188,5248-5250` (`failedEquipmentList`, `addFailedEquipment`, `getFailedEquipment`)
 * - `verifier/TestEntity.java:137-163,276-283,1624-1638` (profile dispatch, `showFailedEquip`, `hasFailedEquipment`)
 * - `verifier/TestXMLOption.java:66-68,79-80,168-175,193-195` (defaults & exact case-sensitive ignore list)
 * - `verifier/TestTank.java:420`, `TestSupportVehicle.java:1213`,
 *   `TestAero.java:825`, `TestSmallCraft.java:575`,
 *   `TestAdvancedAerospace.java:676`, `TestBattleArmor.java:1084`,
 *   `TestProtoMek.java:265` (active BLK verifier consumers)
 * - `verifier/TestInfantry.java:176-307` (non-consumer; ignores `failedEquipment`)
 * - `loaders/BLKProtoMekFile.java:216-247` (drops unknown located items without calling `addFailedEquipment`)
 * - `loaders/BLKFile.java:248-395,404-482` (`loadEquipment` & `loadSlotlessEquipment`)
 * - `units/FixedWingSupport.java:131-133` (`isSupportVehicle() == true` -> `TestSupportVehicle` / `tank` profile)
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBaseUnit } from '@/types/unit/BaseUnitInterfaces';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { hasNativeBlkHeader } from '@/utils/construction/blkSourceMass';
import {
  deriveBlkFailedEquipmentProfile,
  evaluateBlkFailedEquipment,
  failedEquipmentErrors,
  type FailedEquipmentProfile,
} from '@/utils/validation/failedEquipment';

export interface IBlkFailedEquipmentContext {
  readonly unitType: UnitType;
  readonly isSupportVehicle?: boolean;
}

/**
 * Canonical BLK `UnitType` token for each `UnitType` enum member so profile
 * resolution always delegates to `deriveBlkFailedEquipmentProfile` (one owner).
 */
const CANONICAL_BLK_UNIT_TYPE: Readonly<Record<UnitType, string>> = {
  [UnitType.BATTLEMECH]: 'Mek',
  [UnitType.OMNIMECH]: 'Mek',
  [UnitType.INDUSTRIALMECH]: 'IndustrialMech',
  [UnitType.PROTOMECH]: 'ProtoMek',
  [UnitType.VEHICLE]: 'Tank',
  [UnitType.VTOL]: 'VTOL',
  [UnitType.SUPPORT_VEHICLE]: 'SupportTank',
  [UnitType.AEROSPACE]: 'AeroSpaceFighter',
  [UnitType.CONVENTIONAL_FIGHTER]: 'ConvFighter',
  [UnitType.SMALL_CRAFT]: 'SmallCraft',
  [UnitType.DROPSHIP]: 'DropShip',
  [UnitType.JUMPSHIP]: 'JumpShip',
  [UnitType.WARSHIP]: 'WarShip',
  [UnitType.SPACE_STATION]: 'SpaceStation',
  [UnitType.BATTLE_ARMOR]: 'BattleArmor',
  [UnitType.INFANTRY]: 'Infantry',
  [UnitType.GUN_EMPLACEMENT]: 'GunEmplacement',
  [UnitType.BUILDING]: 'BuildingEntity',
  [UnitType.HANDHELD_WEAPON]: 'HandheldWeapon',
};

function dedupeNames(names: readonly string[]): readonly string[] {
  if (names.length <= 1) return names;
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const name of names) {
    if (!seen.has(name)) {
      seen.add(name);
      unique.push(name);
    }
  }
  return unique;
}

function getNativeBlkFailedEquipmentSource(
  unit: Pick<
    IBaseUnit,
    'nativeAerospaceConstruction' | 'nativePersonnelConstruction'
  >,
): IBlkDocument | undefined {
  const source =
    unit.nativeAerospaceConstruction ?? unit.nativePersonnelConstruction;
  return source && hasNativeBlkHeader(source) ? source : undefined;
}

/**
 * Resolve the pinned MegaMek verifier profile for a BLK handler context.
 * Returns `undefined` for non-consumers (`UnitType.INFANTRY`, `TestInfantry.java:176-307`).
 */
function resolveBlkHandlerFailedEquipmentProfile(
  unitType: UnitType,
  isSupportVehicle = false,
): FailedEquipmentProfile | undefined {
  if (unitType === UnitType.INFANTRY) {
    return undefined;
  }
  if (isSupportVehicle) {
    return deriveBlkFailedEquipmentProfile('SupportTank');
  }
  return deriveBlkFailedEquipmentProfile(CANONICAL_BLK_UNIT_TYPE[unitType]);
}

/**
 * Attach parsed native BLK failed-equipment names (`Entity.java:710`) onto a
 * parsed unit when the document carries a native BLK header (`<UnitType>`),
 * its verifier consumes `showFailedEquip`, and at least one item failed to load.
 *
 * Sparse synthetic `IBlkDocument` mocks without `<UnitType>` in `rawTags`,
 * non-consumers (`Infantry`), and pinned ProtoMek loader drops
 * (`BLKProtoMekFile.java:216-247`) return `unit` unchanged.
 */
export function withNativeBlkFailedEquipment<T extends IBaseUnit>(
  unit: T,
  document: IBlkDocument,
): T {
  if (!hasNativeBlkHeader(document)) {
    return unit;
  }
  const evaluation = evaluateBlkFailedEquipment(document);
  if (
    !evaluation.verifierChecksFailedEquipment ||
    evaluation.loaderFailedEquipment.length === 0
  ) {
    return unit;
  }
  const snapshot = Object.freeze([
    ...dedupeNames(evaluation.loaderFailedEquipment),
  ]);
  return {
    ...unit,
    failedEquipment: snapshot,
    // Store the values on this unit. Object identity is lost on storage
    // round trips, and a global registry can mistake another unit's list
    // for this unit's original loader result.
    ...(getNativeBlkFailedEquipmentSource(unit)
      ? { parsedFailedEquipment: Object.freeze([...snapshot]) }
      : {}),
  };
}

/**
 * Evaluate failed-equipment validation errors for a BLK handler unit during
 * `AbstractUnitTypeHandler.validateCommonRules`:
 * - When a native BLK document is retained (`nativeAerospaceConstruction` or
 *   `nativePersonnelConstruction` with `<UnitType>` header), re-evaluates it
 *   fresh so document edits never hit stale parse snapshots, while also
 *   honoring directly supplied `unit.failedEquipment` names without duplication.
 * - When no native BLK document is retained (ground vehicles, ProtoMeks, or
 *   sparse/editor units), validates `unit.failedEquipment` against the
 *   handler's pinned verifier profile (`TestEntity.java:137-163`).
 * - Skips non-consumers (`Infantry`, `TestInfantry.java:176-307`).
 */
export function blkFailedEquipmentErrors(
  unit: Pick<
    IBaseUnit,
    | 'failedEquipment'
    | 'parsedFailedEquipment'
    | 'nativeAerospaceConstruction'
    | 'nativePersonnelConstruction'
  >,
  context: IBlkFailedEquipmentContext,
): string[] {
  const nativeSource = getNativeBlkFailedEquipmentSource(unit);
  if (nativeSource) {
    const evaluation = evaluateBlkFailedEquipment(nativeSource);
    if (
      !evaluation.verifierChecksFailedEquipment ||
      evaluation.profile === undefined
    ) {
      return [];
    }
    const original = unit.parsedFailedEquipment;
    const current = unit.failedEquipment ?? [];
    const untouched =
      original !== undefined &&
      original.length === current.length &&
      original.every((name, index) => name === current[index]);
    const directFailed = untouched ? [] : current;
    const names = dedupeNames([
      ...evaluation.loaderFailedEquipment,
      ...directFailed,
    ]);
    return failedEquipmentErrors(names, { profile: evaluation.profile });
  }

  const profile = resolveBlkHandlerFailedEquipmentProfile(
    context.unitType,
    context.isSupportVehicle === true,
  );
  if (profile === undefined || !unit.failedEquipment?.length) {
    return [];
  }
  return failedEquipmentErrors(dedupeNames(unit.failedEquipment), { profile });
}
