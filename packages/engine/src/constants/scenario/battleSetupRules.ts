/**
 * Optional rules a player can switch on for a battle, as ids in
 * `config.optionalRules`. Quick Game and encounters offer the same ones.
 */
import { CAPPED_AMMO_EXPLOSIONS } from '@/utils/gameplay/ammoTracking/cappedExplosions';
import {
  CORE_IMMOBILE_CHARGE,
  CORE_LEG_DAMAGE,
  CORE_SEATBELT,
  CORE_WATER,
} from '@/utils/gameplay/coreRules';
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale/forcedWithdrawalId';
import { WALK_BACKWARDS_LEVELS } from '@/utils/gameplay/movement/backwardMove';
import { TACOPS_SPRINT } from '@/utils/gameplay/movement/sprint';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers/battleQuirks';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

/** A hosted match and a campaign offer this as well. */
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

/** The heading every screen puts over the Core house rules. */
export const CORE_RULES_HEADING = 'Core Rules';

/** The Core rules a player can switch on; off, Total Warfare applies. */
export const CORE_BATTLE_RULES = [
  CAPPED_EXPLOSIONS,
  {
    id: CORE_LEG_DAMAGE,
    label: 'Lighter Leg Damage',
    description:
      "Each destroyed hip or leg actuator costs 1 MP, never below 1, and a 'Mech that lost a leg can still run.",
  },
  {
    id: CORE_IMMOBILE_CHARGE,
    label: 'Easier Charges at Immobile Targets',
    description:
      "A charge or death from above at an immobile target counts the target's piloting skill as 4, whatever it is.",
  },
  {
    id: CORE_SEATBELT,
    label: 'Simpler Seatbelt Rolls',
    description:
      "The pilot's roll to avoid a wound in a fall takes only piloting skill and the levels fallen, and a shut down 'Mech's pilot is hurt without a roll.",
  },
  {
    id: CORE_WATER,
    label: 'Easier Water Movement',
    description:
      "A 'Mech walks into water without a piloting roll and may run through water, still rolling when it runs in.",
  },
  {
    id: WALK_BACKWARDS_LEVELS,
    label: 'Walk Backwards Between Levels',
    description:
      "A 'Mech may walk backwards up or down one level, with a piloting roll for each such step. Without this a backward move stays on one level.",
  },
] as const;

/** A hosted match offers these; a campaign has an option for each. */
export const HOSTED_BATTLE_RULES = [
  PLAY_WITHOUT_QUIRKS,
  ...CORE_BATTLE_RULES,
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
    id: TACOPS_SPRINT,
    label: 'Sprinting',
    description:
      "A 'Mech may sprint, moving up to twice its walking MP for 3 heat. That turn it cannot attack or spot, and its piloting rolls take +2.",
  },
  ...HOSTED_BATTLE_RULES,
] as const;
