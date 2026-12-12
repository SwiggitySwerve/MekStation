import type { WeaponEntry } from '../../../../scripts/validate-bv-calculator-weapons';
import type { UnitData } from '../../../../scripts/validate-bv-types';

import {
  normalizeCritName,
  toMechLoc,
} from '../../../../scripts/validate-bv-normalizers';
import {
  catalogMachineGunKey,
  getMachineGunArrayBVGroup,
  getNativeAmmoBVGroup,
} from '../battleValueAmmo';
import {
  linkMachineGunArrayBVWeapons,
  type IMachineGunArrayBVWeapon,
} from '../equipmentBV/weaponLinks';
import {
  getEquipmentEntry,
  normalizeEquipmentId,
} from '../equipmentBVResolver';

interface ICompatibilityGroup {
  typeId: string;
  arrays: readonly string[];
  suffix: string;
  guns: readonly string[];
}

// This closed Mech admission policy predates native linking; other families
// retain their own catalog projection. Do not widen aliases in a consolidation.
const COMPATIBILITY_GROUPS: readonly ICompatibilityGroup[] = [
  {
    typeId: 'mga',
    arrays: ['machine-gun-array', 'ismga', 'clmga'],
    suffix: '-mga',
    guns: ['machine-gun', 'clmg', 'ismg', 'ismachine-gun', 'clmachine-gun'],
  },
  {
    typeId: 'lmga',
    suffix: '-lmga',
    arrays: [
      'light-machine-gun-array',
      'islmga',
      'cllmga',
      'islightmga',
      'cllightmga',
    ],
    guns: [
      'light-machine-gun',
      'islightmg',
      'cllightmg',
      'islmg',
      'islightmachine-gun',
      'cllightmachine-gun',
    ],
  },
  {
    typeId: 'hmga',
    suffix: '-hmga',
    arrays: [
      'heavy-machine-gun-array',
      'ishmga',
      'clhmga',
      'isheavymga',
      'clheavymga',
    ],
    guns: [
      'heavy-machine-gun',
      'isheavymg',
      'clheavymg',
      'clhmg',
      'isheavymachine-gun',
      'clheavymachine-gun',
    ],
  },
];

interface IMechArrayMount extends IMachineGunArrayBVWeapon<string> {
  sourceId: string;
  sourceLocation: string;
}

/** Projects the established Mech policy into the shared MGA value owner. */
export function applyMechMachineGunArrays(
  unit: UnitData,
  weapons: WeaponEntry[],
): void {
  const guns: IMachineGunArrayBVWeapon<string>[] = weapons.map((w) => {
    const rawId = w.name.replace(/^\d+-/, '');
    const policy = COMPATIBILITY_GROUPS.find((p) => p.guns.includes(rawId));
    // Saved mounts carry exact catalog record IDs (`clan-machine-gun`). Their
    // rack is the native ammo group of the ID, else of the catalog name, as
    // in aerospaceBVArcs. MekFileParser.java:909-910 (48fcb2f64) links any
    // F_MG gun of the array's rack size, whatever its tech base.
    const gun = policy ? undefined : catalogMachineGunKey(rawId);
    return {
      location: w.location.split(',')[0].toUpperCase(),
      baseBV: w.bv,
      bv: w.bv,
      ammoGroup: policy
        ? getMachineGunArrayBVGroup(policy.typeId)
        : gun
          ? getNativeAmmoBVGroup(gun)
          : undefined,
    };
  });
  const arrays: IMechArrayMount[] = [];
  for (const eq of unit.equipment) {
    const rawId = eq.id.toLowerCase().replace(/^\d+-/, '');
    const policy = COMPATIBILITY_GROUPS.find(
      (p) => p.arrays.includes(rawId) || rawId.endsWith(p.suffix),
    );
    // Catalog mounts (including editor-added IS registry arrays) carry stable
    // record IDs. Resolve their catalog name to the existing canonical caliber;
    // arbitrary source aliases retain the closed compatibility policy above.
    const record = policy ? undefined : getEquipmentEntry(rawId);
    const catalogGroup =
      record?.id === rawId
        ? getMachineGunArrayBVGroup(normalizeEquipmentId(record.name))
        : undefined;
    const arrayGroup = policy
      ? getMachineGunArrayBVGroup(policy.typeId)
      : catalogGroup;
    if (!arrayGroup) continue;
    arrays.push({
      sourceId: rawId,
      sourceLocation: eq.location,
      location: eq.location.split(',')[0].toUpperCase(),
      baseBV: 0,
      bv: 0,
      arrayGroup,
    });
  }
  const criticalSlots = new Map<
    string,
    (IMachineGunArrayBVWeapon<string> | undefined)[]
  >();
  for (const array of arrays) {
    if (criticalSlots.has(array.location)) continue;
    const slots = Object.entries(unit.criticalSlots ?? {}).find(
      ([location]) =>
        location.toUpperCase() === array.location ||
        (toMechLoc(array.location) !== null &&
          toMechLoc(location) === toMechLoc(array.location)),
    )?.[1];
    if (!slots) continue;
    const assigned = new Set<IMachineGunArrayBVWeapon<string>>();
    criticalSlots.set(
      array.location,
      slots.map((slot) => {
        if (!slot) return undefined;
        const name = normalizeCritName(slot);
        const policy = COMPATIBILITY_GROUPS.find((p) =>
          p.guns.some((alias) => normalizeCritName(alias) === name),
        );
        if (!policy) return undefined;
        const group = getMachineGunArrayBVGroup(policy.typeId);
        const gun = guns.find(
          (mount) =>
            mount.location === array.location &&
            mount.ammoGroup === group &&
            !assigned.has(mount),
        );
        if (gun) assigned.add(gun);
        return gun;
      }),
    );
  }
  linkMachineGunArrayBVWeapons([...guns, ...arrays], criticalSlots);
  for (const array of arrays) {
    if (!((array.linkedBaseBV ?? 0) > 0)) continue;
    weapons.push({
      id: 'mga-bonus',
      name: array.sourceId,
      heat: 0,
      bv: array.bv,
      rear: false,
      hasAES: false,
      isDirectFire: false,
      location: array.sourceLocation,
    });
  }
}
