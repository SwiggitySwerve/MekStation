/**
 * ProtoMech special-system equipment identities, predicates, and mount sync (single owner).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `EquipmentTypeLookup.java:77` (`PROTOMEK_JUMP_JET = "ProtoMechJumpJet"`)
 * - `EquipmentTypeLookup.java:79` (`EXTENDED_JUMP_JET_SYSTEM = "ExtendedJumpJetSystem"`)
 * - `EquipmentTypeLookup.java:83` (`PROTOMEK_MYOMER_BOOSTER = "CLMyomerBooster"`)
 * - `MiscType.java:2028-2077` (`createProtomekJumpJet`, `createExtendedJumpJet`)
 * - `MiscType.java:2105-2125` (`createCLProtoMyomerBooster`)
 * - `MiscType.java:9384-9413` (`createProtoMagneticClamp`, internalName `"ProtoMagneticClamp"`)
 * - `TestProtoMek.java:392-399, 572-583` (`ProtoMagneticClamp` requires Torso slot; JJs and MASC take no slot)
 *
 * Pinned MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 * - `PMStructureTab.java:584-624` (`jumpChanged`: trims trailing jump jet mounts or appends active jump jet type)
 * - `PMStructureTab.java:754-784` (`setEnhancement`: adds once without duplicating, or removes on uncheck)
 * - `MovementView.java:216-222` (preserves mounted jump jet type when already present)
 *
 * @spec openspec/changes/establish-all-unit-data-parity/specs/protomech-unit-system/spec.md
 */

import type { IProtoMechMountedEquipment } from '@/types/unit/PersonnelInterfaces';

import { ProtoMechLocation } from '@/types/construction/UnitLocation';

import {
  isProtoExtendedJumpJet,
  PROTO_EXTENDED_JUMP_JET_ID,
} from './movementRules';

/** EquipmentTypeLookup.PROTOMEK_JUMP_JET (EquipmentTypeLookup.java:77). */
export const PROTO_JUMP_JET_ID = 'ProtoMechJumpJet';

/** EquipmentTypeLookup.PROTOMEK_MYOMER_BOOSTER (EquipmentTypeLookup.java:83). */
export const PROTO_MYOMER_BOOSTER_ID = 'CLMyomerBooster';

/** MiscType.createProtoMagneticClamp internal name (MiscType.java:9388). */
export const PROTO_MAGNETIC_CLAMP_ID = 'ProtoMagneticClamp';

function compactProtoSystemId(equipmentId: string): string {
  return equipmentId
    .replace(/-registry$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Both ids identify one variable-BV item. Each rule supplies its own
 * resolved catalog key, since a failed weight lookup is not a BV alias.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
 * MiscType.java:9439-9446, EquipmentTypeLookup.java:87.
 */
export function isProtoQuadMeleeKey(key: string): boolean {
  const id = key.replace(/[^a-z0-9]/g, '');
  return id === 'protoquadmeleesystem' || id === 'protomechquadmeleesystem';
}

/** Standard ProtoMech jump jet mount (`ProtoMechJumpJet`). */
export function isProtoStandardJumpJet(equipmentId: string): boolean {
  return compactProtoSystemId(equipmentId) === 'protomechjumpjet';
}

/** Any ProtoMech jump jet mount (standard or Extended Jump Jet System; never UMU). */
export function isProtoJumpJetMount(equipmentId: string): boolean {
  return (
    isProtoStandardJumpJet(equipmentId) || isProtoExtendedJumpJet(equipmentId)
  );
}

/** ProtoMech Myomer Booster mount (`CLMyomerBooster` / `Protomek Myomer Booster`). */
export function isProtoMyomerBoosterMount(equipmentId: string): boolean {
  const id = compactProtoSystemId(equipmentId);
  return id === 'clmyomerbooster' || id === 'protomekmyomerbooster';
}

/** ProtoMech Magnetic Clamps mount (`ProtoMagneticClamp` / `Proto Magnetic Clamp`). */
export function isProtoMagneticClampMount(equipmentId: string): boolean {
  return compactProtoSystemId(equipmentId) === 'protomagneticclamp';
}

function matchesJumpJet(mount: IProtoMechMountedEquipment): boolean {
  return (
    isProtoJumpJetMount(mount.equipmentId) || isProtoJumpJetMount(mount.name)
  );
}

function matchesExtendedJumpJet(mount: IProtoMechMountedEquipment): boolean {
  return (
    isProtoExtendedJumpJet(mount.equipmentId) ||
    isProtoExtendedJumpJet(mount.name)
  );
}

function matchesMyomerBooster(mount: IProtoMechMountedEquipment): boolean {
  return (
    isProtoMyomerBoosterMount(mount.equipmentId) ||
    isProtoMyomerBoosterMount(mount.name)
  );
}

export function isProtoMagneticClampEquipment(
  mount: Pick<IProtoMechMountedEquipment, 'equipmentId' | 'name'>,
): boolean {
  return (
    isProtoMagneticClampMount(mount.equipmentId) ||
    isProtoMagneticClampMount(mount.name)
  );
}

function allocateUniqueMountId(baseId: string, usedIds: Set<string>): string {
  if (!usedIds.has(baseId)) {
    usedIds.add(baseId);
    return baseId;
  }
  let suffix = 1;
  while (usedIds.has(`${baseId}-${suffix}`)) {
    suffix += 1;
  }
  const id = `${baseId}-${suffix}`;
  usedIds.add(id);
  return id;
}

/**
 * Synchronize ProtoMech jump jet mounts to `targetJumpMP`.
 *
 * Mirrors MML `PMStructureTab.jumpChanged` (`PMStructureTab.java:584-624`) and
 * `MovementView.setFromEntity` (`MovementView.java:216-222`):
 * - leaves `equipment` untouched when the mounted jump jet count already equals `targetJumpMP`
 * - removes excess mounts from the end when decreasing (preserving earlier `sourceRow` entries)
 * - appends `ExtendedJumpJetSystem` when extended jump jets are already mounted, otherwise
 *   `ProtoMechJumpJet`, leaving any UMU or non-jump mounts intact.
 */
export function setProtoJumpJetEquipment(
  targetJumpMP: number,
  equipment: readonly IProtoMechMountedEquipment[],
  unitId: string,
): IProtoMechMountedEquipment[] {
  if (!Number.isFinite(targetJumpMP)) {
    return equipment as IProtoMechMountedEquipment[];
  }
  const desired = Math.max(0, Math.trunc(targetJumpMP));
  const jumpIndices: number[] = [];
  for (let i = 0; i < equipment.length; i += 1) {
    if (matchesJumpJet(equipment[i])) {
      jumpIndices.push(i);
    }
  }
  if (jumpIndices.length === desired) {
    return equipment as IProtoMechMountedEquipment[];
  }
  if (jumpIndices.length > desired) {
    const removeIndices = new Set(jumpIndices.slice(desired));
    return equipment.filter((_, index) => !removeIndices.has(index));
  }
  const useExtended = jumpIndices.some((index) =>
    matchesExtendedJumpJet(equipment[index]),
  );
  const jetId = useExtended ? PROTO_EXTENDED_JUMP_JET_ID : PROTO_JUMP_JET_ID;
  const usedIds = new Set(equipment.map((mount) => mount.id));
  const next = [...equipment];
  const toAdd = desired - jumpIndices.length;
  for (let i = 0; i < toAdd; i += 1) {
    next.push({
      id: allocateUniqueMountId(`${unitId}-jump-jet`, usedIds),
      sourceRow: null,
      equipmentId: jetId,
      name: jetId,
      location: ProtoMechLocation.TORSO,
    });
  }
  return next;
}

/**
 * Synchronize the ProtoMech Myomer Booster mount with `enabled`.
 *
 * Mirrors MML `PMStructureTab.setEnhancement` (`PMStructureTab.java:754-784`):
 * preserves an existing mount (no duplicates, keeps `sourceRow`) when enabling,
 * appends `CLMyomerBooster` when absent, and removes all booster mounts when disabling.
 */
export function setProtoMyomerBoosterEquipment(
  enabled: boolean,
  equipment: readonly IProtoMechMountedEquipment[],
  instanceId: string,
): IProtoMechMountedEquipment[] {
  const hasExisting = equipment.some(matchesMyomerBooster);
  if (enabled) {
    if (hasExisting) {
      return equipment as IProtoMechMountedEquipment[];
    }
    const usedIds = new Set(equipment.map((mount) => mount.id));
    return [
      ...equipment,
      {
        id: allocateUniqueMountId(instanceId, usedIds),
        sourceRow: null,
        equipmentId: PROTO_MYOMER_BOOSTER_ID,
        name: PROTO_MYOMER_BOOSTER_ID,
        location: ProtoMechLocation.TORSO,
      },
    ];
  }
  if (!hasExisting) {
    return equipment as IProtoMechMountedEquipment[];
  }
  return equipment.filter((mount) => !matchesMyomerBooster(mount));
}

/**
 * Synchronize the ProtoMech Magnetic Clamps mount with `enabled`.
 *
 * Mirrors MML `PMStructureTab.setEnhancement` (`PMStructureTab.java:754-784`) and
 * `TestProtoMek.isValidProtoMekLocation` (`TestProtoMek.java:392-399`):
 * preserves an existing Torso mount (no duplicates, keeps `sourceRow`) when enabling,
 * appends `ProtoMagneticClamp` in Torso when absent, and removes it when disabling.
 */
export function setProtoMagneticClampEquipment(
  enabled: boolean,
  equipment: readonly IProtoMechMountedEquipment[],
  instanceId: string,
): IProtoMechMountedEquipment[] {
  const hasExisting = equipment.some(isProtoMagneticClampEquipment);
  if (enabled) {
    if (hasExisting) {
      if (
        equipment.every(
          (mount) =>
            !isProtoMagneticClampEquipment(mount) ||
            mount.location === ProtoMechLocation.TORSO,
        )
      ) {
        return equipment as IProtoMechMountedEquipment[];
      }
      return equipment.map((mount) =>
        isProtoMagneticClampEquipment(mount)
          ? { ...mount, location: ProtoMechLocation.TORSO }
          : mount,
      );
    }
    const usedIds = new Set(equipment.map((mount) => mount.id));
    return [
      ...equipment,
      {
        id: allocateUniqueMountId(instanceId, usedIds),
        sourceRow: null,
        equipmentId: PROTO_MAGNETIC_CLAMP_ID,
        name: PROTO_MAGNETIC_CLAMP_ID,
        location: ProtoMechLocation.TORSO,
      },
    ];
  }
  if (!hasExisting) {
    return equipment as IProtoMechMountedEquipment[];
  }
  return equipment.filter((mount) => !isProtoMagneticClampEquipment(mount));
}
