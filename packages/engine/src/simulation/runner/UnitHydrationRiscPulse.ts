/** Which laser each RISC laser pulse module of a location serves. */
import {
  canTakeRiscPulseModule,
  isRiscPulseModuleName,
} from '@/utils/gameplay/riscPulseModule';

import type { IWeapon } from '../ai/types';

import { bindCriticalSlotWeaponsForLocation } from './criticalSlotWeaponIdentity';
import { isNonWeaponCriticalSlot } from './UnitHydrationCriticalSlotClassification';

/**
 * Each module takes the laser listed just before it, or else the first of its
 * location that no other module has (MekFileParser.java:355-395). Returns the
 * module's slot index with its laser.
 */
export function riscPulseLinksInSlots(
  slots: readonly (string | null)[],
  location: string,
  weapons: readonly IWeapon[],
): readonly (readonly [slotIndex: number, weapon: IWeapon])[] {
  const modules = slots.flatMap((slot, index) =>
    slot && isRiscPulseModuleName(slot) ? [index] : [],
  );
  if (modules.length === 0) return [];
  const inSlotOrder = Array.from(
    bindCriticalSlotWeaponsForLocation(slots, location, weapons, {
      isExcludedSlot: isNonWeaponCriticalSlot,
    }).values(),
  )
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .flatMap(({ slotIndex, weapon }) =>
      weapon ? [{ slotIndex, weapon }] : [],
    );
  const taken = new Set<string>();
  const free = ({ weapon }: { readonly weapon: IWeapon }): boolean =>
    canTakeRiscPulseModule(weapon.name) && !taken.has(weapon.id);
  return modules.flatMap((index) => {
    const before = inSlotOrder
      .filter((mount) => mount.slotIndex < index)
      .at(-1);
    const mount = before && free(before) ? before : inSlotOrder.find(free);
    if (!mount) return [];
    taken.add(mount.weapon.id);
    return [[index, mount.weapon] as const];
  });
}
