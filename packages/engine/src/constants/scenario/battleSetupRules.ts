import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
/**
 * Optional rules a player can switch on for a battle, as ids in
 * `config.optionalRules`. Quick Game and encounters offer the same ones.
 */
import { FUEL_CONSUMPTION } from '@/utils/gameplay/aerospace/fuelId';
import { CAPPED_AMMO_EXPLOSIONS } from '@/utils/gameplay/ammoTracking/cappedExplosions';
import { CALLED_SHOTS } from '@/utils/gameplay/calledShotsId';
import { ATM_GROUPS_OF_SIX } from '@/utils/gameplay/clusterWeapons/atmGroups';
import {
  CORE_ANTI_MISSILE,
  CORE_ARTILLERY,
  CORE_AUTOCANNON_HITS,
  CORE_C3_UNDER_ECM,
  CORE_FLAMERS,
  CORE_CONSCIOUSNESS,
  CORE_IMMOBILE_CHARGE,
  CORE_JAM_CLEARING,
  CORE_LARGE_IN_MELEE,
  CORE_BREACHED_LEG,
  CORE_LEGLESS_IMMOBILE,
  CORE_LEG_DAMAGE,
  CORE_LEG_ROLLS,
  CORE_PROBE_ECM,
  CORE_PROBE_SMOKE,
  CORE_SEATBELT,
  CORE_SHIELD_BLOWS,
  CORE_STANDING_UP,
  CORE_STRIKE_PRONE,
  CORE_WATER,
} from '@/utils/gameplay/coreRules';
import { GHOST_TARGETS } from '@/utils/gameplay/electronicWarfare/ghostTargetsId';
import { ECM_LINE_ENDS_ONLY } from '@/utils/gameplay/electronicWarfare/lineRule';
import { PROBES_SEE_THROUGH_WOODS } from '@/utils/gameplay/electronicWarfare/probeWoodsRule';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale/forcedWithdrawalId';
import {
  TACOPS_SPRINT,
  WALK_BACKWARDS_LEVELS,
} from '@/utils/gameplay/movement/movementRuleIds';
import { NARC_TO_HIT } from '@/utils/gameplay/narcToHitId';
import { PRONE_FIRE_ONE_ARM } from '@/utils/gameplay/proneFireId';
import { QUIRKS_OFF } from '@/utils/gameplay/quirkModifiers/battleQuirks';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

export interface IBattleSetupRule {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  /** Listing the id switches this one off; not listed means on. */
  readonly listedWhenOff?: true;
}

export const USE_DESIGN_QUIRKS: IBattleSetupRule = {
  id: QUIRKS_OFF,
  label: 'Use Design Quirks',
  description:
    "A design's built-in strengths and flaws count, such as a cramped cockpit.",
  listedWhenOff: true,
};

export const CAPPED_EXPLOSIONS: IBattleSetupRule = {
  id: CAPPED_AMMO_EXPLOSIONS,
  label: 'Capped Ammo Explosions',
  description:
    "An explosion inside a 'Mech does at most 20 damage to its structure (10 with CASE, 1 with CASE II), blows the rest out through the armor and wounds the pilot once.",
};

export const NARC_HELPS_TO_HIT: IBattleSetupRule = {
  id: NARC_TO_HIT,
  label: 'Narc Improves To-Hit',
  description:
    "Missiles fired directly at a target with your side's Narc pod also get -1 to hit, unless ECM covers the target.",
};

export const ATM_GROUPS: IBattleSetupRule = {
  id: ATM_GROUPS_OF_SIX,
  label: 'ATM Hits in Groups of 6',
  description:
    'Missiles from an ATM strike in groups of 6 damage points instead of 5, for the same total damage.',
};

export const LIGHTER_LEG_DAMAGE: IBattleSetupRule = {
  id: CORE_LEG_DAMAGE,
  label: 'Lighter Leg Damage',
  description:
    "Each destroyed hip or leg actuator costs 1 MP, never below 1, and a 'Mech that lost a leg can still run.",
};

export const IMMOBILE_CHARGES: IBattleSetupRule = {
  id: CORE_IMMOBILE_CHARGE,
  label: 'Charging Immobile Targets',
  description:
    "A charge or death from above at an immobile target counts the target's piloting skill as 4, whatever it is.",
};

export const SIMPLER_SEATBELT: IBattleSetupRule = {
  id: CORE_SEATBELT,
  label: 'Simpler Seatbelt Rolls',
  description:
    "The pilot's roll to avoid a wound in a fall takes only piloting skill and the levels fallen, and a shut down 'Mech's pilot is hurt without a roll.",
};

export const EASIER_WATER: IBattleSetupRule = {
  id: CORE_WATER,
  label: 'Easier Water Movement',
  description:
    "A 'Mech walks into water without a piloting roll and may run through water, still rolling when it runs in.",
};

export const EASIER_ARTILLERY: IBattleSetupRule = {
  id: CORE_ARTILLERY,
  label: 'Easier Long-Range Artillery',
  description:
    'Artillery fired at more than 17 hexes gets +4 to hit instead of +7, the same as at shorter range.',
};

export const EASIER_STANDING: IBattleSetupRule = {
  id: CORE_STANDING_UP,
  label: 'Easier Standing Up',
  description:
    "A 'Mech that tries to stand up gets -1 on its piloting roll, which makes the roll easier.",
};

export const ONE_ROLL_PER_LEG: IBattleSetupRule = {
  id: CORE_LEG_ROLLS,
  label: 'One Roll per Damaged Leg',
  description:
    'Several actuator hits in one leg in the same phase call for one piloting roll, the hardest of them, instead of one for each hit.',
};

export const LEGLESS_IMMOBILE: IBattleSetupRule = {
  id: CORE_LEGLESS_IMMOBILE,
  label: "Legless 'Mechs Are Immobile",
  description:
    "A 'Mech that lost two legs, or all four of four, counts as an immobile target, which is easier to hit.",
};

export const BREACHED_LEG: IBattleSetupRule = {
  id: CORE_BREACHED_LEG,
  label: 'Breached Legs Are Lost',
  description:
    "In a vacuum or trace atmosphere, a 'Mech whose leg is breached falls, and moves, stands and kicks as if that leg were gone.",
};

export const STRIKE_PRONE: IBattleSetupRule = {
  id: CORE_STRIKE_PRONE,
  label: "Hatchets Reach Prone 'Mechs",
  description:
    "Hatchets, swords and other hand weapons can hit a prone 'Mech on the same level, not only one standing a level higher.",
};

export const LARGE_IN_MELEE: IBattleSetupRule = {
  id: CORE_LARGE_IN_MELEE,
  label: 'Large Targets in Melee',
  description:
    'Superheavy units and large support vehicles are 1 easier to hit with punches, kicks and hand weapons, as they are with guns.',
};

export const SHIELD_BLOWS: IBattleSetupRule = {
  id: CORE_SHIELD_BLOWS,
  label: 'Shields in Melee',
  description:
    'A working shield adds 1, 2 or 3 damage by its size to punches of its arm, and a raised shield takes the damage its own charge does to the charger.',
};

export const FIGHT_WHILE_CLEARING: IBattleSetupRule = {
  id: CORE_JAM_CLEARING,
  label: 'Attack While Clearing a Jam',
  description:
    'A unit that clears a jammed Rotary autocannon may still fire its other weapons and make physical attacks. It still cannot run or jump that turn.',
};

export const TOUGHER_AUTOCANNONS: IBattleSetupRule = {
  id: CORE_AUTOCANNON_HITS,
  label: 'Tougher Autocannons',
  description:
    'The first critical hit on an autocannon only damages it, and it goes on firing. The second one destroys it.',
};

export const HOTTER_FLAMERS: IBattleSetupRule = {
  id: CORE_FLAMERS,
  label: 'Flamers Heat and Damage',
  description:
    'Flamers damage and heat a target at once, so there is no choice between the two. Infantry flamers still choose.',
};

export const TWO_SALVO_AMS: IBattleSetupRule = {
  id: CORE_ANTI_MISSILE,
  label: 'Anti-Missile Systems Fire Twice',
  description:
    'An anti-missile system stops up to two missile salvos a turn, not one. Each costs ammunition and heat.',
};

export const HALF_C3_UNDER_ECM: IBattleSetupRule = {
  id: CORE_C3_UNDER_ECM,
  label: 'C3 Works at Half Under ECM',
  description:
    'Enemy ECM no longer cuts a C3 network. A shot whose C3 link is jammed keeps half the range bonus, if the spotter sees the target.',
};

export const PROBES_THROUGH_SMOKE: IBattleSetupRule = {
  id: CORE_PROBE_SMOKE,
  label: 'Probes See Through Smoke',
  description:
    "Smoke between a unit and its target does not make the shot harder where the unit's active probe reaches. Enemy ECM on the unit stops this.",
};

export const BLOODHOUND_BEATS_ECM: IBattleSetupRule = {
  id: CORE_PROBE_ECM,
  label: 'Bloodhound Probes Resist ECM',
  description:
    'A Bloodhound probe works under any ECM but an Angel suite. A Beagle probe loses that and any enemy ECM stops it.',
};

export const ONE_CONSCIOUSNESS_ROLL: IBattleSetupRule = {
  id: CORE_CONSCIOUSNESS,
  label: 'One Consciousness Roll',
  description:
    'A wounded pilot rolls once at the end of the phase to stay conscious, against all wounds, instead of once for each wound. Wounds taken while moving are rolled for at once.',
};

export const BACKWARDS_BETWEEN_LEVELS: IBattleSetupRule = {
  id: WALK_BACKWARDS_LEVELS,
  label: 'Walk Backwards Up or Down',
  description:
    "Ground units may walk backwards up or down one level. A 'Mech makes a piloting roll for each such step and a vehicle a driving roll. Without this a backward move stays on one level.",
};

export const PRONE_ONE_ARM: IBattleSetupRule = {
  id: PRONE_FIRE_ONE_ARM,
  label: 'Prone Fire With One Arm',
  description:
    "A prone 'Mech that has lost one arm may still fire, but not the weapons in the arm it leans on.",
};

export const ECM_ENDS_ONLY: IBattleSetupRule = {
  id: ECM_LINE_ENDS_ONLY,
  label: 'ECM Only at the Two Ends',
  description:
    'Enemy ECM between two units jams only when it covers one of their two hexes, not every hex on the line between them.',
};

export interface IBattleRuleGroup {
  readonly name: string;
  readonly rules: readonly IBattleSetupRule[];
}

/**
 * Rules of the Core rulebook that a player can choose over Total Warfare's,
 * by subject. Every place that offers battle rules lists them under this
 * heading and in this order.
 */
export const CORE_RULES_HEADING = 'Core Rules';
export const CORE_RULE_GROUPS: readonly IBattleRuleGroup[] = [
  {
    name: 'Movement and Falls',
    rules: [
      LIGHTER_LEG_DAMAGE,
      ONE_ROLL_PER_LEG,
      LEGLESS_IMMOBILE,
      BREACHED_LEG,
      EASIER_STANDING,
      SIMPLER_SEATBELT,
      EASIER_WATER,
      BACKWARDS_BETWEEN_LEVELS,
    ],
  },
  {
    name: 'Melee',
    rules: [IMMOBILE_CHARGES, STRIKE_PRONE, LARGE_IN_MELEE, SHIELD_BLOWS],
  },
  {
    name: 'Weapons and Damage',
    rules: [
      CAPPED_EXPLOSIONS,
      ONE_CONSCIOUSNESS_ROLL,
      TOUGHER_AUTOCANNONS,
      FIGHT_WHILE_CLEARING,
      ATM_GROUPS,
      TWO_SALVO_AMS,
      HOTTER_FLAMERS,
      EASIER_ARTILLERY,
      PRONE_ONE_ARM,
    ],
  },
  {
    name: 'Electronics',
    rules: [
      NARC_HELPS_TO_HIT,
      ECM_ENDS_ONLY,
      HALF_C3_UNDER_ECM,
      PROBES_THROUGH_SMOKE,
      BLOODHOUND_BEATS_ECM,
    ],
  },
];

export const CORE_RULES: readonly IBattleSetupRule[] = CORE_RULE_GROUPS.flatMap(
  ({ rules }) => rules,
);

export const SPRINTING: IBattleSetupRule = {
  id: TACOPS_SPRINT,
  label: 'Sprinting',
  description:
    "A 'Mech may sprint, moving up to twice its walking MP for 3 heat. That turn it cannot attack or spot, and its piloting rolls take +2.",
};

export const STARTING_FIRES: IBattleSetupRule = {
  id: START_FIRES,
  label: 'Starting Fires',
  description:
    "Woods and buildings can be set on fire, on purpose or by a shot that misses. Fires spread, make smoke and heat a 'Mech standing in them by 5 a turn.",
};

export const CALLED_SHOTS_OPTION: IBattleSetupRule = {
  id: CALLED_SHOTS,
  label: 'Called Shots',
  description:
    'A weapon may call its shot High, Low, Left or Right for +3 to hit, which changes where it lands.',
};

export const PROBES_THROUGH_WOODS: IBattleSetupRule = {
  id: PROBES_SEE_THROUGH_WOODS,
  label: 'Active Probes See Through Woods',
  description:
    "A shot through woods, or at a target in woods, gets -1 to hit when the shooter's active probe, or one in its C3 network, reaches the target and no enemy ECM is on the line.",
};

export const GHOST_TARGETS_OPTION: IBattleSetupRule = {
  id: GHOST_TARGETS,
  label: 'Ghost Targets',
  description:
    "Before anyone fires, an ECM suite or 7 tons of communications set to it, or a command console, may send false echoes to one unit within 6 hexes: +1 to hit a friend, or +1 on an enemy's own shots, up to +3. Each needs a piloting roll at +3. An active probe sees through them.",
};

export const FUEL_COUNTS: IBattleSetupRule = {
  id: FUEL_CONSUMPTION,
  label: 'Aircraft Burn Fuel',
  description:
    'Each point of thrust burns 1 fuel, above safe thrust 2. An aircraft without fuel can only glide until it falls.',
};

/**
 * Only for a battle between two sides, on a map that has tunnels, and in a
 * hosted match only where every unit has its own player. No setup page offers
 * it yet, because no map one can pick there has tunnels.
 */
export const INFANTRY_TUNNELS: IBattleSetupRule = {
  id: MEKSTATION_TUNNELS,
  label: 'Infantry Tunnels',
  description:
    "MekStation's own rule. Battle armor and foot, jump and motorized platoons may enter a tunnel and come up at another entrance two or more turns later.",
};

/** What a hosted match offers besides the Core rules. */
export const HOSTED_BATTLE_RULES: readonly IBattleSetupRule[] = [
  SPRINTING,
  CALLED_SHOTS_OPTION,
  PROBES_THROUGH_WOODS,
  GHOST_TARGETS_OPTION,
  STARTING_FIRES,
  FUEL_COUNTS,
  USE_DESIGN_QUIRKS,
];

/** What Quick Game and encounters offer besides the Core rules. */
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
  ...HOSTED_BATTLE_RULES,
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

/** The rules a battle changes, as its summaries name them. */
export function changedRuleLabels(
  stored: readonly string[] | undefined,
): readonly string[] {
  return [...BATTLE_SETUP_RULES, ...CORE_RULES, INFANTRY_TUNNELS]
    .filter(({ id }) => stored?.includes(id))
    .map(({ label, listedWhenOff }) =>
      listedWhenOff ? `${label}: Off` : label,
    );
}

/** The title of a folded group of rules, with how many of them are changed. */
export function ruleGroupTitle(
  name: string,
  rules: readonly IBattleSetupRule[],
  stored: readonly string[] | undefined,
): string {
  const changed = rules.filter(({ id }) => stored?.includes(id)).length;
  return changed > 0 ? `${name} (${changed} Changed)` : name;
}
