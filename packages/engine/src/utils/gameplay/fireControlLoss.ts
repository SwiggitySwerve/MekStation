import type { IWeapon } from '@/simulation/ai/types';
import type { IUnitGameState } from '@/types/gameplay';

function normalizeMountedLocation(value: string | undefined): string {
  return value?.toLowerCase().replace(/[^a-z0-9]+/g, '') ?? '';
}

function stripDestroyedArtemisGuidance(
  weapon: IWeapon,
  destroyedKinds: ReadonlySet<string>,
): IWeapon {
  let next = weapon;

  if (destroyedKinds.has('artemis_iv') && next.hasArtemisIV !== undefined) {
    const { hasArtemisIV: _removed, ...rest } = next;
    next = rest;
  }
  if (
    destroyedKinds.has('prototype_artemis_iv') &&
    next.hasPrototypeArtemisIV !== undefined
  ) {
    const { hasPrototypeArtemisIV: _removed, ...rest } = next;
    next = rest;
  }
  if (destroyedKinds.has('artemis_v') && next.hasArtemisV !== undefined) {
    const { hasArtemisV: _removed, ...rest } = next;
    next = rest;
  }
  if (destroyedKinds.has('apollo') && next.hasApollo !== undefined) {
    const { hasApollo: _removed, ...rest } = next;
    next = rest;
  }

  // The attack value counts the Artemis system only, not Apollo.
  const guided =
    next.hasArtemisIV || next.hasPrototypeArtemisIV || next.hasArtemisV;
  return next.unguidedAttackValues && !guided
    ? { ...next, attackValues: next.unguidedAttackValues }
    : next;
}

/** The weapons as their fire control systems guide them now: a destroyed Artemis
 * or Apollo system guides nothing (MegaMek 48fcb2f64a1b,
 * MissileWeaponHandler.java:144-181). */
export function applyDestroyedArtemisFcsToWeapons(
  unit: Pick<IUnitGameState, 'destroyedArtemisFcs'>,
  weapons: readonly IWeapon[],
): readonly IWeapon[] {
  const destroyedFcs = unit.destroyedArtemisFcs ?? [];
  if (destroyedFcs.length === 0) {
    return weapons;
  }

  return weapons.map((weapon) => {
    const linkedDestroyedKinds = new Set(
      destroyedFcs
        .filter(
          (entry) =>
            entry.linkedWeaponId !== undefined &&
            (entry.linkedWeaponId === weapon.id ||
              entry.linkedWeaponId === weapon.name),
        )
        .map((entry) => entry.kind),
    );
    if (linkedDestroyedKinds.size > 0) {
      return stripDestroyedArtemisGuidance(weapon, linkedDestroyedKinds);
    }

    const weaponLocation = normalizeMountedLocation(weapon.location);
    if (!weaponLocation) {
      return weapon;
    }

    const destroyedKinds = new Set(
      destroyedFcs
        .filter(
          (entry) =>
            entry.linkedWeaponId === undefined &&
            normalizeMountedLocation(entry.location) === weaponLocation,
        )
        .map((entry) => entry.kind),
    );

    return destroyedKinds.size > 0
      ? stripDestroyedArtemisGuidance(weapon, destroyedKinds)
      : weapon;
  });
}
