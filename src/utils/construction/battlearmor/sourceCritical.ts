/**
 * Pinned Battle Armor critical-slot, unallocated-equipment, dedicated-carrier,
 * and manipulator validation boundary adapters for `IBlkDocument` and `IBattleArmor`.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKBattleArmorFile.java:146-169,210-291`, `BLKFile.java:404-478`
 * - `BattleArmor.java:274-276,404-409,1640-1759`
 * - `TestBattleArmor.java:662-1030,1412-1441`
 */

import { readBlkFieldLines } from '@/services/conversion/blkConstructionFields';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums';
import {
  BattleArmorChassisType,
  type IBattleArmor,
} from '@/types/unit/PersonnelInterfaces';

import {
  resolveBattleArmorCriticalMount,
  type BACriticalMountContext,
  type ResolvedBACriticalMount,
} from './sourceCriticalCatalog';
import {
  evaluateBattleArmorCriticalsCore,
  getBattleArmorMountSlotCapacities,
  type BattleArmorCriticalIssue,
  type BattleArmorCriticalRuleCode,
  type BattleArmorLocationCapacities,
  type BattleArmorSourceCriticalResult,
} from './sourceCriticalRules';
import {
  parseBattleArmorEquipmentLine,
  type BAMountLoc,
  type ParsedBAMountLine,
} from './sourceEquipment';
import {
  parseBattleArmorBlkHeader,
  type BattleArmorBlkSource,
} from './sourceHeader';
import {
  BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE,
  battleArmorWeightClassToCode,
} from './weightClass';

export {
  getBattleArmorMountSlotCapacities,
  type BattleArmorCriticalIssue,
  type BattleArmorCriticalRuleCode,
  type BattleArmorLocationCapacities,
  type BattleArmorSourceCriticalResult,
};

const BA_LOCATION_TO_MOUNT_LOC: Readonly<
  Record<BattleArmorLocation, BAMountLoc>
> = {
  [BattleArmorLocation.SQUAD]: 'NONE',
  [BattleArmorLocation.BODY]: 'BODY',
  [BattleArmorLocation.LEFT_ARM]: 'LA',
  [BattleArmorLocation.RIGHT_ARM]: 'RA',
  [BattleArmorLocation.TURRET]: 'TU',
  // BLKBattleArmorFile.java:202-242 has no leg mount token.
  [BattleArmorLocation.LEFT_LEG]: 'NONE',
  [BattleArmorLocation.RIGHT_LEG]: 'NONE',
};

/** Parse one `<slotless_equipment>` line (`BLKFile.java:425-475`) at `LOC_NONE` (-1). */
function parseSlotlessBattleArmorLine(rawLine: string): ParsedBAMountLine {
  let equipName = rawLine.trim();
  let shots: number | undefined;
  let parseError: string | undefined;

  const shotsIndex = equipName.indexOf(':Shots');
  if (shotsIndex > 0) {
    const shotsEnd = equipName.indexOf('#', shotsIndex);
    if (shotsEnd <= 0) {
      parseError = `${rawLine}: malformed :Shots<n># qualifier in slotless_equipment`;
    } else {
      const numStr = equipName.slice(shotsIndex + ':Shots'.length, shotsEnd);
      const parsedShots = Number.parseInt(numStr, 10);
      if (!/^[+-]?\d+$/.test(numStr) || !Number.isFinite(parsedShots)) {
        parseError = `${rawLine}: non-integer :Shots qualifier in slotless_equipment`;
      } else {
        shots = parsedShots;
      }
      equipName = equipName.slice(0, shotsIndex);
    }
  }

  equipName = equipName
    .replaceAll(':Body', '')
    .replaceAll(':LA', '')
    .replaceAll(':RA', '')
    .replaceAll(':TU', '')
    .replaceAll(':OMNI', '')
    .trim();

  return {
    rawLine,
    entityLocation: -1,
    mountLoc: 'NONE',
    dwpMounted: false,
    sswMounted: false,
    apmMounted: false,
    shots,
    size: 0,
    hasExplicitSize: false,
    equipName,
    ...(parseError ? { parseError } : {}),
  };
}

/**
 * Pure pinned Battle Armor critical-slot, unallocated-equipment, carrier, and
 * manipulator validator taking a parsed `IBlkDocument` (`BattleArmorBlkSource`).
 */
export function validateBattleArmorSourceCriticals(
  document: BattleArmorBlkSource,
): BattleArmorSourceCriticalResult {
  const headerResult = parseBattleArmorBlkHeader(document);
  if (!headerResult.ok) {
    return {
      isValid: true,
      issues: [],
      errors: [],
      gaps: [headerResult.unavailable],
      unresolved: [],
      unavailable: headerResult.unavailable,
    };
  }

  const h = headerResult.header;
  const headerGaps: string[] = [];
  if (h.squadSize === undefined) {
    headerGaps.push(h.squadSizeGap ?? 'Missing BattleArmor Trooper Count');
  }
  if (h.weightClass === undefined) {
    headerGaps.push(h.weightClassGap ?? 'Missing BattleArmor weightclass');
  }
  if (h.isQuad === undefined) {
    headerGaps.push('Missing or unsupported BattleArmor chassis');
  }
  if (
    h.squadSize === undefined ||
    h.weightClass === undefined ||
    h.isQuad === undefined
  ) {
    return {
      isValid: true,
      issues: [],
      errors: [],
      gaps: headerGaps,
      unresolved: [],
      unavailable: headerGaps[0],
    };
  }

  if (h.turretGap) headerGaps.push(h.turretGap);

  const equipByLocLower = new Map<string, readonly string[]>();
  for (const [key, lines] of Object.entries(
    document.equipmentByLocation ?? {},
  )) {
    equipByLocLower.set(key.trim().toLowerCase(), lines);
  }

  const context: BACriticalMountContext = {
    weightClass: h.weightClass,
    isClanChassis: h.isClanChassis,
    isMixedTech: h.isMixedTech,
    fallbackPrefix: h.fallbackPrefix,
  };

  const resolvedMounts: ResolvedBACriticalMount[] = [];
  const unresolved: string[] = [];

  const squadLocationName = h.isClanChassis ? 'point' : 'squad';
  for (let loc = 0; loc <= h.squadSize; loc++) {
    const blockKey = loc === 0 ? squadLocationName : `trooper ${loc}`;
    for (const rawLine of equipByLocLower.get(blockKey) ?? []) {
      const parsedLine = parseBattleArmorEquipmentLine(rawLine, loc);
      if (!parsedLine.equipName && !parsedLine.parseError) continue;
      const res = resolveBattleArmorCriticalMount(parsedLine, context);
      if (res.ok) resolvedMounts.push(res.mount);
      else unresolved.push(res.reason);
    }
  }

  // BLKFile.java:404-478: slotless_equipment loads at LOC_NONE (-1), MOUNT_LOC_NONE.
  for (const rawLine of readBlkFieldLines(
    document.rawTags,
    'slotless_equipment',
  )) {
    const parsedLine = parseSlotlessBattleArmorLine(rawLine);
    if (!parsedLine.equipName && !parsedLine.parseError) continue;
    const res = resolveBattleArmorCriticalMount(parsedLine, context);
    if (res.ok) resolvedMounts.push(res.mount);
    else unresolved.push(res.reason);
  }

  if (unresolved.length > 0) {
    headerGaps.push(
      `Unresolved critical-slot metadata for ${unresolved.length} equipment line(s)`,
    );
  }

  return evaluateBattleArmorCriticalsCore({
    squadSize: h.squadSize,
    weightClass: h.weightClass,
    isQuad: h.isQuad,
    isClanChassis: h.isClanChassis,
    turretCapacity: h.turretCapacity ?? null,
    modularTurret: h.modularTurret,
    mounts: resolvedMounts,
    unresolved,
    initialGaps: headerGaps,
  });
}

/**
 * Projection adapter for `IBattleArmor` (`validateBattleArmorSource` in `validation.ts`).
 *
 * Flags missing source-BLK fields (`turretCapacity`, `modularTurret`, mixed-chassis
 * side) as explicit gaps rather than inventing `turretCapacity = 0` on Quads.
 */
export function validateBattleArmorUnitCriticals(
  unit: IBattleArmor,
): BattleArmorSourceCriticalResult {
  const squadSize = Math.max(1, Math.min(6, Math.trunc(unit.squadSize || 1)));
  const weightClass =
    battleArmorWeightClassToCode(unit.baWeightClass) ??
    BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE;
  const isQuad = unit.chassisType === BattleArmorChassisType.QUAD;
  const isClanChassis = unit.techBase === TechBase.CLAN;
  const native =
    unit.nativePersonnelConstruction &&
    parseBattleArmorBlkHeader(unit.nativePersonnelConstruction);

  const gaps: string[] = [];
  const hasTurretMountLines = unit.equipment.some(
    (m) =>
      m.equipmentId.includes(':TU') ||
      m.location === BattleArmorLocation.TURRET,
  );
  if (isQuad || hasTurretMountLines || unit.hasTurretMount) {
    gaps.push(
      'IBattleArmor lacks <Turret> capacity/modularity metadata; pass IBlkDocument to validateBattleArmorSourceCriticals for turret slot and quad turret body-deduction checks',
    );
  }

  const context: BACriticalMountContext = {
    weightClass,
    isClanChassis,
    isMixedTech: native?.ok === true && native.header.isMixedTech,
    fallbackPrefix: native?.ok
      ? native.header.fallbackPrefix
      : isClanChassis
        ? 'Clan '
        : 'IS ',
  };

  const resolvedMounts: ResolvedBACriticalMount[] = [];
  const unresolved: string[] = [];

  for (const mount of unit.equipment) {
    let entityLocation: number | undefined;
    if (mount.unitLocation === undefined) {
      entityLocation = 0;
    } else {
      const locLower = mount.unitLocation.trim().toLowerCase();
      if (locLower === 'squad' || locLower === 'point') {
        entityLocation = 0;
      } else if (locLower === 'none') {
        entityLocation = -1;
      } else {
        const trooperMatch = /^trooper\s+(\d+)$/.exec(locLower);
        if (trooperMatch) {
          const trooperNum = Number.parseInt(trooperMatch[1], 10);
          if (trooperNum >= 1 && trooperNum <= squadSize) {
            entityLocation = trooperNum;
          }
        }
      }
    }

    // Ignore non-MegaMek block keys (e.g. legacy mock helpers with literal "Squad Equipment").
    if (entityLocation === undefined) continue;

    let parsedLine =
      entityLocation === -1
        ? parseSlotlessBattleArmorLine(mount.equipmentId)
        : parseBattleArmorEquipmentLine(mount.equipmentId, entityLocation);

    // Direct IBattleArmor callers without BLK suffixes may specify mount.location directly.
    if (
      mount.unitLocation === undefined &&
      parsedLine.mountLoc === 'NONE' &&
      mount.location !== BattleArmorLocation.SQUAD
    ) {
      parsedLine = {
        ...parsedLine,
        mountLoc: BA_LOCATION_TO_MOUNT_LOC[mount.location],
      };
    }

    if (!parsedLine.equipName && !parsedLine.parseError) continue;
    const res = resolveBattleArmorCriticalMount(parsedLine, context);
    if (res.ok) resolvedMounts.push(res.mount);
    else unresolved.push(res.reason);
  }

  if (unresolved.length > 0) {
    gaps.push(
      `Unresolved critical-slot metadata for ${unresolved.length} equipment line(s)`,
    );
  }

  return evaluateBattleArmorCriticalsCore({
    squadSize,
    weightClass,
    isQuad,
    isClanChassis,
    // IBattleArmor does not carry <Turret> size; omit rather than assume 0 on Quads.
    turretCapacity: isQuad || hasTurretMountLines ? null : 0,
    modularTurret: false,
    mounts: resolvedMounts,
    unresolved,
    initialGaps: gaps,
  });
}
