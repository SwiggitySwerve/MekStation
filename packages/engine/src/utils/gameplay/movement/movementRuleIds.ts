/**
 * Optional movement rules, as ids in `config.optionalRules`, off unless
 * switched on. This file imports nothing, so any module may read an id while
 * the rules themselves are still loading.
 */

/**
 * A ground unit may walk backwards up or down one level. A 'Mech makes a
 * piloting roll for each such step and a vehicle a driving roll; infantry and
 * ProtoMechs roll nothing (MegaMek 48fcb2f64 OptionsConstants
 * `tacops_walk_backwards`, MoveStep.java:4050-4085,
 * MovePathHandler.java:4629-4673).
 */
export const WALK_BACKWARDS_LEVELS = 'tacops_walk_backwards';

/** TacOps sprinting (`sprint.ts`). */
export const TACOPS_SPRINT = 'tacops_sprint';
