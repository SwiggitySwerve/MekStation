import type { IWeaponAttack } from '@/types/gameplay';

import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { nemesisInterceptors } from '@/utils/gameplay/designatorMarkers';
/**
 * Missiles that may go for a friendly unit with an iNarc Nemesis pod first.
 * The number for that shot is set at the declaration, by the same projection
 * as the shot's own; the roll is made at resolution
 * (MissileWeaponHandler.java:704-745).
 */
import { entryAt } from '@/utils/indexed';

import type { IApplyAttackInput } from './InteractiveSession.actions.attackTypes';

/** The shot at that unit; undefined when it cannot be shot at. */
function redirectedShot(
  input: IApplyAttackInput,
  targetId: string,
  weapon: IWeaponAttack,
): NonNullable<IWeaponAttack['nemesisShots']>[number] | undefined {
  const shot = projectCommittedAttack({
    input: {
      session: input.session,
      grid: input.grid,
      attackerId: input.attackerId,
      targetId,
      weaponModesByWeaponId: input.weaponModesByWeaponId,
    },
    weaponAttacks: [weapon],
    targetHex: entryAt(input.session.currentState.units, targetId).position,
  });
  if (!shot?.attackable || shot.toHitNumber === undefined) return undefined;
  // A redirected shot is no secondary target (ComputeAttackerToHitMods.java:209).
  const all = shot.toHitModifiers ?? [];
  const modifiers = all.filter((mod) => mod.name !== 'Secondary Target');
  const secondary = all
    .filter((mod) => mod.name === 'Secondary Target')
    .reduce((sum, mod) => sum + mod.value, 0);
  return { targetId, toHitNumber: shot.toHitNumber - secondary, modifiers };
}

/** Note on each confusable weapon the shots that come before its own. */
export function withNemesisShots(
  input: IApplyAttackInput,
  weapons: readonly IWeaponAttack[],
): readonly IWeaponAttack[] {
  const { units } = input.session.currentState;
  return weapons.map((weapon) => {
    const nemesisShots = nemesisInterceptors(
      units,
      input.attackerId,
      input.targetId,
      {
        weapon: { id: weapon.weaponId, name: weapon.weaponName },
        ammunition: weapon.weaponName,
        ammoState: usableAmmo(entryAt(units, input.attackerId)),
        indirect: weapon.mode === 'Indirect',
        artemisLinked: weapon.guidance !== undefined,
      },
    ).flatMap((targetId) => redirectedShot(input, targetId, weapon) ?? []);
    return nemesisShots.length ? { ...weapon, nemesisShots } : weapon;
  });
}
