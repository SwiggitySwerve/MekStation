import type { IWeapon } from '@/simulation/ai/types';
import type { IArtemisFcsKind, IUnitGameState } from '@/types/gameplay';

import { normalizedKey } from '../unit/mekUnitTypeTokens';

/** The weapon flag each destroyed guidance system takes away. */
const GUIDANCE_FLAG = {
  artemis_iv: 'hasArtemisIV',
  prototype_artemis_iv: 'hasPrototypeArtemisIV',
  artemis_v: 'hasArtemisV',
  apollo: 'hasApollo',
} as const satisfies Record<IArtemisFcsKind, keyof IWeapon>;

function stripDestroyedArtemisGuidance(
  weapon: IWeapon,
  destroyedKinds: ReadonlySet<IArtemisFcsKind>,
): IWeapon {
  let next = weapon;

  for (const kind of destroyedKinds) {
    const flag = GUIDANCE_FLAG[kind];
    if (next[flag] !== undefined) {
      const { [flag]: _removed, ...rest } = next;
      next = rest;
    }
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

    const weaponLocation = normalizedKey(weapon.location);
    if (!weaponLocation) {
      return weapon;
    }

    const destroyedKinds = new Set(
      destroyedFcs
        .filter(
          (entry) =>
            entry.linkedWeaponId === undefined &&
            normalizedKey(entry.location) === weaponLocation,
        )
        .map((entry) => entry.kind),
    );

    return destroyedKinds.size > 0
      ? stripDestroyedArtemisGuidance(weapon, destroyedKinds)
      : weapon;
  });
}
