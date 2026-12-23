/** Which weapon a 'Mech really carries when both technologies build one. */
import type { CriticalSlotMap } from '@/simulation/runner/UnitHydrationTypes';

import type { IWeaponData } from '../types';

import { getWeaponData } from './CompendiumAdapter.weaponData';

/** The weapon a slot names, without "(OMNIPOD)", "(R)" or one-shot marks. */
const slotWeaponId = (slot: string | null): string | undefined =>
  slot === null
    ? undefined
    : getWeaponData(slot.replace(/\s*\([^)]*\)/g, ''))?.id;

/**
 * A unit file lists "er-medium-laser" on Clan and Inner Sphere 'Mechs alike.
 * MegaMek reads the weapon from its critical slot, and limits the name to the
 * chassis' technology unless that is mixed (MtfFile.java:1210-1212, 48fcb2f64).
 * So a Clan 'Mech gets the Clan weapon and a mixed one what its slots name.
 */
export function mekWeaponTechnology(
  techBase: unknown,
  criticalSlots: CriticalSlotMap,
): (data: IWeaponData, location: string | undefined) => IWeaponData {
  const seen = new Map<string, number>();
  return (data, location = '') => {
    if (techBase !== 'CLAN' && techBase !== 'MIXED') return data;
    const clanId = `clan-${data.id}`;
    const clan = getWeaponData(clanId);
    if (clan?.id !== clanId) return data;
    if (techBase === 'CLAN') return clan;
    const named = (criticalSlots[location] ?? [])
      .map(slotWeaponId)
      .filter((id) => id === data.id || id === clanId);
    // Kodiak (Cale) carries both ER Medium Lasers, one slot each, in one arm.
    const key = `${location}:${data.id}`;
    const mount = seen.get(key) ?? 0;
    seen.set(key, mount + 1);
    return (named[mount] ?? named.at(-1)) === clanId ? clan : data;
  };
}
