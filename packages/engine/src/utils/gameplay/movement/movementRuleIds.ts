/**
 * Optional movement rules, as ids in `config.optionalRules`, off unless
 * switched on. This file imports nothing, so any module may read an id while
 * the rules themselves are still loading.
 */

/**
 * A 'Mech may walk backwards up or down one level with a piloting roll for
 * each such step (MegaMek 48fcb2f64 OptionsConstants `tacops_walk_backwards`,
 * MoveStep.java:4050-4085, MovePathHandler.java:4629-4652). MegaMek also lets
 * vehicles do it with a driving roll, which this app does not roll.
 */
export const WALK_BACKWARDS_LEVELS = 'tacops_walk_backwards';

/** TacOps sprinting (`sprint.ts`). */
export const TACOPS_SPRINT = 'tacops_sprint';
