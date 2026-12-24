/**
 * Forced Withdrawal rule.
 *
 * The Forced Withdrawal optional rule (`FORCED_WITHDRAWAL` in
 * `config.optionalRules`; older battles carry the flag `forcedWithdrawal`)
 * compels a unit to withdraw when its side's
 * `battleMorale` breaks, or when the unit is crippled. This module
 * holds the eligibility predicates — pure functions over the derived
 * state — that the end-of-phase check consults.
 */

import {
  type GameSide,
  MORALE_LEVELS,
  type IGameConfig,
  type IGameState,
  type IUnitGameState,
  type MoraleLevel,
  type SideRecord,
} from '@/types/gameplay';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { isRetreatVictory } from '@/utils/gameplay/objectives/retreatVictory';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import { FORCED_WITHDRAWAL } from './forcedWithdrawalId';

export { FORCED_WITHDRAWAL };

/** Whether a battle makes crippled units and broken sides withdraw. */
export function forcedWithdrawalApplies(
  config: Pick<
    IGameConfig,
    'forcedWithdrawal' | 'optionalRules' | 'victoryConditions'
  >,
): boolean {
  return (
    config.forcedWithdrawal === true ||
    config.optionalRules.includes(FORCED_WITHDRAWAL) ||
    isRetreatVictory(config.victoryConditions)
  );
}

/**
 * A side's morale is "broken" when it is `BROKEN` or worse (`ROUTED`).
 * Ordinal comparison against the canonical `MORALE_LEVELS` order.
 */
export function isSideMoraleBroken(level: MoraleLevel): boolean {
  return MORALE_LEVELS.indexOf(level) <= MORALE_LEVELS.indexOf('BROKEN');
}

/**
 * The reason a unit is eligible for forced withdrawal, or `null` when
 * it is not. `'morale-broken'` takes precedence over `'crippled'` so a
 * unit on a broken side is reported as morale-broken even if it is also
 * crippled — matches the spec's per-scenario emphasis.
 */
type ForcedWithdrawalReason = 'morale-broken' | 'crippled';

/**
 * Decide whether `unit` should be forced to withdraw given the side's
 * current `battleMorale`. Returns the reason, or `null` when the unit
 * is not eligible. A unit that has already left play (destroyed or
 * already withdrawn / retreated) is never eligible.
 */
export function forcedWithdrawalReasonFor(
  unit: IUnitGameState,
  battleMorale: Readonly<SideRecord<MoraleLevel>> | undefined,
): ForcedWithdrawalReason | null {
  if (!getUnitOperability(unit).onField) return null;
  // A unit already flagged to withdraw must not be re-triggered.
  if (unit.isWithdrawing || unit.isRetreating) return null;

  const sideMorale = battleMorale?.[unit.side];
  if (sideMorale !== undefined && isSideMoraleBroken(sideMorale)) {
    return 'morale-broken';
  }
  if (isUnitCrippled(unit)) {
    return 'crippled';
  }
  return null;
}

/**
 * Collect every unit the Forced Withdrawal check should withdraw this
 * pass, paired with its trigger reason. Returns an empty array when no
 * unit is eligible. Caller is responsible for the `forcedWithdrawal`
 * config gate — this function assumes the rule is on.
 */
export function collectForcedWithdrawals(
  state: IGameState,
): readonly { unitId: string; reason: ForcedWithdrawalReason }[] {
  const result: { unitId: string; reason: ForcedWithdrawalReason }[] = [];
  for (const unit of Object.values(state.units)) {
    const reason = forcedWithdrawalReasonFor(unit, state.battleMorale);
    if (reason !== null) {
      result.push({ unitId: unit.id, reason });
    }
  }
  return result;
}
