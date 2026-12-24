/**
 * Optional rules a player can switch on for a battle, as ids in
 * `config.optionalRules`. Quick Game and encounters offer the same ones.
 */
import { CAPPED_AMMO_EXPLOSIONS } from '@/utils/gameplay/ammoTracking/cappedExplosions';
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale/forcedWithdrawalId';
import { WALK_BACKWARDS_LEVELS } from '@/utils/gameplay/movement/backwardMove';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers/battleQuirks';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

/** A hosted match and a campaign offer these two as well. */
const PLAY_WITHOUT_QUIRKS = {
  id: QUIRKS_OFF,
  label: 'Play Without Quirks',
  description:
    "Design quirks change nothing in this battle. Without this every unit's quirks apply.",
} as const;

const CAPPED_EXPLOSIONS = {
  id: CAPPED_AMMO_EXPLOSIONS,
  label: 'Capped Ammo Explosions',
  description:
    "An explosion inside a 'Mech does at most 20 damage to its structure, 10 with CASE and 1 with CASE II, and wounds the pilot once. The rest blows out armor, at the rear in a torso. Without this the full damage spreads inward and the pilot takes 2 wounds.",
} as const;

export const HOSTED_BATTLE_RULES = [
  PLAY_WITHOUT_QUIRKS,
  CAPPED_EXPLOSIONS,
] as const;

export const BATTLE_SETUP_RULES = [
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
  {
    id: WALK_BACKWARDS_LEVELS,
    label: 'Walk Backwards Between Levels',
    description:
      "A 'Mech may walk backwards up or down one level, with a piloting roll for each such step. Without this a backward move stays on one level.",
  },
  ...HOSTED_BATTLE_RULES,
] as const;
