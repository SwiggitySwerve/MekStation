/** How a 'Mech's weapons are mounted, read from its critical slots. */
import type { IWeapon } from '@/simulation/ai/types';
import type { CriticalSlotMap } from '@/simulation/runner/UnitHydrationTypes';

import { normalizeLocation } from '@/services/conversion/MTFLocations';
import { bindCriticalSlotWeaponsForLocation } from '@/simulation/runner/criticalSlotWeaponIdentity';
import {
  artemisLinksInSlots,
  withArtemisGuidance,
} from '@/simulation/runner/UnitHydrationArtemis';
import { FiringArc } from '@/types/gameplay/HexGridInterfaces';
import { isCriticalSlotRearMarked } from '@/utils/gameplay/criticalSlotMarkers';
import {
  linkMachineGunArrays,
  type WeaponIdsBySlot,
} from '@/utils/gameplay/machineGunArrays';

/** The mounts whose slots carry the "(R)" mark, taken in slot order. */
function rearMountedWeaponIds(
  weapons: readonly IWeapon[],
  criticalSlots: CriticalSlotMap,
): ReadonlySet<string> {
  const rear = new Set(
    weapons
      .filter((weapon) => weapon.mountingArc === FiringArc.Rear)
      .map((weapon) => weapon.id),
  );
  for (const [location, slots] of Object.entries(criticalSlots)) {
    if (!slots.some((slot) => slot && isCriticalSlotRearMarked(slot))) continue;
    const bindings = bindCriticalSlotWeaponsForLocation(
      slots,
      location,
      weapons,
    );
    for (const { slotIndex, weapon } of Array.from(bindings.values())) {
      if (weapon && isCriticalSlotRearMarked(slots[slotIndex] ?? ''))
        rear.add(weapon.id);
    }
  }
  return rear;
}

/**
 * The arcs each weapon fires into: a rear mount behind, an arm in front and to
 * its own side, everything else in front. A quad has no arms (MegaMek
 * 48fcb2f64 Mek.java:2639-2668, QuadMek.java:271-298). Each missile launcher
 * also learns of the Artemis system that guides it, and each machine gun array
 * of the guns it fires.
 */
export function mountMekWeapons(
  weapons: readonly IWeapon[],
  criticalSlots: CriticalSlotMap,
): readonly IWeapon[] {
  const rear = rearMountedWeaponIds(weapons, criticalSlots);
  const mounted = weapons.map((weapon) => {
    if (rear.has(weapon.id)) return withArcs(weapon, [FiringArc.Rear]);
    // The catalog names an arm LEFT_ARM, a saved design Left Arm.
    const location = normalizeLocation(weapon.location ?? '');
    if (location === 'LEFT_ARM')
      return withArcs(weapon, [FiringArc.Front, FiringArc.Left]);
    if (location === 'RIGHT_ARM')
      return withArcs(weapon, [FiringArc.Front, FiringArc.Right]);
    return withArcs(weapon, [FiringArc.Front]);
  });
  return linkMachineGunArrays(
    withArtemisGuidance(
      mounted,
      Object.entries(criticalSlots).flatMap(([location, slots]) =>
        artemisLinksInSlots(slots, location, mounted),
      ),
    ),
    () => weaponIdsBySlot(mounted, criticalSlots),
  );
}

/**
 * A 'Mech's weapons under location enum keys, as the catalog keys them; a
 * saved design says `Left Arm`. Applied after its slots have been read, which
 * match weapons by the file's own spelling.
 */
export function mekWeaponKeys(weapons: readonly IWeapon[]): readonly IWeapon[] {
  return weapons.map((weapon) =>
    weapon.location === undefined
      ? weapon
      : { ...weapon, location: normalizeLocation(weapon.location) },
  );
}

/** The weapon in each critical slot, under the location its mounts name. */
function weaponIdsBySlot(
  weapons: readonly IWeapon[],
  criticalSlots: CriticalSlotMap,
): WeaponIdsBySlot {
  return new Map(
    Object.entries(criticalSlots).map(([location, slots]) => {
      const bindings = bindCriticalSlotWeaponsForLocation(
        slots,
        location,
        weapons,
      );
      const ids = new Map(
        Array.from(bindings.values(), ({ slotIndex, weapon }) => [
          slotIndex,
          weapon?.id,
        ]),
      );
      return [location, slots.map((_, index) => ids.get(index))];
    }),
  );
}

function withArcs(
  weapon: IWeapon,
  mountingArcs: readonly FiringArc[],
): IWeapon {
  return {
    ...weapon,
    ...(mountingArcs.length === 1 ? { mountingArc: mountingArcs[0] } : {}),
    mountingArcs,
  };
}
