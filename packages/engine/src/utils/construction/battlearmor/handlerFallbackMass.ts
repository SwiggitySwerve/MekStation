/**
 * Battle Armor handler masses. MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * BLKBattleArmorFile.java:81-90, BattleArmor.java:79-91, TestBattleArmor.java:
 * 523-525,1176-1186,1293-1314. Squad mass is the sum of rounded suit masses.
 */
import type {
  IBattleArmor,
  IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { itemAt } from '@/utils/indexed';
import { roundWeightToNearestKg } from '@/utils/physical/weightUtils';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import type { BattleArmorSuitMassReport } from './suitMass';

import { isValidBattleArmorSquadSize } from './squad';

const ANY_TROOPER_UNIT_LOCATION_RE = /^trooper\s+(\d+)(?:\s+equipment)?$/i;
const WEIGHED_TROOPER_UNIT_LOCATION_RE = /^trooper\s+([1-9]\d*)$/i;

export interface BattleArmorHandlerMassTotals {
  readonly available: boolean;
  readonly weightPerTrooper: number;
  readonly totalWeight: number;
  readonly remainingTonnage: number;
  readonly unavailableReason?: string;
}

/**
 * True when any equipment mount targets an individual trooper location
 * (`Trooper N`), indicating potentially unequal suits whose squad total
 * cannot be derived from a single `weightPerTrooper` scalar.
 */
function hasPerTrooperEquipmentMounts(
  equipment: readonly IBattleArmorMountedEquipment[] | undefined,
): boolean {
  return (equipment ?? []).some(
    (mount) =>
      typeof mount.unitLocation === 'string' &&
      ANY_TROOPER_UNIT_LOCATION_RE.test(mount.unitLocation.trim()),
  );
}

/**
 * True when any equipment mount targets a trooper location that
 * `deriveBattleArmorSourceMass` cannot weigh (e.g., suffixed
 * `'Trooper 1 Equipment'` keys or an index outside `1..squadSize`).
 */
export function hasUnweighedTrooperEquipmentMounts(
  equipment: readonly IBattleArmorMountedEquipment[] | undefined,
  squadSize: number,
): boolean {
  return (equipment ?? []).some((mount) => {
    if (typeof mount.unitLocation !== 'string') return false;
    const trimmed = mount.unitLocation.trim();
    if (!ANY_TROOPER_UNIT_LOCATION_RE.test(trimmed)) return false;
    const weighedMatch = WEIGHED_TROOPER_UNIT_LOCATION_RE.exec(trimmed);
    if (!weighedMatch) return true;
    const trooperNumber = Number.parseInt(itemAt(weighedMatch, 1), 10);
    return (
      !isValidBattleArmorSquadSize(squadSize) ||
      trooperNumber < 1 ||
      trooperNumber > squadSize
    );
  });
}

/**
 * Derive handler `weightPerTrooper`, `totalWeight`, and `remainingTonnage`
 * from the pinned `BattleArmorSuitMassReport` owner, matching
 * `withNativeConstruction` (`nativeSourceConstruction.ts:47-51`).
 */
export function deriveBattleArmorHandlerTotals(
  suitMass: BattleArmorSuitMassReport,
  unweighedTrooperMounts = false,
): BattleArmorHandlerMassTotals {
  if (unweighedTrooperMounts) {
    return {
      available: false,
      weightPerTrooper: Number.NaN,
      totalWeight: Number.NaN,
      remainingTonnage: Number.NaN,
      unavailableReason:
        'Battle Armor source has unweighed or out-of-range per-trooper equipment mounts (BattleArmor.java:79-91, TestBattleArmor.java:1176-1186)',
    };
  }
  if (!suitMass.available) {
    return {
      available: false,
      weightPerTrooper: Number.NaN,
      totalWeight: Number.NaN,
      remainingTonnage: Number.NaN,
      unavailableReason:
        suitMass.unavailableReason ?? 'Battle Armor source mass is unavailable',
    };
  }
  const totalWeight = suitMass.squadActualMassTons;
  const remainingTonnage = Number.isFinite(suitMass.squadClassBudgetTons)
    ? assessUnitWeight(totalWeight, suitMass.squadClassBudgetTons, {
        unitType: UnitType.BATTLE_ARMOR,
      }).remaining
    : Number.NaN;
  return {
    available: true,
    weightPerTrooper: suitMass.perSuitMassKg,
    totalWeight,
    remainingTonnage,
  };
}

/** Compare construction facts independently of local instance ids. */
export function sameBattleArmorEquipment(
  current: readonly IBattleArmorMountedEquipment[] | undefined,
  previous: readonly IBattleArmorMountedEquipment[] | undefined,
): boolean {
  return (
    current !== undefined &&
    previous !== undefined &&
    current.length === previous.length &&
    current.every((mount, i) => {
      const original = itemAt(previous, i);
      return (
        mount.equipmentId === original.equipmentId &&
        mount.unitLocation === original.unitLocation &&
        mount.location === original.location &&
        mount.isAPMount === original.isAPMount &&
        mount.isTurretMounted === original.isTurretMounted &&
        mount.isModular === original.isModular
      );
    })
  );
}

/** The payload can be cloned by storage. Mount IDs are local to
 * a particular opening and have no bearing on construction. */
function sameMassInputs(
  unit: IBattleArmor,
  parsed: Partial<IBattleArmor>,
): boolean {
  return (
    sameBattleArmorEquipment(unit.equipment, parsed.equipment) &&
    unit.techBase === parsed.techBase &&
    unit.baWeightClass === parsed.baWeightClass &&
    unit.chassisType === parsed.chassisType &&
    unit.motionType === parsed.motionType &&
    unit.movement?.groundMP === parsed.movement?.groundMP &&
    unit.jumpMP === parsed.jumpMP &&
    unit.umuMP === parsed.umuMP &&
    unit.armorType === parsed.armorType &&
    unit.armorPerTrooper === parsed.armorPerTrooper &&
    unit.sourceArmorTech === parsed.sourceArmorTech &&
    unit.turretSize === parsed.turretSize &&
    unit.hasModularTurret === parsed.hasModularTurret &&
    unit.leftManipulator === parsed.leftManipulator &&
    unit.rightManipulator === parsed.rightManipulator &&
    Boolean(unit.isExoskeleton) === Boolean(parsed.isExoskeleton) &&
    Boolean(unit.clanExoWithoutHarJel) === Boolean(parsed.clanExoWithoutHarJel)
  );
}

interface IParsedSuitMass {
  readonly fields: Partial<IBattleArmor>;
  readonly massTotals: BattleArmorHandlerMassTotals;
}

/** Check whether a parsed aggregate still describes all current suits. */
export function battleArmorSourceMassIssue(
  unit: IBattleArmor,
  source: IParsedSuitMass,
): string | undefined {
  if (!source.massTotals.available) {
    return (
      source.massTotals.unavailableReason ??
      'Battle Armor source mass is unavailable'
    );
  }
  const unchanged = sameMassInputs(unit, source.fields);
  if (
    unchanged &&
    unit.squadSize === source.fields.squadSize &&
    unit.weightPerTrooper === source.fields.weightPerTrooper
  )
    return undefined;
  if (
    hasPerTrooperEquipmentMounts(source.fields.equipment) ||
    hasPerTrooperEquipmentMounts(unit.equipment)
  ) {
    return 'per-trooper equipment requires a current breakdown of individual suits.';
  }
  return unchanged
    ? undefined
    : 'suit components have changed since the source measurement.';
}

/** Reuse a source measurement only for the design it describes. Manually
 * supplied per-suit weights can establish a total only for uniform squads. */
export function resolveBattleArmorUnitFallbackWeightTons(
  unit: IBattleArmor,
  source?: IParsedSuitMass,
): number {
  if (source) {
    const issue = battleArmorSourceMassIssue(unit, source);
    if (issue) throw new Error(`Construction weight unavailable: ${issue}`);
  }

  if (!isValidBattleArmorSquadSize(unit.squadSize)) {
    throw new Error(
      `Construction weight unavailable: invalid Battle Armor squad size (${unit.squadSize}; expected integer 1-6 per BLKBattleArmorFile.java:81-84)`,
    );
  }

  if (!Number.isFinite(unit.weightPerTrooper) || unit.weightPerTrooper <= 0) {
    throw new Error(
      `Construction weight unavailable: Battle Armor trooper mass must be a positive finite number (got ${unit.weightPerTrooper} kg)`,
    );
  }

  if (
    source &&
    unit.squadSize === source.fields.squadSize &&
    unit.weightPerTrooper === source.fields.weightPerTrooper
  ) {
    return source.massTotals.totalWeight;
  }
  if (!source && hasPerTrooperEquipmentMounts(unit.equipment)) {
    throw new Error(
      'Construction weight unavailable: per-trooper equipment needs a breakdown of individual suits.',
    );
  }

  const squadMassTons = roundWeightToNearestKg(
    (unit.weightPerTrooper / 1000) * unit.squadSize,
  );
  if (!Number.isFinite(squadMassTons) || squadMassTons <= 0) {
    throw new Error(
      `Construction weight unavailable: derived Battle Armor squad mass is non-finite or non-positive (got ${squadMassTons} t)`,
    );
  }

  return squadMassTons;
}
