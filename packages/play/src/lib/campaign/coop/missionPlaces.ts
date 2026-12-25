import { CONVOY_SIZE } from '@/utils/gameplay/convoy/convoy';

/** Players who can put units into one co-op battle: the game master and two more. */
export const MISSION_DEPLOY_LIMIT = 3;

/** Most units one player's force can bring into a co-op mission. */
export const COOP_FORCE_UNIT_LIMIT = 8;

/**
 * The most units an enemy sends against `playerUnits`: half as many again, and
 * at least two more. MekHQ has no limit; with fewer, lighter designs could not
 * reach the strength of a large force.
 */
export function largestEnemy(playerUnits: number): number {
  return playerUnits + Math.max(2, Math.floor(playerUnits / 2));
}

/** Most units an employer sends to one battle (`employerAllies.ts`). */
export const EMPLOYER_UNIT_LIMIT = 2;

/**
 * Most units one co-op mission match holds, the enemy included: every place
 * taken by a full force, the employer's units, and the largest enemy the
 * players can meet with a convoy.
 */
export const COOP_MISSION_UNIT_LIMIT =
  MISSION_DEPLOY_LIMIT * COOP_FORCE_UNIT_LIMIT +
  EMPLOYER_UNIT_LIMIT +
  largestEnemy(MISSION_DEPLOY_LIMIT * COOP_FORCE_UNIT_LIMIT) +
  CONVOY_SIZE;
