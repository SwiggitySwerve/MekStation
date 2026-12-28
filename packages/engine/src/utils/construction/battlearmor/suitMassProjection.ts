/**
 * Battle Armor Editor State -> Pinned BLK Source Projection
 *
 * Projects an editable `BattleArmorState` onto the `BattleArmorBlkSource`
 * consumed by the single pinned `deriveBattleArmorSourceMass` owner, and owns
 * the list of state keys whose mutation invalidates derived suit mass.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `BLKBattleArmorFile.java:69-79,146-156` (exoskeleton, HarJel, Quad turret)
 * - `MiscType.java:11500-11821` (manipulators)
 */

import type { BattleArmorState } from '@/unit-editor/battleArmorState';

import {
  addImpliedBattleArmorLines,
  BA_BLK_MOTION_TYPES,
  battleArmorClanChassisSide,
  formatBattleArmorEquipmentLine,
  partitionBattleArmorBlocks,
} from '@/services/conversion/BlkExportBattleArmor';
import {
  formatBAChassisType,
  formatTechType,
} from '@/services/conversion/BlkExportServiceCore.formatters';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { standardArmorTechLevel } from '@/types/formats/ArmorTechSide';
import {
  BattleArmorChassisType,
  ManipulatorType,
  type IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';

import type { BattleArmorBlkSource } from './sourceHeader';

import {
  resolveBattleArmorArmorSelection,
  resolveBattleArmorSourceArmorTech,
} from './armorSelection';
import { projectBattleArmorSecondaryMPForMass } from './propulsionSync';
import { parseBattleArmorEquipmentLine } from './sourceEquipment';
import {
  resolveBattleArmorMount,
  type BAMountContext,
} from './sourceEquipmentMass';
import { battleArmorWeightClassToCode } from './weightClass';

export type BattleArmorSuitMassStateInput = Pick<
  BattleArmorState,
  | 'techBase'
  | 'rulesLevel'
  | 'chassisType'
  | 'weightClass'
  | 'squadSize'
  | 'motionType'
  | 'groundMP'
  | 'jumpMP'
  | 'umuMP'
  | 'leftManipulator'
  | 'rightManipulator'
  | 'armorType'
  | 'sourceArmorTech'
  | 'baArmorType'
  | 'armorPerTrooper'
  | 'hasTurretMount'
  | 'turretSize'
  | 'hasModularTurret'
  | 'isExoskeleton'
  | 'clanExoWithoutHarJel'
  | 'isModified'
  | 'techBaseMode'
  | 'chassisTechBase'
  | 'librarySource'
> & {
  readonly hasMechanicalJumpBoosters?: boolean;
  readonly equipment: readonly IBattleArmorMountedEquipment[];
};

export type BattleArmorStateProjectionResult =
  | { readonly ok: true; readonly source: BattleArmorBlkSource }
  | { readonly ok: false; readonly reason: string };

const BATTLE_ARMOR_MASS_INPUT_KEYS: ReadonlyArray<keyof BattleArmorState> = [
  'techBase',
  'rulesLevel',
  'techBaseMode',
  'chassisTechBase',
  'chassisType',
  'weightClass',
  'squadSize',
  'motionType',
  'groundMP',
  'jumpMP',
  'umuMP',
  'hasMechanicalJumpBoosters',
  'leftManipulator',
  'rightManipulator',
  'armorType',
  'sourceArmorTech',
  'baArmorType',
  'armorPerTrooper',
  'hasTurretMount',
  'turretSize',
  'hasModularTurret',
  'isExoskeleton',
  'clanExoWithoutHarJel',
  'hasStealthSystem',
  'hasMimeticArmor',
  'hasFireResistantArmor',
  'equipment',
  'librarySource',
];

/** True when a store patch changes a construction input rather than explicit `weightPerTrooper`. */
export function battleArmorPatchAffectsSuitMass(
  patch: Partial<BattleArmorState>,
): boolean {
  if ('weightPerTrooper' in patch) return false;
  return BATTLE_ARMOR_MASS_INPUT_KEYS.some((key) => key in patch);
}

function resolveEquipmentLineWithIdFallback(
  eq: IBattleArmorMountedEquipment,
  context: BAMountContext,
): IBattleArmorMountedEquipment {
  // An item added in the editor names its catalog record. Its display name can
  // belong to another record: "Angel ECM Suite" is the 'Mech item.
  const addedInEditor = eq.sourceRow === null;
  if (
    !eq.equipmentId ||
    eq.equipmentId === eq.name ||
    (eq.equipmentId.includes(':') && !addedInEditor)
  ) {
    return eq;
  }
  const byName = resolveBattleArmorMount(
    parseBattleArmorEquipmentLine(formatBattleArmorEquipmentLine(eq), 0),
    context,
  );
  if (byName.ok && !addedInEditor) return eq;

  const byIdMount: IBattleArmorMountedEquipment = {
    ...eq,
    name: parseBattleArmorEquipmentLine(eq.equipmentId, 0).equipName,
  };
  const byId = resolveBattleArmorMount(
    parseBattleArmorEquipmentLine(formatBattleArmorEquipmentLine(byIdMount), 0),
    context,
  );
  return byId.ok ? byIdMount : eq;
}

/** Project editable `BattleArmorState` into `BattleArmorBlkSource` or an explicit limitation. */
export function projectBattleArmorStateToBlkSource(
  state: BattleArmorSuitMassStateInput,
): BattleArmorStateProjectionResult {
  const weightClassCode = battleArmorWeightClassToCode(state.weightClass);
  if (weightClassCode === undefined) {
    return {
      ok: false,
      reason: `Unsupported Battle Armor weight class "${String(state.weightClass)}"`,
    };
  }

  const isClanChassis = battleArmorClanChassisSide(state);
  if (isClanChassis === undefined) {
    return {
      ok: false,
      reason:
        'Mixed Tech Battle Armor requires an explicit chassis side (Inner Sphere or Clan) to calculate suit mass',
    };
  }
  const isMixedTech = state.techBaseMode === TechBaseMode.MIXED;
  const blkType = !isMixedTech
    ? formatTechType(state.techBase, state.rulesLevel)
    : isClanChassis
      ? 'Mixed (Clan Chassis)'
      : 'Mixed (IS Chassis)';

  const motionType = BA_BLK_MOTION_TYPES.get(state.motionType);
  if (!motionType) {
    return {
      ok: false,
      reason: `Unsupported Battle Armor motion type "${String(state.motionType)}" for mass calculation`,
    };
  }

  const rawTags: Record<string, string | string[]> = {};

  if (
    state.chassisType === BattleArmorChassisType.QUAD &&
    state.hasTurretMount
  ) {
    let resolvedTurretSize: number | undefined;
    let resolvedModular = false;
    if (state.turretSize !== undefined && state.turretSize > 0) {
      resolvedTurretSize = state.turretSize;
      resolvedModular = state.hasModularTurret ?? false;
    } else if (
      !state.isModified &&
      state.librarySource?.turretSize !== undefined &&
      state.librarySource.turretSize > 0
    ) {
      resolvedTurretSize = state.librarySource.turretSize;
      resolvedModular = state.librarySource.hasModularTurret ?? false;
    } else {
      return {
        ok: false,
        reason:
          'Quad Battle Armor with a turret mount requires an explicit turret slot capacity to compute suit mass',
      };
    }
    rawTags['Turret'] =
      `${resolvedModular ? 'Modular' : 'Standard'}:${resolvedTurretSize}`;
  }

  const isExoskeleton =
    state.isExoskeleton ?? state.librarySource?.isExoskeleton ?? false;
  const clanExoWithoutHarJel =
    state.clanExoWithoutHarJel ??
    state.librarySource?.clanExoWithoutHarJel ??
    false;
  if (isExoskeleton) {
    rawTags['exoskeleton'] = 'true';
  }
  if (clanExoWithoutHarJel) {
    rawTags['clan_exo_without_harjel'] = 'true';
  }

  const fallbackPrefix: 'Clan ' | 'IS ' =
    !isMixedTech && blkType === 'Clan Level 2' ? 'Clan ' : 'IS ';

  const normalizedEquipment = state.equipment.map((eq) =>
    resolveEquipmentLineWithIdFallback(eq, {
      weightClass: weightClassCode,
      isClanChassis,
      isMixedTech,
      fallbackPrefix,
    }),
  );

  const partitionErrors: string[] = [];
  const { blocks, blockOrder } = partitionBattleArmorBlocks(
    normalizedEquipment,
    isClanChassis,
    state.squadSize,
    partitionErrors,
  );
  if (partitionErrors.length > 0) {
    return { ok: false, reason: partitionErrors.join('; ') };
  }

  const lifter = addImpliedBattleArmorLines(state, blocks, blockOrder[0]).find(
    ({ type }) => type === ManipulatorType.CARGO_LIFTER,
  );
  if (lifter)
    return {
      ok: false,
      reason: `${lifter.arm} Cargo Lifter manipulator requires an explicit lift capacity (:SIZE:) to compute suit mass`,
    };

  const { armorTypeCode, armorEdited } =
    resolveBattleArmorArmorSelection(state);
  const armorTech =
    resolveBattleArmorSourceArmorTech(state, armorEdited) ??
    standardArmorTechLevel(
      isClanChassis ? TechBase.CLAN : TechBase.INNER_SPHERE,
    );

  const jumpingMP = projectBattleArmorSecondaryMPForMass(state);

  return {
    ok: true,
    source: {
      unitType: 'BattleArmor',
      type: blkType,
      chassis: formatBAChassisType(state.chassisType),
      motionType,
      cruiseMP: state.groundMP,
      jumpingMP,
      armor: [state.armorPerTrooper],
      armorType: armorTypeCode,
      armorTech,
      trooperCount: state.squadSize,
      weightClass: weightClassCode,
      equipmentByLocation: blocks,
      rawTags,
    },
  };
}
