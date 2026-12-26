/**
 * What a unit's quirks do in a campaign, after MekHQ: the maintenance check
 * (Part.java:1220-1232, Maintenance.java:121-130) and the price a unit sells
 * for (Mek.java:4022-4028, Unit.java:1998-2003).
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { itemAt } from '@/utils/indexed';

import { FUEL_CONSUMPTION } from '../aerospace/fuelId';
import { CAPPED_AMMO_EXPLOSIONS } from '../ammoTracking/cappedExplosions';
import { AUTO_EJECT_OFF } from '../autoEjectOff';
import { CALLED_SHOTS } from '../calledShotsId';
import { ATM_GROUPS_OF_SIX } from '../clusterWeapons/atmGroups';
import {
  CORE_ANTI_MISSILE,
  CORE_ARTILLERY,
  CORE_AUTOCANNON_HITS,
  CORE_BREACHED_LEG,
  CORE_C3_UNDER_ECM,
  CORE_FLAMERS,
  CORE_CONSCIOUSNESS,
  CORE_IMMOBILE_CHARGE,
  CORE_JAM_CLEARING,
  CORE_LARGE_IN_MELEE,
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
} from '../coreRules';
import { GHOST_TARGETS } from '../electronicWarfare/ghostTargetsId';
import { ECM_LINE_ENDS_ONLY } from '../electronicWarfare/lineRule';
import { PROBES_SEE_THROUGH_WOODS } from '../electronicWarfare/probeWoodsRule';
import { START_FIRES } from '../hexFireId';
import {
  TACOPS_SPRINT,
  WALK_BACKWARDS_LEVELS,
} from '../movement/movementRuleIds';
import { NARC_TO_HIT } from '../narcToHitId';
import { PRONE_FIRE_ONE_ARM } from '../proneFireId';
import { EDGE_OFF } from '../spaModifiers/edgeOff';
import { QUIRKS_OFF } from './battleQuirks';
import { findQuirk, hasQuirk } from './catalog';

type QuirkOption = Pick<ICampaignOptions, 'playWithoutQuirks'>;

/** The campaign option that sets each battle rule. */
const RULE_OF_OPTION = {
  playWithoutQuirks: QUIRKS_OFF,
  calledShots: CALLED_SHOTS,
  startingFires: START_FIRES,
  fuelConsumption: FUEL_CONSUMPTION,
  cappedAmmoExplosions: CAPPED_AMMO_EXPLOSIONS,
  narcImprovesToHit: NARC_TO_HIT,
  atmGroupsOfSix: ATM_GROUPS_OF_SIX,
  coreLegDamage: CORE_LEG_DAMAGE,
  coreImmobileCharge: CORE_IMMOBILE_CHARGE,
  coreSeatbelt: CORE_SEATBELT,
  coreWater: CORE_WATER,
  coreArtillery: CORE_ARTILLERY,
  coreStandingUp: CORE_STANDING_UP,
  coreLegRolls: CORE_LEG_ROLLS,
  coreLeglessImmobile: CORE_LEGLESS_IMMOBILE,
  coreBreachedLeg: CORE_BREACHED_LEG,
  coreStrikeProne: CORE_STRIKE_PRONE,
  coreLargeInMelee: CORE_LARGE_IN_MELEE,
  coreShieldBlows: CORE_SHIELD_BLOWS,
  coreJamClearing: CORE_JAM_CLEARING,
  coreAutocannonHits: CORE_AUTOCANNON_HITS,
  coreFlamers: CORE_FLAMERS,
  coreAntiMissile: CORE_ANTI_MISSILE,
  coreC3UnderEcm: CORE_C3_UNDER_ECM,
  coreProbeSmoke: CORE_PROBE_SMOKE,
  coreProbeEcm: CORE_PROBE_ECM,
  coreConsciousness: CORE_CONSCIOUSNESS,
  walkBackwardsLevels: WALK_BACKWARDS_LEVELS,
  tacopsSprint: TACOPS_SPRINT,
  proneFireWithOneArm: PRONE_FIRE_ONE_ARM,
  ecmLineEndsOnly: ECM_LINE_ENDS_ONLY,
  probesSeeThroughWoods: PROBES_SEE_THROUGH_WOODS,
  ghostTargets: GHOST_TARGETS,
} as const satisfies Partial<Record<keyof ICampaignOptions, string>>;

type RuleOption = keyof typeof RULE_OF_OPTION;

/** The rules a campaign decides for its battles, whatever an encounter holds. */
export const CAMPAIGN_BATTLE_RULES: readonly string[] = [
  ...Object.values(RULE_OF_OPTION),
  EDGE_OFF,
  AUTO_EJECT_OFF,
];

/** The optional rules every battle the campaign starts takes from it. */
export function campaignOptionalRules(
  options:
    | (Pick<ICampaignOptions, RuleOption | 'useEdge'> &
        Partial<Pick<ICampaignOptions, 'autoEject'>>)
    | undefined,
): readonly string[] {
  return [
    ...Object.entries(RULE_OF_OPTION)
      .filter(([option]) => options?.[option as RuleOption])
      .map(([, rule]) => rule),
    // These two are on unless the campaign says otherwise.
    ...(options?.useEdge === false ? [EDGE_OFF] : []),
    ...(options?.autoEject === false ? [AUTO_EJECT_OFF] : []),
  ];
}

/** A unit's quirks as this campaign's own rules see them. */
export function campaignUnitQuirks(
  options: QuirkOption,
  quirks: readonly string[] | undefined,
): readonly string[] {
  return options.playWithoutQuirks ? [] : (quirks ?? []);
}

/** The quirks a campaign keeps with a unit's limits for its day steps. */
const MAINTENANCE_QUIRKS = [
  'easy_maintain',
  'difficult_maintain',
  'rugged_1',
  'rugged_2',
  'obsolete',
  'non_standard',
  'ubiquitous_is',
  'ubiquitous_clan',
];

export function maintenanceQuirksOf(
  quirks: readonly string[],
): readonly string[] {
  return quirks.filter((quirk) =>
    MAINTENANCE_QUIRKS.includes(itemAt(quirk.split(':'), 0)),
  );
}

/**
 * Years since the unit went out of production, or undefined while it is made.
 * The unit file holds "obsolete:2950,3146": obsolete from 2950, made again
 * from 3146, and so on (Entity.java:15801-15823).
 */
export function yearsObsolete(
  quirks: readonly string[],
  year: number,
): number | undefined {
  const listed = quirks
    .find((quirk) => quirk.startsWith('obsolete:'))
    ?.slice('obsolete:'.length)
    .split(',')
    .map(Number)
    .filter(Number.isInteger);
  const passed = (listed ?? []).filter((one) => year >= one).length;
  const since = listed?.[passed - 1];
  return passed % 2 === 1 && since !== undefined ? year - since : undefined;
}

const nameOf = (id: string): string => findQuirk(id)!.name;

export function maintenanceQuirkModifiers(
  quirks: readonly string[],
  year: number,
): readonly { readonly label: string; readonly modifier: number }[] {
  const found: { id: string; modifier: number }[] = [];
  if (hasQuirk(quirks, 'easy_maintain'))
    found.push({ id: 'easy_maintain', modifier: -1 });
  else if (hasQuirk(quirks, 'difficult_maintain'))
    found.push({ id: 'difficult_maintain', modifier: 1 });
  // One for every 15 years, five at most (Entity.java:15832-15840).
  const obsolete = Math.min(
    Math.floor((yearsObsolete(quirks, year) ?? 0) / 15),
    5,
  );
  if (obsolete > 0) found.push({ id: 'obsolete', modifier: obsolete });
  return found.map(({ id, modifier }) => ({
    label: `${nameOf(id)} ${modifier > 0 ? '+' : ''}${modifier}`,
    modifier,
  }));
}

export function saleQuirkModifiers(
  quirks: readonly string[],
  year: number,
): readonly { readonly label: string; readonly multiplier: number }[] {
  const found: { id: string; multiplier: number }[] = [];
  if (hasQuirk(quirks, 'good_rep_1'))
    found.push({ id: 'good_rep_1', multiplier: 1.1 });
  else if (hasQuirk(quirks, 'good_rep_2'))
    found.push({ id: 'good_rep_2', multiplier: 1.25 });
  // Ten percent less for every 20 years, to half (Entity.java:15849-15857).
  const obsolete = yearsObsolete(quirks, year);
  const resale = Math.max(1 - Math.floor((obsolete ?? 0) / 20) / 10, 0.5);
  if (resale < 1) found.push({ id: 'obsolete', multiplier: resale });
  return found.map(({ id, multiplier }) => ({
    label: `${nameOf(id)} x${multiplier}`,
    multiplier,
  }));
}
