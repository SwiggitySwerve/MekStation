/**
 * The MRM launchers an Apollo fire control system aims: -1 to hit and -1 to the
 * cluster roll, whatever ECM covers the shot (MegaMek 48fcb2f64a1b,
 * ComputeToHit.java:263-265 and 895-899, MissileWeaponHandler.java:196-200,
 * TWRulesWeapons.java:113-126).
 */
import type { IUnitGameState } from '@/types/gameplay';

/** The ids of the launchers a unit's Apollo systems are linked to. */
export function apolloWeaponIdsFromWeapons(
  weapons: readonly { readonly id: string; readonly hasApollo?: boolean }[],
): readonly string[] | undefined {
  const ids = weapons.filter((w) => w.hasApollo === true).map((w) => w.id);
  return ids.length > 0 ? ids : undefined;
}

/** Whether a working Apollo system aims this weapon of a unit in battle. */
export function isApolloGuided(
  unit: Pick<IUnitGameState, 'apolloWeaponIds' | 'destroyedArtemisFcs'>,
  weaponId: string | undefined,
): boolean {
  return (
    weaponId !== undefined &&
    unit.apolloWeaponIds?.includes(weaponId) === true &&
    !unit.destroyedArtemisFcs?.some(
      ({ kind, linkedWeaponId }) =>
        kind === 'apollo' && linkedWeaponId === weaponId,
    )
  );
}
