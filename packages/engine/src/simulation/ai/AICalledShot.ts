/**
 * The shots the computer calls, after MegaMek's bot (48fcb2f64a1b,
 * client/bot/princess). `calledShots.ts` says what may be called; the caller
 * asks only when the bot picked no location to aim at (Princess.java:1933-1936).
 */
import type { IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { CalledShot } from '@/types/gameplay/CombatLocationTypes';

import { FiringArc } from '@/types/gameplay';
import { callableShots } from '@/utils/gameplay/calledShots';
import { CALLED_SHOTS } from '@/utils/gameplay/calledShotsId';
import { clusterRackSize } from '@/utils/gameplay/clusterWeapons/missileRack';
import { isRepresentedTargetImmobile } from '@/utils/gameplay/combatImmobility';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';

import type { IAIUnitState, IWeapon } from './types';

import { holdsBigGun } from './AIAimedShot';
import { estimateAIAttackToHit } from './AITargetToHitEstimate';

/** 10 less the default self-preservation of 5 (Princess.java:2944,
 * BehaviorSettings.java:159). */
const MAX_TARGET_NUMBER = 5;
/** What calling a shot costs (Princess.java:175). */
const CALLED_SHOT_MODIFIER = 3;
/** A weapon on the cluster table may need this much more (Princess.java:2999-3006). */
const CLUSTER_ALLOWANCE = 2;
/** Armor plus structure at which a head is nearly gone (Princess.java:160). */
const DESTRUCTION_THREAT = 5;
/** The armor an infantry shooter calls weak (Princess.java:155,2872-2874). */
const INFANTRY_WEAK_ARMOR = 10;

/**
 * High or Low on a 'Mech struck from the front or behind (Princess.java:
 * 2847-2915): High on a weak head or proportionally more weak upper locations,
 * else Low on a weak leg. The bot also calls Low on a fast or jumping target
 * with neither; its movement points are not known here, so that call is not
 * made.
 */
function highOrLow(
  target: IAIUnitState,
  victim: IUnitGameState,
  fromBehind: boolean,
  weakArmor: number,
): CalledShot | undefined {
  const armor = (location: string): number =>
    victim.armor[
      fromBehind && location.endsWith('torso') ? `${location}_rear` : location
    ] ?? 0;
  const intact = (location: string): boolean =>
    (victim.structure[location] ?? 0) > 0;

  const upper = ['right_torso', 'left_torso', 'center_torso'];
  if (intact('right_arm') && holdsBigGun(target, 'right_arm'))
    upper.push('right_arm');
  if (intact('left_arm') && holdsBigGun(target, 'left_arm'))
    upper.push('left_arm');
  const weakUpper = upper.filter((at) => armor(at) <= weakArmor).length;

  const legs = ['right_leg', 'left_leg'];
  const weakLegs = legs.every(intact)
    ? legs.filter((at) => armor(at) <= weakArmor).length
    : 0;

  const head = (victim.armor.head ?? 0) + (victim.structure.head ?? 0);
  if (head <= DESTRUCTION_THREAT || weakUpper / upper.length > weakLegs / 2)
    return 'high';
  return weakLegs >= 1 ? 'low' : undefined;
}

/**
 * The calls of this volley by weapon, or none. The bot calls only on a 'Mech
 * that can move, never through partial cover, and only with a shot that needs
 * 2 or less uncalled; a cluster weapon then joins on up to 2 more
 * (Princess.java:1908-1952,2519,2626-2655,2996-3013). Aerospace units do not
 * call (Princess.java:2378-2384).
 */
export function chooseCalledShots({
  attacker,
  target,
  volley,
  weaponModes,
  grid,
}: {
  readonly attacker: IAIUnitState;
  readonly target: IAIUnitState;
  readonly volley: readonly IWeapon[];
  readonly weaponModes?: Readonly<Record<string, string>>;
  readonly grid?: IHexGrid;
}): Readonly<Record<string, CalledShot>> | undefined {
  const victim = target.estimatedShotContext?.unit;
  if (!attacker.calledShots || attacker.combatStateKind === 'aero' || !victim)
    return;
  // Only a 'Mech may be called High.
  const callable = callableShots([CALLED_SHOTS], victim, false);
  if (!callable.includes('high') || isRepresentedTargetImmobile(victim)) return;

  const shots = volley.flatMap((weapon) => {
    const estimate = estimateAIAttackToHit(attacker, target, { weapon, grid });
    return estimate.impossible ? [] : [{ weapon, estimate }];
  });
  if (shots.some(({ estimate }) => estimate.partialCover)) return;
  const within = (allowance: number, targetNumber: number): boolean =>
    targetNumber + CALLED_SHOT_MODIFIER <= MAX_TARGET_NUMBER + allowance;
  const working = shots.filter(({ estimate }) =>
    within(0, estimate.finalToHit),
  );
  if (working.length === 0) return;

  const arc = calculateFiringArc(
    attacker.position,
    target.position,
    target.facing,
  );
  const infantry = attacker.combatStateKind === 'platoon';
  // From a side the call turns the target so the shot strikes toward its rear.
  const direction =
    arc === FiringArc.Left
      ? 'right'
      : arc === FiringArc.Right
        ? 'left'
        : highOrLow(
            target,
            victim,
            arc === FiringArc.Rear,
            infantry
              ? INFANTRY_WEAK_ARMOR
              : Math.floor(
                  working.reduce((sum, shot) => sum + shot.weapon.damage, 0) /
                    working.length,
                ),
          );
  if (!direction) return;

  const calls = shots
    .filter(({ weapon: { id, name }, estimate }) =>
      within(
        infantry ||
          weaponModes?.[id] === 'Cluster' ||
          clusterRackSize(id, name) !== undefined
          ? CLUSTER_ALLOWANCE
          : 0,
        estimate.finalToHit,
      ),
    )
    .map(({ weapon }) => [weapon.id, direction] as const);
  return calls.length ? Object.fromEntries(calls) : undefined;
}
