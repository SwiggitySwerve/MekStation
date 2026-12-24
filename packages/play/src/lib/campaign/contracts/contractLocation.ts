/**
 * Where a contract is fought: a system on the border of employer and enemy,
 * after MekHQ (MissionTargetFinder.java:96-215, MissionLocationProfile.java,
 * RandomFactionGenerator.java:887-1000). Needs the star map (loadStarMap).
 */
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { starMap } from '@/lib/starmap/starMap';
import { FACTION_CODES } from '@/lib/starmap/starmapTravelLenses';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';

import { CLAN_EMPLOYERS, MERCENARY_EMPLOYERS } from './contractMarketConstants';

/** How far from the company MekHQ looks (CampaignOption.java:1025-1026). */
const SEARCH_RADIUS_LY = 800;
/** MHQConstants.java:56-57; the larger of the two sides counts. */
const BORDER_LY = 60;
const CLAN_BORDER_LY = 90;

/** MegaMek's codes for the sides a contract names that hold systems. */
const SIDE_CODES: Readonly<Record<string, readonly string[]>> = {
  ...FACTION_CODES,
  wolf: ['CW', 'CWE'],
  'jade falcon': ['CJF'],
  'ghost bear': ['CGB', 'RD'],
};
/** A mercenary that defends does so for any house that hires it. */
const HOUSES = ['davion', 'steiner', 'liao', 'marik', 'kurita'];
/** Owners that leave a system lawless, where pirates hide. */
const NOBODY = ['ABN', 'PIR'];

export interface IContractSides {
  readonly employer: string;
  readonly target: string;
  /** The AtB type; absent on an old-style contract, named by `typeName`. */
  readonly type?: AtBContractType;
  readonly typeName?: string;
}

/**
 * Who the employer sends the company against attacks only on garrison work
 * (ChaosObjectiveType.java GARRISON and CADRE_DUTY, ContractObjectiveType.java
 * 48-119); the company attacks on every other type.
 */
function isDefensive({ type, typeName }: IContractSides): boolean {
  switch (type) {
    case AtBContractType.GARRISON_DUTY:
    case AtBContractType.CADRE_DUTY:
    case AtBContractType.SECURITY_DUTY:
    case AtBContractType.RIOT_DUTY:
    case AtBContractType.RETAINER:
      return true;
    default:
      return typeName === 'Garrison Duty';
  }
}

type Profile =
  | 'border'
  | 'deep'
  | 'rear'
  | 'interior'
  | 'occupied'
  | 'valuable'
  | 'invasion';

/** ContractObjectiveType.java:44-119; a type not listed uses the border. */
const PROFILES: Partial<Record<AtBContractType, Profile>> = {
  [AtBContractType.ASSASSINATION]: 'deep',
  [AtBContractType.DIVERSIONARY_RAID]: 'deep',
  [AtBContractType.EXTRACTION_RAID]: 'deep',
  [AtBContractType.OBJECTIVE_RAID]: 'deep',
  [AtBContractType.OBSERVATION_RAID]: 'deep',
  [AtBContractType.RECON_RAID]: 'deep',
  [AtBContractType.CADRE_DUTY]: 'rear',
  [AtBContractType.RETAINER]: 'rear',
  [AtBContractType.RIOT_DUTY]: 'interior',
  [AtBContractType.SECURITY_DUTY]: 'interior',
  [AtBContractType.GUERRILLA_WARFARE]: 'occupied',
  [AtBContractType.ESPIONAGE]: 'valuable',
  [AtBContractType.SABOTAGE]: 'valuable',
  [AtBContractType.TERRORISM]: 'valuable',
  [AtBContractType.PLANETARY_ASSAULT]: 'invasion',
};

/** Light years squared: `Math.hypot` is too slow for every pair of systems. */
function apart(a: IStarSystem, b: IStarSystem): number {
  const x = a.position.x - b.position.x;
  const y = a.position.y - b.position.y;
  return x * x + y * y;
}

const heldBy = (
  systems: readonly IStarSystem[],
  codes: readonly string[],
): IStarSystem[] =>
  systems.filter((system) =>
    system.factionCodes.some((code) => codes.includes(code)),
  );

/** The systems of `theirs` within `reach` light years of one of `ours`. */
function near(
  theirs: readonly IStarSystem[],
  ours: readonly IStarSystem[],
  reach: number,
): IStarSystem[] {
  return theirs.filter((system) =>
    ours.some((one) => apart(system, one) <= reach * reach),
  );
}

/** The one of `theirs` closest to any of `ours` (MissionTargetFinder.java:360-390). */
function closest(
  theirs: readonly IStarSystem[],
  ours: readonly IStarSystem[],
): IStarSystem[] {
  let best: IStarSystem | undefined;
  let shortest = Infinity;
  for (const system of theirs) {
    for (const one of ours) {
      const ly = apart(system, one);
      if (ly < shortest) [best, shortest] = [system, ly];
    }
  }
  return best ? [best] : [];
}

/**
 * The systems a contract may go to. MekHQ makes no offer when the attacker
 * holds nothing within reach; an offer here always has a system, so the
 * closest pair on the whole map stands in, or one side's own systems.
 */
function candidates(
  sides: IContractSides,
  known: readonly IStarSystem[],
  home: IStarSystem,
  date: Date,
): { systems: readonly IStarSystem[]; profile: Profile } {
  const defensive = isDefensive(sides);
  const [attacker, defender] = (
    defensive ? [sides.target, sides.employer] : [sides.employer, sides.target]
  ).map((side) => side.toLowerCase()) as [string, string];
  const local = known.filter(
    (system) => apart(system, home) <= SEARCH_RADIUS_LY ** 2,
  );
  const profile = (sides.type && PROFILES[sides.type]) || 'border';
  const pick = (
    systems: readonly IStarSystem[],
  ): { systems: readonly IStarSystem[]; profile: Profile } => ({
    systems,
    profile,
  });
  const isLandless = (side: string): boolean =>
    MERCENARY_EMPLOYERS.some((name) => name.toLowerCase() === side);
  const attackerCodes = SIDE_CODES[attacker] ?? [];
  const defenderCodes = isLandless(defender)
    ? HOUSES.filter((house) => house !== attacker)
        .flatMap((house) => SIDE_CODES[house] ?? [])
        .filter((code) => !attackerCodes.includes(code))
    : (SIDE_CODES[defender] ?? []);

  // Pirates (PirateMissionTargetFinder.java:81-120): lawless space, else the
  // other side's border with anybody. No offer of ours names them today.
  if (defender === 'pirates' || attacker === 'pirates') {
    const other = defender === 'pirates' ? attackerCodes : defenderCodes;
    const lawless = local.filter((system) =>
      system.factionCodes.every((code) => NOBODY.includes(code)),
    );
    if (defender === 'pirates' && lawless.length > 0) return pick(lawless);
    const theirs = heldBy(local, other);
    const neighbours = local.filter(
      (system) =>
        !system.factionCodes.some(
          (code) => other.includes(code) || NOBODY.includes(code),
        ),
    );
    return pick(near(theirs, neighbours, BORDER_LY));
  }

  const held = heldBy(local, defenderCodes);
  // A rising is inside the attacker's own territory (MissionTargetFinder.java:167-174).
  if (defender === 'rebels') return pick(heldBy(local, attackerCodes));
  // A landless attacker strikes anywhere the defender holds (:161-165).
  if (isLandless(attacker)) return pick(held);

  const attackers = heldBy(local, attackerCodes);
  const reach = [sides.employer, sides.target].some((side) =>
    CLAN_EMPLOYERS.includes(side),
  )
    ? CLAN_BORDER_LY
    : BORDER_LY;
  const border = near(held, attackers, reach);
  const behind = held.filter((system) => !border.includes(system));
  let preferred: IStarSystem[] = [];
  if (profile === 'deep') preferred = near(held, attackers, reach * 2);
  else if (profile === 'rear') preferred = behind;
  else if (profile === 'interior') preferred = held;
  else if (profile === 'invasion') preferred = border;
  else if (profile === 'occupied') {
    const before = new Date(date);
    before.setUTCFullYear(before.getUTCFullYear() - 10);
    preferred = held.filter((system) =>
      starMap()
        .findSystem(system.id, before)
        ?.factionCodes.some((code) => attackerCodes.includes(code)),
    );
    if (preferred.length === 0) preferred = behind;
  }
  if (preferred.length > 0) return pick(preferred);
  if (border.length > 0) return pick(border);

  const everywhere = heldBy(known, defenderCodes);
  const from = attackers.length > 0 ? attackers : heldBy(known, attackerCodes);
  const nearest = closest(everywhere, from);
  if (nearest.length > 0) return pick(nearest);
  return pick(everywhere.length > 0 ? everywhere : from);
}

/**
 * MekHQ favours populous worlds, and for some types industrial ones
 * (RandomFactionGenerator.java:933-1000). The map has no HPG ratings.
 */
function weightOf(system: IStarSystem, profile: Profile, date: Date): number {
  if (!['interior', 'valuable', 'invasion'].includes(profile)) return 1;
  const population = system.population ?? 0;
  let weight = 1 + (population > 0 ? Math.floor(Math.log10(population)) : 0);
  if (profile !== 'interior') {
    const ratings = starMap().planetOn(system.id, date).ratings;
    for (const letter of [ratings?.industry, ratings?.output]) {
      weight += 2 * Math.max(0, 'FEDCBA'.indexOf(letter ?? 'F'));
    }
  }
  return weight;
}

/**
 * The system of an offer, as a contract saves it: its name, or its id where
 * the name is another system's too. `roll` in [0, 1) is the one random number
 * this takes, and the same campaign, sides and roll give the same system.
 */
export function contractSystem(
  campaign: { readonly currentSystemId?: string; readonly currentDate: Date },
  sides: IContractSides,
  roll: number,
): string {
  const map = starMap();
  const date = campaign.currentDate;
  const homeId = campaign.currentSystemId ?? 'terra';
  const home = map.findSystem(homeId, date) ?? map.findSystem('terra', date);
  if (!home) throw new Error('The star map has no Terra.');
  // systemsOn leaves out retired worlds, and a route reaches every other one,
  // so no jump field is built here (tens of milliseconds for each new date).
  const found = candidates(sides, map.systemsOn(date), home, date);
  const weights = found.systems.map((system) =>
    weightOf(system, found.profile, date),
  );
  let left = roll * weights.reduce((sum, weight) => sum + weight, 0);
  const system =
    found.systems.find((_, index) => (left -= weights[index] ?? 0) < 0) ?? home;
  return map.resolveId(system.name) === system.id ? system.name : system.id;
}
