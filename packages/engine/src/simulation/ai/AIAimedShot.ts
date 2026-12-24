/**
 * Where the computer aims a volley, after MegaMek's bot (48fcb2f64a1b,
 * client/bot/princess). `aimedShots.ts` says which weapons may aim.
 */
import type { IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';

import { FiringArc } from '@/types/gameplay';
import { aimableLocations } from '@/utils/gameplay/aimedShots';
import { clusterRackSize } from '@/utils/gameplay/clusterWeapons/missileRack';
import { isRepresentedTargetImmobile } from '@/utils/gameplay/combatImmobility';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { normalizeWeaponMountLocation } from '@/utils/gameplay/hullDownRestrictions';

import type { IAIUnitState, IWeapon } from './types';

import { estimateAIAttackToHit } from './AITargetToHitEstimate';

/** Highest target number aimed at: an immobile target (Princess.java:150,2941-2942). */
const IMMOBILE_MAX_TARGET_NUMBER = 12;
/** The same for any other target: 10 less the default self-preservation of 5
 * (Princess.java:2944, BehaviorSettings.java:159). */
const MOBILE_MAX_TARGET_NUMBER = 5;
/** What the bot adds to the ordinary number for aiming (Princess.java:170). */
const AIMED_SHOT_MODIFIER = 3;
/** Armor plus structure at which a location is nearly gone (Princess.java:160). */
const DESTRUCTION_THREAT = 5;
/** An arm holding a weapon this strong is worth aiming at (Princess.java:187,2928-2930). */
const BIG_GUN_DAMAGE = 10;

interface IAimedShot {
  readonly targetNumber: number;
  readonly damage: number;
}

/** Armor and structure left in the location the bot would aim at. */
interface IAimPoint {
  readonly location: AimedLocation;
  readonly armor: number;
  readonly structure: number;
}

export const holdsBigGun = (
  target: IAIUnitState,
  ...mounts: readonly string[]
): boolean =>
  target.weapons.some(
    (weapon) =>
      weapon.damage >= BIG_GUN_DAMAGE &&
      clusterRackSize(weapon.id, weapon.name) === undefined &&
      mounts.includes(normalizeWeaponMountLocation(weapon.location) ?? ''),
  );

/** The weakest of the locations the bot considers (Princess.java:2698-2787). */
function weakestLocation(
  target: IAIUnitState,
  victim: IUnitGameState,
  allowed: readonly AimedLocation[],
  fromBehind: boolean,
): IAimPoint | undefined {
  const standing = (location: AimedLocation): boolean =>
    allowed.includes(location) && (victim.structure[location] ?? 0) > 0;
  const ranked: AimedLocation[] = [];
  // Arms only for what they carry. A quad's front legs are its arms.
  if (holdsBigGun(target, 'right_arm', 'front_right_leg'))
    ranked.push('right_arm');
  if (holdsBigGun(target, 'left_arm', 'front_left_leg'))
    ranked.push('left_arm');
  ranked.push(
    'right_torso',
    'left_torso',
    'center_torso',
    'right_leg',
    'left_leg',
  );

  let best: IAimPoint | undefined;
  for (const location of ranked.filter(standing)) {
    const rear =
      fromBehind && location.endsWith('torso') ? `${location}_rear` : location;
    const armor = Math.max(victim.armor[rear] ?? 0, 0);
    const structure = victim.structure[location] ?? 0;
    if (
      !best ||
      armor < best.armor ||
      best.armor + best.structure > armor + structure
    )
      best = { location, armor, structure };
    // Nothing beats a torso with no armor.
    if (best.armor === 0 && best.location.endsWith('torso')) break;
  }
  return best;
}

/** Whether the shots that could be aimed at a moving target would tell on the
 * location (Princess.java:2789-2816). */
function worthAiming(
  { armor, structure }: IAimPoint,
  shots: readonly IAimedShot[],
): boolean {
  const limit =
    MOBILE_MAX_TARGET_NUMBER +
    (armor + structure <= DESTRUCTION_THREAT ? 1 : 0);
  const near = shots.filter(
    (shot) => shot.targetNumber + AIMED_SHOT_MODIFIER <= limit,
  );
  const total = near.reduce((sum, shot) => sum + shot.damage, 0);
  return (
    total > 0 &&
    (near.some((shot) => shot.damage >= armor) || 0.4 * total >= armor)
  );
}

/** The bot's choice to aim: `location` is absent when a shot misses its limit. */
interface IAimChoice {
  readonly location: AimedLocation | undefined;
}

/**
 * Where to aim this volley, or undefined when the bot picks no point worth
 * aiming at. Every weapon of the volley that may aim shares the aim, so each
 * has to meet the bot's limit (Princess.java:2975-2993). The bot aims a moving
 * target only with a targeting computer and never through partial cover
 * (Princess.java:1908-1931,2519).
 */
export function chooseAim({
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
}): IAimChoice | undefined {
  const shooter = attacker.estimatedShotContext?.unit;
  const victim = target.estimatedShotContext?.unit;
  // Aerospace units do not aim (Princess.java:2378-2384).
  if (!shooter || !victim || attacker.combatStateKind === 'aero') return;
  const immobile = isRepresentedTargetImmobile(victim);
  if (!immobile && shooter.targetingComputerEquipment !== true) return;

  let allowed: readonly AimedLocation[] = [];
  const shots: IAimedShot[] = [];
  for (const weapon of volley) {
    const { id, name } = weapon;
    const locations = aimableLocations(shooter, victim, {
      id,
      name,
      mode: weaponModes?.[id],
    });
    if (locations.length === 0) continue;
    const estimate = estimateAIAttackToHit(attacker, target, { weapon, grid });
    if (estimate.impossible) continue;
    if (estimate.partialCover) return;
    allowed = locations;
    shots.push({ targetNumber: estimate.finalToHit, damage: weapon.damage });
  }
  if (shots.length === 0) return;

  const point = weakestLocation(
    target,
    victim,
    allowed,
    calculateFiringArc(attacker.position, target.position, target.facing) ===
      FiringArc.Rear,
  );
  if (!point || (!immobile && !worthAiming(point, shots))) return;

  const inLimit = shots.every(({ targetNumber, damage }) => {
    // A shot that alone can take the location off is allowed one more.
    const limit =
      (immobile ? IMMOBILE_MAX_TARGET_NUMBER : MOBILE_MAX_TARGET_NUMBER) +
      (damage >= point.armor + point.structure ? 1 : 0);
    return targetNumber + (immobile ? 0 : AIMED_SHOT_MODIFIER) <= limit;
  });
  return { location: inLimit ? point.location : undefined };
}
