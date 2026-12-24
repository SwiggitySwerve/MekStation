/**
 * Optional rules a player can switch on for a battle, as ids in
 * `config.optionalRules`. Quick Game and encounters offer the same ones.
 */
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale/forcedWithdrawalId';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers/battleQuirks';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

export interface IBattleSetupRule {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  /** Listing the id switches this one off; not listed means on. */
  readonly listedWhenOff?: true;
}

/** A hosted match offers this one too. */
export const USE_DESIGN_QUIRKS: IBattleSetupRule = {
  id: QUIRKS_OFF,
  label: 'Use Design Quirks',
  description: "Every unit's design quirks apply in this battle.",
  listedWhenOff: true,
};

export const BATTLE_SETUP_RULES: readonly IBattleSetupRule[] = [
  {
    id: FORCED_WITHDRAWAL,
    label: 'Forced Withdrawal',
    description:
      'A crippled unit, and every unit of a side whose morale breaks, withdraws toward the nearest edge. The computer moves its own units there; you move yours. A withdrawing unit leaves the battle when it reaches that edge.',
  },
  {
    id: TURN_LIMIT_BY_DAMAGE,
    label: 'Decide Turn Limit by Damage',
    description:
      'At the turn limit the side that dealt more damage wins. Without this the battle is a draw.',
  },
  USE_DESIGN_QUIRKS,
];

/** Whether a battle with these stored ids is played with the rule. */
export function isSetupRuleOn(
  { id, listedWhenOff }: IBattleSetupRule,
  stored: readonly string[] | undefined,
): boolean {
  return (stored?.includes(id) ?? false) !== (listedWhenOff ?? false);
}

/** The stored ids once the rule is switched on or off. */
export function withSetupRule(
  { id, listedWhenOff }: IBattleSetupRule,
  on: boolean,
  stored: readonly string[],
): readonly string[] {
  const others = stored.filter((rule) => rule !== id);
  return on !== (listedWhenOff ?? false) ? [...others, id] : others;
}
