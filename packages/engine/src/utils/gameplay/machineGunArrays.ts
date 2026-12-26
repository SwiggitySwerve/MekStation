/**
 * Machine gun arrays: an array fires its linked guns as one shot. The adapter
 * links the guns, `attackLegality` keeps a linked gun from firing on its own,
 * and the array's name carries how many guns fire (`Machine Gun Array (3)`),
 * which the cluster rack, the ammunition and the previews all read.
 *
 * MegaMek 48fcb2f64: ComputeToHitIsImpossible.java:1799-1818,
 * MGAWeaponHandler.java:91-151, WeaponMounted.java:212-229.
 */

import type { IWeapon } from '@/simulation/ai/types';

import {
  linkMachineGunArrayBVWeapons,
  type IMachineGunArrayBVWeapon,
} from '@/utils/construction/equipmentBV/weaponLinks';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import {
  getTotalAmmo,
  hasBinFor,
  normalizeAmmoWeaponType,
} from './ammoTracking/state';
import {
  getLiveWeaponLegality,
  type ILiveWeaponCandidate,
  type LiveWeaponLegalityUnitState,
} from './attackLegality';
import { machineGunArraySize } from './clusterWeapons/missileRack';
import { capacitorRow } from './gameState/switchedEquipmentState';

const MACHINE_GUN = /machine gun/i;
const ARRAY = /machine gun array/i;

/** Mount ids in critical slot order; a slot without a weapon is undefined. */
export type WeaponIdsBySlot = ReadonlyMap<
  string,
  readonly (string | undefined)[]
>;

interface IArrayMount extends ILiveWeaponCandidate {
  readonly id: string;
  readonly name: string;
  readonly damage: number | string;
  readonly heat: number;
}

/**
 * Link each array to the guns it fires: up to four of its caliber in its own
 * location, following the critical slots (MekFileParser.java:894-945). The
 * slots are only asked for when the unit has an array.
 */
export function linkMachineGunArrays(
  weapons: readonly IWeapon[],
  weaponIdsBySlot: () => WeaponIdsBySlot = () => new Map(),
): readonly IWeapon[] {
  if (!weapons.some((weapon) => ARRAY.test(weapon.name))) return weapons;
  const mounts = new Map(
    weapons.map((weapon) => [weapon.id, linkCandidate(weapon)]),
  );
  linkMachineGunArrayBVWeapons(
    [...mounts.values()],
    new Map(
      [...weaponIdsBySlot()].map(([location, ids]) => [
        location,
        ids.map((id) => (id === undefined ? undefined : mounts.get(id))),
      ]),
    ),
  );
  const idOf = new Map([...mounts].map(([id, mount]) => [mount, id]));
  return weapons.map((weapon) => {
    const guns = mounts.get(weapon.id)?.linkedGuns;
    if (!guns?.length) return weapon;
    return withGunCount(
      {
        ...weapon,
        linkedGunIds: guns.flatMap((gun) => idOf.get(gun) ?? []),
      },
      guns.length,
    );
  });
}

function linkCandidate(weapon: IWeapon): IMachineGunArrayBVWeapon<string> {
  const caliber = MACHINE_GUN.test(weapon.name)
    ? normalizeAmmoWeaponType(weapon.name).replace(/^clan-/, '')
    : undefined;
  return {
    location: weapon.location ?? '',
    baseBV: 0,
    bv: 0,
    ...(ARRAY.test(weapon.name)
      ? { arrayGroup: caliber }
      : { ammoGroup: caliber }),
  };
}

function withGunCount<T extends IArrayMount>(array: T, guns: number): T {
  const before = machineGunArraySize(array.id, array.name) ?? 1;
  if (guns === machineGunArraySize(array.id, array.name)) return array;
  return {
    ...array,
    name: `${array.name.replace(/ \(\d\)$/, '')} (${guns})`,
    damage: (Number(array.damage) / before) * guns,
    heat: (array.heat / before) * guns,
  };
}

/**
 * The array as it fires now: only its working guns, and no more of them than
 * there are rounds left. Any other weapon comes back unchanged.
 */
export function workingMachineGunArray<T extends IArrayMount>(
  weapon: T,
  roster: readonly ILiveWeaponCandidate[],
  unit: LiveWeaponLegalityUnitState | undefined,
): T {
  const { linkedGunIds } = weapon;
  if (!linkedGunIds) return weapon;
  const working = roster.filter((gun) => {
    if (!linkedGunIds.includes(gun.id ?? gun.weaponId ?? '')) return false;
    const live = getLiveWeaponLegality(gun, unit, { roster });
    return live.legal || live.cause === 'linked_to_array';
  }).length;
  const ammoState = usableAmmo(unit);
  const rounds =
    ammoState && hasBinFor(ammoState, [weapon.name])
      ? getTotalAmmo(ammoState, weapon.name)
      : working;
  const guns = Math.min(working, rounds);
  return guns > 0 ? withGunCount(weapon, guns) : weapon;
}

/**
 * The weapons a unit can choose from: arrays, without the guns they fire, and
 * each PPC with what its capacitor holds.
 */
export function weaponsWithArrays<T extends IArrayMount>(
  weapons: readonly T[],
  unit?: LiveWeaponLegalityUnitState,
): readonly T[] {
  const rows = weapons.map((weapon) => ({
    ...weapon,
    ...capacitorRow(unit, weapon.id),
  }));
  if (!rows.some((weapon) => weapon.linkedGunIds)) return rows;
  return rows
    .filter((weapon) => {
      const live = getLiveWeaponLegality(weapon, unit, { roster: rows });
      return live.legal || live.cause !== 'linked_to_array';
    })
    .map((weapon) => workingMachineGunArray(weapon, rows, unit));
}
