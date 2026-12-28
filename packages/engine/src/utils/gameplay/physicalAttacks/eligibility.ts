/**
 * getEligiblePhysicalAttacks: one row per physical attack type (punch and kick
 * per limb, charge, DFA, push and equipped melee weapons) for a target up to one
 * hex away. Eligible rows have an empty `restrictionsFailed`; the others carry
 * the blocking reason codes, so the UI can show a disabled row with a tooltip
 * without repeating rules logic. A null or more distant target gives no rows.
 */

import {
  type IUnitGameState,
  type IGameState,
  MovementType,
} from '@/types/gameplay';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import type { IEligibilityContext } from './eligibilityContext';
import type { IPhysicalAttackOption } from './types';

import { coordToKey, hexDistance } from '../hexMath';
import { physicalTypeAllowed, isAdjacentEnemy } from '../physicalTiming';
import { buildEligibilityAttackOptions } from './eligibilityAttackOptions';
import { buildEligibilityBaseInput } from './eligibilityBaseInput';

export type { IEligibilityContext } from './eligibilityContext';

/**
 * Per spec scenario "Fully-intact mech returns punch + kick options":
 * the canonical entry point. Returns an empty list when target is null or
 * more than 1 hex away. Otherwise emits the physical attack projection rows
 * built by the focused eligibility helpers.
 */
export function getEligiblePhysicalAttacks(
  attacker: IUnitGameState | null,
  target: IUnitGameState | null,
  context: IEligibilityContext,
  state?: IGameState,
): readonly IPhysicalAttackOption[] {
  if (!attacker || !target) return [];
  if (attacker.destroyed || !getUnitOperability(target).onField) {
    return [];
  }

  if (state?.sequencedTurns && !isAdjacentEnemy(attacker, target)) return [];
  const targetDistance = hexDistance(attacker.position, target.position);
  if (targetDistance > 1) return [];

  const baseInput = buildEligibilityBaseInput({
    attacker,
    target,
    context: {
      ...context,
      limbsInAttackerHex:
        context.limbsInAttackerHex ??
        state?.limbsInHex?.[coordToKey(attacker.position)],
    },
    targetDistance,
  });

  const options = buildEligibilityAttackOptions({
    baseInput,
    context,
    targetDistance,
    targetId: target.id,
    chargeAttackerJumpedThisTurn:
      attacker.movementThisTurn === MovementType.Jump,
  });
  return state
    ? options.filter((option) =>
        physicalTypeAllowed(state, attacker, option.attackType),
      )
    : options;
}
