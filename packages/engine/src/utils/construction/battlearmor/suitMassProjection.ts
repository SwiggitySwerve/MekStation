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
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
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
import {
  battleArmorArmManipulators,
  manipulatorTypeToInternalName,
} from './manipulators';
import {
  BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME,
  projectBattleArmorSecondaryMPForMass,
  shouldSynthesizeMechanicalJumpBooster,
} from './propulsionSync';
import { parseBattleArmorEquipmentLine } from './sourceEquipment';
import { resolveBattleArmorMount } from './sourceEquipmentMass';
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

function resolveStateMotionString(
  motionType: SquadMotionType,
): string | undefined {
  switch (motionType) {
    case SquadMotionType.FOOT:
      return 'Leg';
    case SquadMotionType.JUMP:
      return 'Jump';
    case SquadMotionType.VTOL:
      return 'VTOL';
    case SquadMotionType.UMU:
      return 'UMU';
    default:
      return undefined;
  }
}

function resolveEquipmentLineWithIdFallback(
  eq: IBattleArmorMountedEquipment,
  context: {
    readonly weightClass: number;
    readonly isClanChassis: boolean;
    readonly isMixedTech: boolean;
    readonly fallbackPrefix: 'Clan ' | 'IS ';
  },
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

  let isClanChassis: boolean;
  let isMixedTech = false;
  let blkType: string;
  if (state.techBaseMode === TechBaseMode.MIXED) {
    isMixedTech = true;
    if (state.chassisTechBase !== undefined) {
      isClanChassis = state.chassisTechBase === TechBase.CLAN;
    } else if (typeof state.librarySource?.clanChassis === 'boolean') {
      isClanChassis = state.librarySource.clanChassis;
    } else {
      return {
        ok: false,
        reason:
          'Mixed Tech Battle Armor requires an explicit chassis side (Inner Sphere or Clan) to calculate suit mass',
      };
    }
    blkType = isClanChassis ? 'Mixed (Clan Chassis)' : 'Mixed (IS Chassis)';
  } else {
    isClanChassis = state.techBase === TechBase.CLAN;
    blkType = formatTechType(state.techBase, state.rulesLevel);
  }

  const motionType = resolveStateMotionString(state.motionType);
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
  const { blocks } = partitionBattleArmorBlocks(
    normalizedEquipment,
    isClanChassis,
    state.squadSize,
    partitionErrors,
  );
  if (partitionErrors.length > 0) {
    return { ok: false, reason: partitionErrors.join('; ') };
  }

  const squadBlockKey = isClanChassis ? 'Point' : 'Squad';
  if (state.chassisType === BattleArmorChassisType.BIPED) {
    const existingSquadLines = blocks[squadBlockKey] ?? [];
    const existingArms = battleArmorArmManipulators(
      existingSquadLines.map((line) => ({ equipmentId: line })),
    );
    const armSelections = [
      {
        selected: state.leftManipulator,
        mounted: existingArms.leftArm,
        tag: ':LA',
        label: 'Left arm',
      },
      {
        selected: state.rightManipulator,
        mounted: existingArms.rightArm,
        tag: ':RA',
        label: 'Right arm',
      },
    ] as const;

    for (const arm of armSelections) {
      if (arm.selected === ManipulatorType.NONE || arm.mounted !== null) {
        continue;
      }
      if (arm.selected === ManipulatorType.CARGO_LIFTER) {
        return {
          ok: false,
          reason: `${arm.label} Cargo Lifter manipulator requires an explicit lift capacity (:SIZE:) to compute suit mass`,
        };
      }
      const internalName = manipulatorTypeToInternalName(arm.selected);
      if (!internalName) {
        return {
          ok: false,
          reason: `${arm.label} manipulator "${String(arm.selected)}" has no pinned mass mapping`,
        };
      }
      if (!blocks[squadBlockKey]) blocks[squadBlockKey] = [];
      blocks[squadBlockKey].push(`${internalName}${arm.tag}`);
    }
  }

  if (shouldSynthesizeMechanicalJumpBooster(state)) {
    if (!blocks[squadBlockKey]) blocks[squadBlockKey] = [];
    blocks[squadBlockKey].push(
      `${BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME}:Body`,
    );
  }

  const { armorTypeCode, armorEdited } = resolveBattleArmorArmorSelection(
    state,
    { normalizeLegacyZeroToStandard: true },
  );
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
