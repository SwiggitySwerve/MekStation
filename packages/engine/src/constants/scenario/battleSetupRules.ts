/**
 * Optional rules a player can switch on for a battle, as ids in
 * `config.optionalRules`. Quick Game and encounters offer the same ones.
 */
import { CAPPED_AMMO_EXPLOSIONS } from '@/utils/gameplay/ammoTracking/cappedExplosions';
import { CALLED_SHOTS } from '@/utils/gameplay/calledShotsId';
import { ATM_GROUPS_OF_SIX } from '@/utils/gameplay/clusterWeapons/atmGroups';
import { ECM_LINE_ENDS_ONLY } from '@/utils/gameplay/electronicWarfare/lineRule';
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale/forcedWithdrawalId';
import { NARC_TO_HIT } from '@/utils/gameplay/narcToHitId';
import { PRONE_FIRE_ONE_ARM } from '@/utils/gameplay/proneFireId';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers/battleQuirks';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

const PLAY_WITHOUT_QUIRKS = {
  id: QUIRKS_OFF,
  label: 'Play Without Quirks',
  description:
    "Design quirks change nothing in this battle. Without this every unit's quirks apply.",
} as const;

export const CAPPED_EXPLOSIONS = {
  id: CAPPED_AMMO_EXPLOSIONS,
  label: 'Capped Ammo Explosions',
  description:
    "An explosion inside a 'Mech does at most 20 damage to its structure (10 with CASE, 1 with CASE II), blows the rest out through the armor and wounds the pilot once.",
} as const;

export const NARC_HELPS_TO_HIT = {
  id: NARC_TO_HIT,
  label: 'Narc Improves To-Hit',
  description:
    "Missiles fired directly at a target with your side's Narc pod also get -1 to hit, unless ECM covers the target.",
} as const;

export const ATM_GROUPS = {
  id: ATM_GROUPS_OF_SIX,
  label: 'ATM Hits in Groups of 6',
  description:
    'Missiles from an ATM strike in groups of 6 damage points instead of 5, for the same total damage.',
} as const;

export const PRONE_ONE_ARM = {
  id: PRONE_FIRE_ONE_ARM,
  label: 'Prone Fire With One Arm',
  description:
    "A prone 'Mech that has lost one arm may still fire, but not the weapons in the arm it leans on.",
} as const;

export const ECM_ENDS_ONLY = {
  id: ECM_LINE_ENDS_ONLY,
  label: 'ECM Only at the Two Ends',
  description:
    'Enemy ECM between two units jams only when it covers one of their two hexes, not every hex on the line between them.',
} as const;

/**
 * Rules of the Core rulebook that a player can choose over Total Warfare's.
 * Every place that offers battle rules lists them under this heading.
 */
export const CORE_RULES_HEADING = 'Core Rules';
export const CORE_RULES = [
  CAPPED_EXPLOSIONS,
  NARC_HELPS_TO_HIT,
  ATM_GROUPS,
  PRONE_ONE_ARM,
  ECM_ENDS_ONLY,
] as const;

export const CALLED_SHOTS_OPTION = {
  id: CALLED_SHOTS,
  label: 'Called Shots',
  description:
    'A weapon may call its shot High, Low, Left or Right for +3 to hit, which changes where it lands.',
} as const;

/** What a hosted match offers besides the Core rules. */
export const HOSTED_BATTLE_RULES = [
  PLAY_WITHOUT_QUIRKS,
  CALLED_SHOTS_OPTION,
] as const;

/** What Quick Game and encounters offer besides the Core rules. */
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
  ...HOSTED_BATTLE_RULES,
] as const;
