/**
 * The hardened-armor critical modifier of a BA leg attack and the outcome
 * record that `applyInteractiveSessionLegAttack` puts on its event. The leg
 * attack a battle resolves is in `../physicalAttacks/legAttack.ts`.
 */

/**
 * `-2` crit modifier when the targeted location has Hardened armor (MegaMek
 * 48fcb2f64 LegAttackHandler.java:152-155).
 */
export const LEG_ATTACK_HARDENED_CRIT_MODIFIER = -2;

/** The side of a 'Mech leg. */
type LegSide = 'left' | 'right';

/** Outcome of a resolved leg attack. */
export interface ILegAttackResolution {
  /** True when the attack hit. */
  readonly hit: boolean;
  /** Total damage applied to the target (0 on miss). */
  readonly damage: number;
  /** Hit-location label. */
  readonly hitLocation: string;
  /** Net crit modifier (Hardened: -2; HUMAN_TRO_MEK: +1). */
  readonly critModifier: number;
  /** The leg first rolled, when the target has legs. */
  readonly rolledLegSide?: LegSide;
}
