/**
 * Pinned Battle Armor critical-slot, unallocated-equipment, dedicated-carrier,
 * and manipulator validation boundary adapters for `IBlkDocument` and `IBattleArmor`.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKBattleArmorFile.java:146-169,210-291`, `BLKFile.java:404-478`
 * - `BattleArmor.java:274-276,404-409,1640-1759`
 * - `TestBattleArmor.java:662-1030,1412-1441`
 */

import type { BattleArmorState } from '@/unit-editor/battleArmorState';

import { readBlkFieldLines } from '@/services/conversion/blkConstructionFields';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums';
import {
  BattleArmorChassisType,
  type IBattleArmor,
  type IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import { plural } from '@/utils/formatting/plural';

import type { BAMountContext } from './sourceEquipmentMass';

import { stripBattleArmorMountQualifiers } from './libraryMapping';
import {
  buildBattleArmorCarrierLinks,
  type ActiveMountLoc,
} from './sourceCriticalCarriers';
import {
  resolveBattleArmorCriticalMount,
  type ResolvedBACriticalMount,
} from './sourceCriticalCatalog';
import {
  battleArmorTrooperWeaponLimits,
  evaluateBattleArmorCriticalsCore,
  getBattleArmorMountSlotCapacities,
  type BattleArmorSourceCriticalResult,
  type BattleArmorWeaponLimit,
} from './sourceCriticalRules';
import {
  battleArmorEquipmentBlock,
  battleArmorLocationMountLoc,
  battleArmorMountLocToken,
  parseBattleArmorEquipmentLine,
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

export { getBattleArmorMountSlotCapacities };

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

  const context: BAMountContext = {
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
      `Unresolved critical-slot metadata for ${plural(unresolved.length, 'equipment line')}`,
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

/** The suit facts that mount resolution and the slot rules read. */
function unitCriticalShape(unit: {
  readonly squadSize: number;
  readonly weightClass: string;
  readonly chassisType: BattleArmorChassisType;
  readonly techBase: TechBase;
}) {
  return {
    squadSize: Math.max(1, Math.min(6, Math.trunc(unit.squadSize || 1))),
    weightClass:
      battleArmorWeightClassToCode(unit.weightClass) ??
      BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE,
    isQuad: unit.chassisType === BattleArmorChassisType.QUAD,
    isClanChassis: unit.techBase === TechBase.CLAN,
  };
}

/** Resolve a unit's mounts to the critical-slot facts the rules count. */
function resolveUnitMounts(
  equipment: readonly IBattleArmorMountedEquipment[],
  squadSize: number,
  context: BAMountContext,
): {
  readonly resolvedMounts: ResolvedBACriticalMount[];
  readonly unresolved: string[];
} {
  const resolvedMounts: ResolvedBACriticalMount[] = [];
  const unresolved: string[] = [];

  for (const mount of equipment) {
    let entityLocation: number | undefined;
    const block = battleArmorEquipmentBlock(mount.unitLocation);
    if (block?.kind === 'squad') {
      entityLocation = 0;
    } else if (block?.kind === 'slotless') {
      entityLocation = -1;
    } else if (
      block?.kind === 'trooper' &&
      block.index >= 1 &&
      block.index <= squadSize
    ) {
      entityLocation = block.index;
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
        // BLKBattleArmorFile.java:215-227 has no leg mount token.
        mountLoc: battleArmorLocationMountLoc(mount.location),
      };
    }

    if (!parsedLine.equipName && !parsedLine.parseError) continue;
    const res = resolveBattleArmorCriticalMount(parsedLine, context);
    if (res.ok) resolvedMounts.push(res.mount);
    else unresolved.push(res.reason);
  }

  return { resolvedMounts, unresolved };
}

/**
 * The editor keeps a mount's suit place in `location` and leaves its line
 * without the token the rules read, also where `unitLocation` names a block.
 */
function withSuitPlaceToken(
  mount: IBattleArmorMountedEquipment,
): IBattleArmorMountedEquipment {
  const token = battleArmorMountLocToken(
    battleArmorLocationMountLoc(mount.location),
  );
  if (!token) return mount;
  const line = stripBattleArmorMountQualifiers(mount.equipmentId, {
    location: true,
  });
  return { ...mount, equipmentId: `${line}${token}` };
}

/**
 * Weapon count and limit of each suit place on the editor's chassis: Body, the
 * arms of a biped, and the Turret when there is one. The counts and limits are
 * `battleArmorTrooperWeaponLimits`, which the unit validation reads; each
 * figure is that of the trooper closest to, or furthest over, the limit. A
 * mount left on Squad sits on no place and counts in no row. A manipulator
 * chosen without an equipment row, such as an armored glove, is not counted.
 */
export function battleArmorWeaponLimits(
  state: Pick<
    BattleArmorState,
    | 'squadSize'
    | 'weightClass'
    | 'chassisType'
    | 'techBase'
    | 'techBaseMode'
    | 'equipment'
    | 'hasTurretMount'
    | 'turretSize'
  >,
): readonly ({
  readonly location: BattleArmorLocation;
} & BattleArmorWeaponLimit)[] {
  const shape = unitCriticalShape(state);
  const { resolvedMounts } = resolveUnitMounts(
    state.equipment.map(withSuitPlaceToken),
    shape.squadSize,
    {
      weightClass: shape.weightClass,
      isClanChassis: shape.isClanChassis,
      isMixedTech: state.techBaseMode === TechBaseMode.MIXED,
      fallbackPrefix: shape.isClanChassis ? 'Clan ' : 'IS ',
    },
  );
  const troopers = battleArmorTrooperWeaponLimits({
    squadSize: shape.squadSize,
    isQuad: shape.isQuad,
    mounts: resolvedMounts,
    linkedBy: buildBattleArmorCarrierLinks(resolvedMounts, shape.squadSize)
      .linkedBy,
  });
  const hasTurret =
    state.hasTurretMount ||
    (state.turretSize ?? 0) > 0 ||
    state.equipment.some((m) => m.location === BattleArmorLocation.TURRET);
  const places: readonly (readonly [ActiveMountLoc, BattleArmorLocation])[] = [
    ['BODY', BattleArmorLocation.BODY],
    ...(shape.isQuad
      ? []
      : ([
          ['LA', BattleArmorLocation.LEFT_ARM],
          ['RA', BattleArmorLocation.RIGHT_ARM],
        ] as const)),
    ...(hasTurret ? ([['TU', BattleArmorLocation.TURRET]] as const) : []),
  ];
  return places.map(([loc, location]) => {
    const worst = (kind: keyof BattleArmorWeaponLimit) =>
      troopers
        .map((trooper) => trooper[loc][kind])
        .reduce((a, b) =>
          b.used - b.max - (a.used - a.max) > 0 ||
          (b.used - b.max === a.used - a.max && b.used > a.used)
            ? b
            : a,
        );
    return {
      location,
      antiMek: worst('antiMek'),
      antiPersonnel: worst('antiPersonnel'),
    };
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
  const { squadSize, weightClass, isQuad, isClanChassis } = unitCriticalShape({
    ...unit,
    weightClass: unit.baWeightClass,
  });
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

  const context: BAMountContext = {
    weightClass,
    isClanChassis,
    isMixedTech: native?.ok === true && native.header.isMixedTech,
    fallbackPrefix: native?.ok
      ? native.header.fallbackPrefix
      : isClanChassis
        ? 'Clan '
        : 'IS ',
  };

  const { resolvedMounts, unresolved } = resolveUnitMounts(
    unit.equipment,
    squadSize,
    context,
  );

  if (unresolved.length > 0) {
    gaps.push(
      `Unresolved critical-slot metadata for ${plural(unresolved.length, 'equipment line')}`,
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
