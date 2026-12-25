/**
 * Battle Armor BLK exporter.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BattleArmor.java:79-91,290-303,338-340` (`Point` for Clan vs `Squad` for IS, `Trooper 1..6`)
 * - `BLKFile.java:752-753,971-974,1039-1059,1145-1166,1499-1535`
 * - `BLKBattleArmorFile.java:69-162,169-254`
 * - `EquipmentType.java:113-123` (`T_ARMOR_BA_STANDARD = 28` .. `T_ARMOR_BA_REACTIVE = 38`)
 * - `EntityMovementMode.java:256-305` (`Leg` for foot, `Jump`, `VTOL`, `UMU`)
 */

import type {
  IBattleArmor,
  IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import type { BattleArmorState } from '@/unit-editor/battleArmorState';

import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BattleArmorChassisType } from '@/types/unit/PersonnelInterfaces';
import {
  resolveBattleArmorArmorSelection,
  resolveBattleArmorSourceArmorTech,
} from '@/utils/construction/battlearmor/armorSelection';
import { unmountedManipulators } from '@/utils/construction/battlearmor/manipulators';
import {
  BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME,
  deduplicateBattleArmorSlotlessMotiveLines,
  projectBattleArmorSecondaryMPForMass,
  shouldSynthesizeMechanicalJumpBooster,
} from '@/utils/construction/battlearmor/propulsionSync';
import {
  battleArmorEquipmentBlock,
  battleArmorLocationMountLoc,
  battleArmorMountLocToken,
  parseBattleArmorEquipmentLine,
  type BAMountLoc,
} from '@/utils/construction/battlearmor/sourceEquipment';

import type { IBlkExportResult } from './BlkExportServiceCore.types';

import {
  extractBlkIdentity,
  validateBlkLine,
  writeBlkCommonHeader,
} from './BlkExportCommon';
import {
  formatArmorTechCode,
  formatBAChassisType,
  formatBAWeightClass,
} from './BlkExportServiceCore.formatters';
import { tag } from './BlkExportServiceCore.writers';

export type ExportableBattleArmorUnit = BattleArmorState | IBattleArmor;

/**
 * Resolve Clan vs IS chassis side for Battle Armor (`BattleArmor.java:79-91,338-340`).
 * Refuses Mixed Tech BA with unknown chassis side instead of guessing Point vs Squad.
 */
function resolveBattleArmorClanChassis(
  unit: ExportableBattleArmorUnit,
  errors: string[],
): boolean {
  const techBaseMode = 'techBaseMode' in unit ? unit.techBaseMode : undefined;
  const chassisTechBase =
    'chassisTechBase' in unit ? unit.chassisTechBase : undefined;
  const libraryClanChassis =
    'librarySource' in unit ? unit.librarySource?.clanChassis : undefined;

  if (techBaseMode === TechBaseMode.MIXED) {
    if (chassisTechBase !== undefined) {
      return chassisTechBase === TechBase.CLAN;
    }
    if (typeof libraryClanChassis === 'boolean') {
      return libraryClanChassis;
    }
    errors.push(
      'Mixed Tech Battle Armor requires an explicit chassis side (Inner Sphere or Clan) to choose <Squad Equipment> vs <Point Equipment>',
    );
    return false;
  }
  return unit.techBase === TechBase.CLAN;
}

/**
 * Format Battle Armor motion_type per MegaMek `EntityMovementMode.parseFromString`
 * (`EntityMovementMode.java:256-305`): Foot -> Leg (MegaMek rejects "Foot").
 */
function resolveBattleArmorMotionType(
  motionType: SquadMotionType,
  errors: string[],
): string {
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
      errors.push(
        `Unsupported Battle Armor motion_type for BLK export: ${motionType}`,
      );
      return 'Leg';
  }
}

/**
 * Format one BA equipment line in MegaMek `BLKFile.encodeEquipmentLine` order
 * (`BLKFile.java:1499-1535`), combining qualifiers from `name` and (when encoded
 * by `smallUnitDefinitionMapper.ts` or by the editor's add, `sourceRow: null`)
 * `equipmentId` without duplication.
 */
export function formatBattleArmorEquipmentLine(
  eq: IBattleArmorMountedEquipment,
): string {
  const parsedName = parseBattleArmorEquipmentLine(eq.name, 0);
  const idHasEncodedQualifiers =
    typeof eq.equipmentId === 'string' &&
    (eq.sourceRow === null || eq.equipmentId.startsWith(`${eq.name}:`));
  const parsedId = idHasEncodedQualifiers
    ? parseBattleArmorEquipmentLine(eq.equipmentId, 0)
    : undefined;

  const baseName = parsedName.equipName || eq.name;
  const dwp = parsedName.dwpMounted || (parsedId?.dwpMounted ?? false);
  const sswm = parsedName.sswMounted || (parsedId?.sswMounted ?? false);
  const apm =
    eq.isAPMount || parsedName.apmMounted || (parsedId?.apmMounted ?? false);
  const shots = parsedName.shots ?? parsedId?.shots;
  const hasSize =
    parsedName.hasExplicitSize || (parsedId?.hasExplicitSize ?? false);
  const size = parsedName.hasExplicitSize
    ? parsedName.size
    : (parsedId?.size ?? 0);

  // Explicit suit-mount location (Body/LA/RA/TU) takes precedence; when stored
  // as Squad/unspecified (e.g., native handler output), retain parsed suffix.
  const locationMountLoc = battleArmorLocationMountLoc(eq.location);
  const mountLoc: BAMountLoc =
    locationMountLoc !== 'NONE'
      ? locationMountLoc
      : eq.isTurretMounted
        ? 'TU'
        : parsedName.mountLoc;

  let line = baseName;
  if (dwp) line += ':DWP';
  if (sswm) line += ':SSWM';
  if (apm) line += ':APM';
  line += battleArmorMountLocToken(mountLoc);
  if (shots !== undefined) line += `:Shots${shots}#`;
  // MegaMek writes the size as a Java double, so a whole size keeps `.0`.
  if (hasSize) {
    line += `:SIZE:${Number.isInteger(size) ? size?.toFixed(1) : size}`;
  }
  return line;
}

/**
 * Partition BA equipment into squad/point block, per-trooper blocks, and
 * slotless equipment (`BLKFile.java:1039-1059`, `BattleArmor.java:79-91`).
 */
export function partitionBattleArmorBlocks(
  equipment: readonly IBattleArmorMountedEquipment[] | undefined,
  isClanChassis: boolean,
  squadSize: number,
  errors: string[],
): {
  readonly blockOrder: readonly [string, ...string[]];
  readonly blocks: Record<string, string[]>;
  readonly slotless: string[];
} {
  const squadBlock = isClanChassis ? 'Point' : 'Squad';
  const blockOrder: [string, ...string[]] = [
    squadBlock,
    ...Array.from({ length: squadSize }, (_, idx) => `Trooper ${idx + 1}`),
  ];
  const blocks: Record<string, string[]> = {};
  const slotless: string[] = [];

  for (const eq of equipment ?? []) {
    const rawUnitLoc = eq.unitLocation?.trim();
    const block = battleArmorEquipmentBlock(rawUnitLoc || undefined);
    if (block?.kind === 'slotless') {
      // BLKFile.java:1043-1055: slotless equipment uses bare internal name only.
      const base =
        parseBattleArmorEquipmentLine(eq.name, 0).equipName || eq.name;
      validateBlkLine(base, 'Battle Armor slotless equipment', errors);
      slotless.push(base);
      continue;
    }

    if (!block) {
      errors.push(
        `Unsupported Battle Armor unitLocation "${rawUnitLoc}" for "${eq.name}"`,
      );
      continue;
    }
    let targetBlock = squadBlock;
    if (block.kind === 'trooper') {
      if (block.index < 1 || block.index > squadSize) {
        errors.push(
          `Battle Armor equipment "${eq.name}" targets Trooper ${block.index}, outside squadSize ${squadSize}`,
        );
        continue;
      }
      targetBlock = `Trooper ${block.index}`;
    }

    const line = formatBattleArmorEquipmentLine(eq);
    validateBlkLine(line, 'Battle Armor equipment', errors);
    (blocks[targetBlock] ??= []).push(line);
  }

  return { blockOrder, blocks, slotless };
}

export function exportBattleArmorUnit(
  unit: ExportableBattleArmorUnit,
): IBlkExportResult {
  const errors: string[] = [];
  const lines: string[] = [];

  try {
    const identity = extractBlkIdentity(unit);
    const isClanChassis = resolveBattleArmorClanChassis(unit, errors);
    const motionStr = resolveBattleArmorMotionType(unit.motionType, errors);

    if (
      !Number.isInteger(unit.squadSize) ||
      unit.squadSize < 1 ||
      unit.squadSize > 6
    ) {
      errors.push(
        `Unsupported Battle Armor squadSize: expected integer 1..6, got ${unit.squadSize}`,
      );
    }

    const { blockOrder, blocks, slotless } = partitionBattleArmorBlocks(
      unit.equipment,
      isClanChassis,
      unit.squadSize,
      errors,
    );
    const squadBlock = blockOrder[0];
    for (const { line } of unmountedManipulators(
      unit,
      (blocks[squadBlock] ?? []).map((line) => ({ equipmentId: line })),
    ))
      (blocks[squadBlock] ??= []).push(line);
    if (shouldSynthesizeMechanicalJumpBooster(unit)) {
      if (!blocks[squadBlock]) blocks[squadBlock] = [];
      blocks[squadBlock].push(
        `${BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME}:Body`,
      );
    }

    const isModified = 'isModified' in unit ? unit.isModified : false;
    const librarySource =
      'librarySource' in unit ? unit.librarySource : undefined;

    // Resolve Quad turret metadata before returning errors so missing capacity
    // on an active turret mount is explicitly refused (BLKBattleArmorFile.java:146-156).
    let resolvedTurretSize: number | undefined;
    let resolvedModularTurret = false;
    if (unit.chassisType === BattleArmorChassisType.QUAD) {
      if (!unit.hasTurretMount) {
        resolvedTurretSize = 0;
      } else if (unit.turretSize !== undefined) {
        resolvedTurretSize = unit.turretSize;
        resolvedModularTurret = unit.hasModularTurret ?? false;
      } else if (
        !isModified &&
        librarySource?.turretSize !== undefined &&
        librarySource.turretSize > 0
      ) {
        resolvedTurretSize = librarySource.turretSize;
        resolvedModularTurret = librarySource.hasModularTurret ?? false;
      } else {
        errors.push(
          'Quad Battle Armor with a turret mount requires an explicit turret slot capacity for BLK export (BLKBattleArmorFile.java:146-156)',
        );
      }
    }

    if (errors.length > 0) {
      return { success: false, errors };
    }

    const weightClass =
      'baWeightClass' in unit ? unit.baWeightClass : unit.weightClass;
    const groundMP =
      'groundMP' in unit ? unit.groundMP : unit.movement.groundMP;
    // BLKFile.java:1162 & BLKBattleArmorFile.java:118-120: MegaMek stores all
    // secondary BA MP (Jump, VTOL, and UMU) in <jumpingMP>, never <umump>.
    const secondaryMP = projectBattleArmorSecondaryMPForMass(unit);

    const { armorTypeCode, armorEdited } =
      resolveBattleArmorArmorSelection(unit);

    // Armor tech level (BLKFile.java:973): never reuse stale sourceArmorTech or
    // librarySource tech level after an armor change.
    const resolvedSourceArmorTech = resolveBattleArmorSourceArmorTech(
      unit,
      armorEdited,
    );
    const armorTechValue =
      resolvedSourceArmorTech !== undefined
        ? String(resolvedSourceArmorTech)
        : formatArmorTechCode(
            isClanChassis ? TechBase.CLAN : TechBase.INNER_SPHERE,
          );

    writeBlkCommonHeader(lines, 'BattleArmor', identity, { includeRole: true });

    lines.push(tag('chassis', formatBAChassisType(unit.chassisType)));
    lines.push(tag('Trooper Count', unit.squadSize.toString()));
    lines.push(tag('weightclass', formatBAWeightClass(weightClass)));

    // Preserve exoskeleton / HarJel / turret source facts when valid on current chassis
    const isExoskeleton =
      ('isExoskeleton' in unit && unit.isExoskeleton !== undefined
        ? unit.isExoskeleton
        : librarySource?.isExoskeleton) ?? false;
    const clanExoWithoutHarJel =
      ('clanExoWithoutHarJel' in unit && unit.clanExoWithoutHarJel !== undefined
        ? unit.clanExoWithoutHarJel
        : librarySource?.clanExoWithoutHarJel) ?? false;
    if (isExoskeleton) {
      lines.push(tag('exoskeleton', 'true'));
      if (isClanChassis && clanExoWithoutHarJel) {
        lines.push(tag('clan_exo_without_harjel', 'true'));
      }
    }
    if (
      unit.chassisType === BattleArmorChassisType.QUAD &&
      resolvedTurretSize !== undefined &&
      resolvedTurretSize > 0
    ) {
      const prefix = resolvedModularTurret ? 'Modular:' : 'Standard:';
      lines.push(tag('turret', `${prefix}${resolvedTurretSize}`));
    }
    lines.push('');

    lines.push(tag('motion_type', motionStr));
    lines.push(tag('cruiseMP', groundMP.toString()));
    if (secondaryMP > 0) {
      lines.push(tag('jumpingMP', secondaryMP.toString()));
    }
    lines.push('');

    lines.push(tag('armor_type', armorTypeCode.toString()));
    lines.push(tag('armor_tech', armorTechValue));
    lines.push(tag('armor', unit.armorPerTrooper.toString()));
    lines.push('');

    for (const block of blockOrder) {
      const items = blocks[block];
      if (items && items.length > 0) {
        lines.push(tag(`${block} Equipment`, items.join('\n')));
        lines.push('');
      }
    }

    const exportedSlotless =
      deduplicateBattleArmorSlotlessMotiveLines(slotless);
    if (exportedSlotless.length > 0) {
      lines.push(tag('slotless_equipment', exportedSlotless.join('\n')));
      lines.push('');
    }

    return {
      success: true,
      content: lines.join('\n'),
      errors,
    };
  } catch (e) {
    errors.push(`Battle Armor export error: ${e}`);
    return { success: false, errors };
  }
}
