/**
 * Map "no weapon can engage" markers for the composing unit. Each enemy is
 * judged by `deriveWeaponLegalityForTarget` with the inputs the Attack
 * Intent Composer gives it (AttackIntentComposer.model.ts): the attacker's
 * full arc context with roster unit type (zero-range infantry and battle
 * armor eligibility), the real attacker and target units as range endpoints
 * (grounded DropShip footprints), and only the units the viewer can see.
 * MegaMek 48fcb2f64a1b Compute.java:1538-1548 and 2003-2017.
 */

import type {
  Facing,
  GameSide,
  IGameState,
  IGameUnit,
  IHexGrid,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  deriveWeaponLegalityForTarget,
  intentWeaponGeometry,
} from '@/lib/battle-session/planning/attackIntent.derive';

export interface IAttackInfeasibilityInput {
  readonly attackerId: string | null;
  readonly currentState: Pick<IGameState, 'units'>;
  /** Session roster: side and the unit type live state may lack. */
  readonly roster: readonly Pick<IGameUnit, 'id' | 'side' | 'unitType'>[];
  readonly weapons: readonly IWeaponStatus[];
  readonly grid: IHexGrid | null;
  readonly playerSide: GameSide;
  readonly composedTwist: Facing | null;
  readonly composedFrontTurret?: Facing | null;
  /**
   * Whether the viewer can see a unit, by the rule its map token's fog
   * status follows (`isUnitHiddenFromViewer`). The markers feed the tokens,
   * so the tokens themselves cannot be read here.
   */
  readonly isVisibleToViewer: (unitId: string) => boolean;
}

/** Unit id to the first blocked reason, for each visible enemy no weapon can engage. */
export function deriveAttackInfeasibleReasons(
  input: IAttackInfeasibilityInput,
): Record<string, string> {
  const { attackerId, currentState, grid, weapons } = input;
  if (!attackerId || !grid || weapons.length === 0) return {};
  const attackerState = currentState.units[attackerId];
  if (!attackerState) return {};
  const geometry = intentWeaponGeometry(
    attackerId,
    attackerState,
    input.roster,
  );
  const reasons: Record<string, string> = {};
  for (const { id: unitId, side } of input.roster) {
    if (side === input.playerSide) continue;
    const state = currentState.units[unitId];
    if (!state || state.destroyed || !input.isVisibleToViewer(unitId)) continue;
    const options = deriveWeaponLegalityForTarget({
      weapons,
      ...geometry.forTarget(state),
      composedTwist: input.composedTwist,
      composedFrontTurret: input.composedFrontTurret,
      grid,
      minimumRangeApplies: true,
    });
    if (!options.some((option) => option.available)) {
      reasons[unitId] =
        options.find((option) => option.blockedReason)?.blockedReason ??
        'No weapon can engage';
    }
  }
  return reasons;
}
