import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isSmallSupportVehicle } from '@/utils/construction/vehicle/supportSize';

/**
 * Unit classification facts needed to resolve `getMaxOverweight` under
 * `TestEntity.getEntityVerifier` (`TestEntity.java:137-163`).
 */
export interface IUnitOverweightContext {
  readonly unitType?: string;
  readonly sourceUnitType?: string;
  readonly subType?: string;
  readonly aerospaceSubType?: string;
  readonly weightClass?: string;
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
    aerospaceSubType:
      typeof record.aerospaceSubType === 'string'
        ? record.aerospaceSubType
        : undefined,
    weightClass:
      typeof record.weightClass === 'string' ? record.weightClass : undefined,
    isFixedWingSupport: record.isFixedWingSupport === true,
    isSupportVehicle: record.isSupportVehicle === true,
  };
}

export interface SmallSupportMassContext extends IUnitOverweightContext {
  readonly tonnage: number;
}

const SUPPORT_UNIT_TYPES = new Set<string>([
  UnitType.SUPPORT_VEHICLE,
  'SupportTank',
  'SupportVTOL',
  'FixedWingSupport',
]);

const SMALL_SUPPORT_WEIGHT_CLASSES = new Set<string>([
  WeightClass.SMALL_SUPPORT,
  'SMALL_SUPPORT',
]);

export function isSupportMassContext(context: IUnitOverweightContext): boolean {
  return (
    context.isSupportVehicle === true ||
    context.isFixedWingSupport === true ||
    (context.unitType !== undefined &&
      SUPPORT_UNIT_TYPES.has(context.unitType)) ||
    (context.sourceUnitType !== undefined &&
      SUPPORT_UNIT_TYPES.has(context.sourceUnitType)) ||
    (context.subType !== undefined &&
      SUPPORT_UNIT_TYPES.has(context.subType)) ||
    context.aerospaceSubType === 'FixedWingSupport' ||
    (context.weightClass !== undefined &&
      SMALL_SUPPORT_WEIGHT_CLASSES.has(context.weightClass))
  );
}

/** Extract small-support classification hints from a persisted or catalog unit record. */
export function smallSupportMassContextFromRecord(
  unit: unknown,
): SmallSupportMassContext {
  if (!unit || typeof unit !== 'object') {
    return { tonnage: Number.NaN };
  }
  const record = unit as Record<string, unknown>;
  return {
    ...unitOverweightContextFromRecord(unit),
    tonnage: typeof record.tonnage === 'number' ? record.tonnage : Number.NaN,
  };
}

function isSmallSupportDesign(
  tonnage: number,
  context: IUnitOverweightContext,
): boolean {
  return isSmallSupportVehicle(tonnage) && isSupportMassContext(context);
}

/** Whether a support unit's native mass readout should use kilograms. */
export function usesSmallSupportKilogramReadout(
  context: SmallSupportMassContext,
): boolean {
  return isSmallSupportDesign(context.tonnage, context);
}

export function isBattleArmorType(name: string | undefined): boolean {
  return name === UnitType.BATTLE_ARMOR || name === 'BattleArmor';
}

/** MegaMek 48fcb2f64 RoundWeight.java:90-96. The design mass selects the
 * support class, even when an allocation crosses the 5 t boundary. */
export function usesKilogramStandard(
  tonnage: number,
  context?: IUnitOverweightContext,
): boolean {
  if (!context) return false;
  return (
    isSmallSupportDesign(tonnage, context) ||
    [context.unitType, context.sourceUnitType, context.subType].some(
      (name) =>
        isBattleArmorType(name) ||
        name === UnitType.PROTOMECH ||
        name === 'ProtoMek',
    )
  );
}
