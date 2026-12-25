import type {
  IGameSession,
  IGameUnit,
  IGmCorrectionAppliedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import {
  getFrontCombatLocation,
  isRearCombatLocation,
} from '@/types/gameplay/CombatLocationHelpers';

import { getArmForSideTorso } from './torsoLoss';

export const UNCHANGED = 'Enter a value that differs from the current one.';

export type Correction<F extends IGmCorrectionAppliedPayload['family']> =
  Extract<IGmCorrectionAppliedPayload, { readonly family: F }>;

/** A rear location shares the structure of its front. */
export function structureLocationOf(location: string): string {
  return isRearCombatLocation(location)
    ? getFrontCombatLocation(location)
    : location;
}

/**
 * The armor and structure a unit has by location, read where the engine reads
 * them. Only BattleMechs and vehicles keep both.
 */
export function heldDamageValues(unit: IUnitGameState):
  | {
      readonly armor: Readonly<Record<string, number>>;
      readonly structure: Readonly<Record<string, number>>;
    }
  | undefined {
  const combat = unit.combatState;
  if (!combat) return unit;
  return combat.kind === 'vehicle'
    ? (combat.state as Pick<IUnitGameState, 'armor' | 'structure'>)
    : undefined;
}

/**
 * Armor and structure at one location, now and as built. Only BattleMechs
 * and vehicles keep both by location; other kinds give the refusal instead.
 * A location the unit does not have has no built values.
 */
function locationValues(
  unit: IUnitGameState,
  built: IGameUnit | undefined,
  location: string,
) {
  const combat = unit.combatState;
  const now = heldDamageValues(unit);
  if (!now) return undefined;
  const full = combat
    ? built?.vehicleInit
    : built && {
        armor: built.armorByLocation,
        structure: built.structureByLocation,
      };
  // A rear torso location shares the front's structure.
  const front = combat ? location : structureLocationOf(location);
  const fullArmor: Readonly<Record<string, number>> = full?.armor ?? {};
  const fullStructure: Readonly<Record<string, number>> = full?.structure ?? {};
  return {
    armor: now.armor[location],
    structure: now.structure[front],
    maxArmor: fullArmor[location],
    maxStructure: fullStructure[front],
    destroyed:
      unit.destroyedLocations.includes(location) ||
      unit.destroyedLocations.includes(front),
  };
}

/**
 * A 'Mech lives on without an arm or a leg. Losing any other location ends
 * the unit, or can, and takes engine slots with it.
 */
const LIMB = /_(arm|leg)$/;

/** Why one location cannot be set to these values, or undefined. */
export function damageRefusal(
  session: IGameSession,
  unit: IUnitGameState,
  { location, armor, structure }: Correction<'damage'>,
): string | undefined {
  const values = locationValues(
    unit,
    session.units.find((built) => built.id === unit.id),
    location,
  );
  if (!values)
    return 'Damage can be corrected only on BattleMechs and vehicles.';
  const { maxArmor, maxStructure } = values;
  if (maxArmor === undefined || maxStructure === undefined)
    return 'This unit has no such location.';
  const limb = !unit.combatState && LIMB.test(location);
  if (values.destroyed || !values.structure) {
    if (!limb)
      return 'This location is destroyed. A correction restores only an arm or a leg.';
    if (
      unit.destroyedLocations.some(
        (lost) => getArmForSideTorso(lost) === location,
      )
    )
      return 'This arm went with its side torso, so it cannot be restored.';
  }
  if (!Number.isSafeInteger(armor) || armor < 0 || armor > maxArmor)
    return `Armor must be a whole number, 0 to ${maxArmor}.`;
  if (
    !Number.isSafeInteger(structure) ||
    structure < (limb ? 0 : 1) ||
    structure > maxStructure
  )
    return limb
      ? `Structure must be a whole number, 0 to ${maxStructure}.`
      : `Structure must be a whole number, 1 to ${maxStructure}: a correction destroys only an arm or a leg.`;
  if (structure === 0 && armor > 0)
    return 'A destroyed location has no armor. Set the armor to 0 too.';
  return armor === values.armor && structure === values.structure
    ? UNCHANGED
    : undefined;
}
