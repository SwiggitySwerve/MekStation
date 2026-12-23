/**
 * RISC laser pulse module (MiscType.java createRISCLaserPulseModule): the
 * critical slot, the laser it serves and the Pulse mode it gives that laser.
 */
import type { IUnitGameState } from '@/types/gameplay/GameSessionStateTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import type { ICriticalSlotEntry } from './criticalHitResolution/types';

/** WeaponMounted.java:195. */
const PULSE_MODE_HEAT = 2;

/** Mounted.java:1397. */
export const RISC_PULSE_EXPLOSION_DAMAGE = 2;

/** A critical slot's or a record's name, in a pod or armored or not. */
export function isRiscPulseModuleName(name: string): boolean {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .replace(/^(is|clan|cl)/, '')
      .replace(/(omnipod|armored)$/, '') === 'risclaserpulsemodule'
  );
}

/** Inner Sphere lasers that do not pulse already (MekFileParser.java:364-372). */
export function canTakeRiscPulseModule(weaponName: string): boolean {
  return (
    /laser/i.test(weaponName) &&
    !/pulse|clan|anti[- ]?missile/i.test(weaponName)
  );
}

/** The working module that serves this laser, if it has one. */
export function workingRiscPulseModule(
  unit:
    | Partial<
        Pick<IUnitGameState, 'criticalSlotManifest' | 'destroyedLocations'>
      >
    | undefined,
  weaponId: string,
):
  | { readonly location: string; readonly entry: ICriticalSlotEntry }
  | undefined {
  for (const [location, entries] of Object.entries(
    unit?.criticalSlotManifest ?? {},
  )) {
    if (unit?.destroyedLocations?.some((lost) => lost === location)) continue;
    const entry = entries.find(
      (slot) =>
        slot.linkedCriticalWeaponId === weaponId &&
        isRiscPulseModuleName(slot.componentName) &&
        !slot.destroyed &&
        slot.missing !== true &&
        slot.breached !== true,
    );
    if (entry) return { location, entry };
  }
  return undefined;
}

/** The heat of a shot of a weapon that lists `heat`. */
export function riscPulseShotHeat(
  heat: number,
  mode: WeaponFireMode | undefined,
): number {
  return mode === 'Pulse' ? heat + PULSE_MODE_HEAT : heat;
}
