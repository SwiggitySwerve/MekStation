/**
 * Single owner for Battle Armor propulsion mode, secondary MP, slotless motive
 * equipment, and Mechanical Jump Booster synchronization and projection.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` & MegaMekLab
 * `62bf19360382049e2e6a1e8f24e859e27bdc5878` (`config/reference-policy/derivation.json`):
 * - `TestBattleArmor.java:187-190,487-501,648-652`
 * - `MiscType.java:673-683,11968-11991`
 * - `EquipmentTypeLookup.java:91-95,103`
 * - `BLKBattleArmorFile.java:104-120,171-190`
 * - `BAStructureTab.java:335-374,485-517`
 */

import type { IBattleArmorMountedEquipment } from '@/types/unit/PersonnelInterfaces';

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { itemAt } from '@/utils/indexed';

export const BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME =
  'BAMechanicalJumpBooster';

const MECHANICAL_JUMP_BOOSTER_NAMES = new Set([
  'bamechanicaljumpbooster',
  'ismechanicaljumpbooster',
  'clmechanicaljumpbooster',
  'ba-mechanical-jump-booster',
  'mechanical-jump-booster-ba',
  'bamechanicaljumpbooster-registry',
  'mechanical jump booster',
  'mechanical jump booster [ba]',
  'is mechanical jump booster [ba]',
  'mechanical jump booster [ba] [is]',
  'mechanicaljumpboosterba',
  'mechanicaljumpbooster[ba]',
  'ismechanicaljumpbooster[ba]',
]);

export const BA_MOTIVE_EQUIPMENT_BY_MOTION: Readonly<
  Partial<Record<SquadMotionType, 'BAJumpJet' | 'BAVTOL' | 'BAUMU'>>
> = {
  [SquadMotionType.JUMP]: 'BAJumpJet',
  [SquadMotionType.VTOL]: 'BAVTOL',
  [SquadMotionType.UMU]: 'BAUMU',
};

const BA_MOTIVE_MOUNT_TO_INTERNAL_NAME: Readonly<
  Record<string, 'BAJumpJet' | 'BAVTOL' | 'BAUMU'>
> = {
  bajumpjet: 'BAJumpJet',
  'jump-jet-ba': 'BAJumpJet',
  'ba jump jet': 'BAJumpJet',
  bavtol: 'BAVTOL',
  'vtol-ba': 'BAVTOL',
  'ba vtol': 'BAVTOL',
  baumu: 'BAUMU',
  'umu-ba': 'BAUMU',
  'ba umu': 'BAUMU',
};

function resolveBattleArmorMotiveMountInternalName(
  mount: Pick<IBattleArmorMountedEquipment, 'equipmentId' | 'name'>,
): 'BAJumpJet' | 'BAVTOL' | 'BAUMU' | undefined {
  const baseId = itemAt(mount.equipmentId.split(':'), 0).trim().toLowerCase();
  const baseName = itemAt(mount.name.split(':'), 0).trim().toLowerCase();
  return (
    BA_MOTIVE_MOUNT_TO_INTERNAL_NAME[baseId] ??
    BA_MOTIVE_MOUNT_TO_INTERNAL_NAME[baseName]
  );
}

export function isBattleArmorMotiveMount(
  mount: Pick<IBattleArmorMountedEquipment, 'equipmentId' | 'name'>,
): boolean {
  return resolveBattleArmorMotiveMountInternalName(mount) !== undefined;
}

export function isMechanicalJumpBoosterMount(
  mount: Pick<IBattleArmorMountedEquipment, 'equipmentId' | 'name'>,
): boolean {
  const baseId = itemAt(mount.equipmentId.split(':'), 0).trim().toLowerCase();
  const baseName = itemAt(mount.name.split(':'), 0).trim().toLowerCase();
  return (
    MECHANICAL_JUMP_BOOSTER_NAMES.has(baseId) ||
    MECHANICAL_JUMP_BOOSTER_NAMES.has(baseName)
  );
}

export interface BattleArmorPropulsionStateSlice {
  readonly motionType: SquadMotionType;
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP: number;
  readonly hasMechanicalJumpBoosters?: boolean;
  readonly equipment: readonly IBattleArmorMountedEquipment[];
}

export interface BattleArmorPropulsionPatch {
  readonly motionType?: SquadMotionType;
  readonly jumpMP?: number;
  readonly umuMP?: number;
  readonly hasMechanicalJumpBoosters?: boolean;
  readonly equipment?: IBattleArmorMountedEquipment[];
}

function createCanonicalMechanicalJumpBoosterMount(
  instanceId: string,
): IBattleArmorMountedEquipment {
  return {
    id: instanceId,
    sourceRow: null,
    equipmentId: BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME,
    name: BA_MECHANICAL_JUMP_BOOSTER_INTERNAL_NAME,
    location: BattleArmorLocation.BODY,
    isAPMount: false,
    isTurretMounted: false,
    isModular: false,
  };
}

function createSlotlessMotiveMount(
  internalName: 'BAJumpJet' | 'BAVTOL' | 'BAUMU',
  instanceId: string,
): IBattleArmorMountedEquipment {
  return {
    id: instanceId,
    sourceRow: null,
    equipmentId: internalName,
    name: internalName,
    location: BattleArmorLocation.SQUAD,
    unitLocation: 'NONE',
    isAPMount: false,
    isTurretMounted: false,
    isModular: false,
  };
}

function syncBattleArmorMotiveEquipment(
  equipment: readonly IBattleArmorMountedEquipment[],
  motionType: SquadMotionType,
  secondaryMP: number,
  createId: () => string,
): IBattleArmorMountedEquipment[] | undefined {
  const targetName =
    secondaryMP > 0 ? BA_MOTIVE_EQUIPMENT_BY_MOTION[motionType] : undefined;

  if (targetName === undefined) {
    const filtered = equipment.filter((m) => !isBattleArmorMotiveMount(m));
    return filtered.length !== equipment.length ? filtered : undefined;
  }

  let targetCount = 0;
  let hasMismatch = false;
  for (const mount of equipment) {
    const resolved = resolveBattleArmorMotiveMountInternalName(mount);
    if (resolved === undefined) continue;
    if (resolved === targetName) targetCount++;
    else hasMismatch = true;
  }

  if (targetCount === 1 && !hasMismatch) return undefined;

  const filtered = equipment.filter((m) => !isBattleArmorMotiveMount(m));
  return [...filtered, createSlotlessMotiveMount(targetName, createId())];
}

function withSyncedMotivePatch(
  state: BattleArmorPropulsionStateSlice,
  motionType: SquadMotionType,
  secondaryMP: number,
  patch: BattleArmorPropulsionPatch,
  createId: () => string,
): BattleArmorPropulsionPatch {
  const equipment = syncBattleArmorMotiveEquipment(
    state.equipment,
    motionType,
    secondaryMP,
    createId,
  );
  return equipment ? { ...patch, equipment } : patch;
}

export function syncBattleArmorMotionType(
  motionType: SquadMotionType,
  state: BattleArmorPropulsionStateSlice,
  createId: () => string,
): BattleArmorPropulsionPatch {
  const currentSecondaryMP =
    state.motionType === SquadMotionType.UMU ? state.umuMP : state.jumpMP;

  if (motionType === SquadMotionType.FOOT) {
    return withSyncedMotivePatch(
      state,
      SquadMotionType.FOOT,
      0,
      { motionType: SquadMotionType.FOOT, jumpMP: 0, umuMP: 0 },
      createId,
    );
  }
  if (motionType === SquadMotionType.UMU) {
    const nextUmuMP = Math.max(0, currentSecondaryMP);
    return withSyncedMotivePatch(
      state,
      SquadMotionType.UMU,
      nextUmuMP,
      { motionType: SquadMotionType.UMU, jumpMP: 0, umuMP: nextUmuMP },
      createId,
    );
  }
  if (
    motionType === SquadMotionType.JUMP ||
    motionType === SquadMotionType.VTOL
  ) {
    const nextJumpMP = Math.max(0, currentSecondaryMP);
    return withSyncedMotivePatch(
      state,
      motionType,
      nextJumpMP,
      { motionType, jumpMP: nextJumpMP, umuMP: 0 },
      createId,
    );
  }
  return { motionType };
}

export function syncBattleArmorJumpMP(
  jumpMP: number,
  state: BattleArmorPropulsionStateSlice,
  createId: () => string,
): BattleArmorPropulsionPatch {
  const nextMP = Math.max(0, jumpMP);

  if (state.motionType === SquadMotionType.UMU) {
    if (nextMP === 0) return { jumpMP: 0 };
    return withSyncedMotivePatch(
      state,
      SquadMotionType.JUMP,
      nextMP,
      { motionType: SquadMotionType.JUMP, jumpMP: nextMP, umuMP: 0 },
      createId,
    );
  }
  if (state.motionType === SquadMotionType.FOOT) {
    const nextMotionType =
      nextMP > 0 ? SquadMotionType.JUMP : SquadMotionType.FOOT;
    return withSyncedMotivePatch(
      state,
      nextMotionType,
      nextMP,
      { motionType: nextMotionType, jumpMP: nextMP, umuMP: 0 },
      createId,
    );
  }
  if (
    state.motionType === SquadMotionType.JUMP ||
    state.motionType === SquadMotionType.VTOL
  ) {
    return withSyncedMotivePatch(
      state,
      state.motionType,
      nextMP,
      { jumpMP: nextMP, umuMP: 0 },
      createId,
    );
  }
  return { jumpMP: nextMP };
}

export function syncBattleArmorUmuMP(
  umuMP: number,
  state: BattleArmorPropulsionStateSlice,
  createId: () => string,
): BattleArmorPropulsionPatch {
  const nextMP = Math.max(0, umuMP);

  if (state.motionType === SquadMotionType.UMU) {
    return withSyncedMotivePatch(
      state,
      SquadMotionType.UMU,
      nextMP,
      { jumpMP: 0, umuMP: nextMP },
      createId,
    );
  }
  if (nextMP === 0) return { umuMP: 0 };
  return withSyncedMotivePatch(
    state,
    SquadMotionType.UMU,
    nextMP,
    { motionType: SquadMotionType.UMU, jumpMP: 0, umuMP: nextMP },
    createId,
  );
}

export function syncBattleArmorMechanicalJumpBoosters(
  hasMechanicalJumpBoosters: boolean,
  state: BattleArmorPropulsionStateSlice,
  createId: () => string,
): BattleArmorPropulsionPatch {
  if (hasMechanicalJumpBoosters) {
    let mjbCount = 0;
    for (const mount of state.equipment) {
      if (isMechanicalJumpBoosterMount(mount)) mjbCount++;
    }
    if (mjbCount === 1) {
      return { hasMechanicalJumpBoosters: true };
    }
    if (mjbCount > 1) {
      let kept = false;
      const deduped = state.equipment.filter((m) => {
        if (!isMechanicalJumpBoosterMount(m)) return true;
        if (!kept) {
          kept = true;
          return true;
        }
        return false;
      });
      return { hasMechanicalJumpBoosters: true, equipment: deduped };
    }
    return {
      hasMechanicalJumpBoosters: true,
      equipment: [
        ...state.equipment,
        createCanonicalMechanicalJumpBoosterMount(createId()),
      ],
    };
  }

  const filtered = state.equipment.filter(
    (m) => !isMechanicalJumpBoosterMount(m),
  );
  return {
    hasMechanicalJumpBoosters: false,
    ...(filtered.length !== state.equipment.length
      ? { equipment: filtered }
      : {}),
  };
}

export function projectBattleArmorSecondaryMPForMass(
  state: Pick<
    BattleArmorPropulsionStateSlice,
    'motionType' | 'jumpMP' | 'umuMP'
  >,
): number {
  return state.motionType === SquadMotionType.UMU ? state.umuMP : state.jumpMP;
}

export function projectBattleArmorContractMovement(
  state: Pick<
    BattleArmorPropulsionStateSlice,
    'motionType' | 'groundMP' | 'jumpMP' | 'umuMP'
  >,
): {
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP: number;
  readonly vtolMP: number | undefined;
} {
  return {
    groundMP: state.groundMP,
    jumpMP:
      state.motionType === SquadMotionType.UMU &&
      state.jumpMP !== 0 &&
      state.jumpMP !== state.umuMP
        ? state.umuMP
        : state.jumpMP,
    umuMP: state.motionType === SquadMotionType.UMU ? state.umuMP : 0,
    vtolMP:
      state.motionType === SquadMotionType.VTOL ? state.jumpMP : undefined,
  };
}

export function shouldSynthesizeMechanicalJumpBooster(
  state: Pick<
    BattleArmorPropulsionStateSlice,
    'hasMechanicalJumpBoosters' | 'equipment'
  >,
): boolean {
  return (
    Boolean(state.hasMechanicalJumpBoosters) &&
    !state.equipment.some(isMechanicalJumpBoosterMount)
  );
}

export function resolveBattleArmorBlkMovement(input: {
  readonly motionType: SquadMotionType;
  readonly cruiseMP?: number;
  readonly jumpingMP?: number;
  readonly rawUmuMP?: number;
}): {
  readonly groundMP: number;
  readonly jumpMP: number;
  readonly umuMP: number;
} {
  const groundMP = input.cruiseMP || 1;
  const rawJumpMP = input.jumpingMP || 0;
  if (input.motionType === SquadMotionType.UMU) {
    return {
      groundMP,
      jumpMP: 0,
      umuMP: input.rawUmuMP !== undefined ? input.rawUmuMP : rawJumpMP,
    };
  }
  return {
    groundMP,
    jumpMP: rawJumpMP,
    umuMP: input.rawUmuMP || 0,
  };
}

export function deduplicateBattleArmorSlotlessMotiveLines(
  lines: readonly string[],
): string[] {
  const seenMotive = new Set<string>();
  const result: string[] = [];
  for (const line of lines) {
    const motive = resolveBattleArmorMotiveMountInternalName({
      equipmentId: line,
      name: line,
    });
    if (motive !== undefined) {
      if (seenMotive.has(motive)) continue;
      seenMotive.add(motive);
    }
    result.push(line);
  }
  return result;
}
