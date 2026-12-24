/**
 * Who a market offer is between and where it is fought, after MekHQ: sides
 * that hold systems near the company (RandomFactionGenerator.java:343-400,
 * 602-679) and a system on their border (MissionTargetFinder.java:96-215,
 * MissionLocationProfile.java, RandomFactionGenerator.java:887-1000). Needs
 * the star map (loadStarMap).
 */
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { starMap } from '@/lib/starmap/starMap';
import { FACTION_CODES } from '@/lib/starmap/starmapTravelLenses';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';

import {
  CLAN_EMPLOYERS,
  employersOn,
  MERCENARY_EMPLOYERS,
} from './contractMarketConstants';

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

/** What of a campaign the rules here read. */
interface ICompany {
  readonly currentSystemId?: string;
  readonly currentDate: Date;
  readonly options?: { readonly contractSearchRadius?: number };
}

/** How far from the company MekHQ looks (CampaignOption.java:1025-1026). */
const searchRadius = ({ options }: ICompany): number =>
  options?.contractSearchRadius ?? 800;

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
  radius: number,
): { systems: readonly IStarSystem[]; profile: Profile } {
  const defensive = isDefensive(sides);
  const [attacker, defender] = (
    defensive ? [sides.target, sides.employer] : [sides.employer, sides.target]
  ).map((side) => side.toLowerCase()) as [string, string];
  const local = known.filter((system) => apart(system, home) <= radius ** 2);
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
  // A world both sides hold, such as the Federated Commonwealth's, is no
  // enemy's: the stand-in for MekHQ's alliances, which we have no data for.
  const defenderCodes = (
    isLandless(defender)
      ? HOUSES.filter((house) => house !== attacker).flatMap(
          (house) => SIDE_CODES[house] ?? [],
        )
      : (SIDE_CODES[defender] ?? [])
  ).filter((code) => !attackerCodes.includes(code));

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

/** Where the company is; Terra for a campaign that has not moved. */
function homeOf(campaign: ICompany): IStarSystem {
  const map = starMap();
  const date = campaign.currentDate;
  const home =
    map.findSystem(campaign.currentSystemId ?? 'terra', date) ??
    map.findSystem('terra', date);
  if (!home) throw new Error('The star map has no Terra.');
  return home;
}

interface IWeightedSide {
  readonly name: string;
  readonly weight: number;
}

/**
 * The sides with systems within the search radius, each weighted by how many.
 * When none has any, the one side whose system is closest to the company, so
 * that there is still an offer (MekHQ falls back to rebels, whom we cannot
 * field as a side).
 */
function sidesInReach(
  campaign: ICompany,
  sides: readonly { name: string; codes: readonly string[] }[],
): IWeightedSide[] {
  const home = homeOf(campaign);
  const known = starMap().systemsOn(campaign.currentDate);
  const inReach: IWeightedSide[] = [];
  let nearest = '';
  let shortest = Infinity;
  for (const { name, codes } of sides) {
    let count = 0;
    for (const system of heldBy(known, codes)) {
      const ly = apart(system, home);
      if (ly <= searchRadius(campaign) ** 2) count += 1;
      if (ly < shortest) [nearest, shortest] = [name, ly];
    }
    if (count > 0) inReach.push({ name, weight: count });
  }
  return inReach.length > 0 ? inReach : [{ name: nearest, weight: 1 }];
}

/** The side `roll` in [0, 1) falls on. */
function sideAt(sides: readonly IWeightedSide[], roll: number): string {
  let left = roll * sides.reduce((sum, side) => sum + side.weight, 0);
  const found = sides.find((side) => (left -= side.weight) < 0);
  return found?.name ?? sides[sides.length - 1]?.name ?? '';
}

/**
 * The sides of `date` that hold systems, with the codes they have against
 * `other`.
 */
function landedSides(
  date: Date,
  other = '',
): { name: string; codes: string[] }[] {
  const theirs = SIDE_CODES[other.toLowerCase()] ?? [];
  return employersOn(date)
    .filter((name) => name !== other && !MERCENARY_EMPLOYERS.includes(name))
    .map((name) => ({
      name,
      codes: (SIDE_CODES[name.toLowerCase()] ?? []).filter(
        (code) => !theirs.includes(code),
      ),
    }));
}

/**
 * Who hires the company, from one random number. Mercenary employers hold no
 * systems: they keep their share of that date's employers where a
 * Great House, which hires them, is within reach.
 */
export function contractEmployer(campaign: ICompany, roll: number): string {
  const sides = sidesInReach(campaign, landedSides(campaign.currentDate));
  if (!sides.some(({ name }) => HOUSES.includes(name.toLowerCase()))) {
    return sideAt(sides, roll);
  }
  const employers = employersOn(campaign.currentDate);
  const mercenaries = employers.filter((name) =>
    MERCENARY_EMPLOYERS.includes(name),
  );
  const share = mercenaries.length / employers.length;
  if (roll >= share) return sideAt(sides, (roll - share) / (1 - share));
  return sideAt(
    mercenaries.map((name) => ({ name, weight: 1 })),
    roll / share,
  );
}

/** Whom the contract is against, from one random number; never a mercenary. */
export function contractTarget(
  campaign: ICompany,
  employer: string,
  roll: number,
): string {
  return sideAt(
    sidesInReach(campaign, landedSides(campaign.currentDate, employer)),
    roll,
  );
}

/**
 * The system of an offer, as a contract saves it: its name, or its id where
 * the name is another system's too. `roll` in [0, 1) is the one random number
 * this takes, and the same campaign, sides and roll give the same system.
 */
export function contractSystem(
  campaign: ICompany,
  sides: IContractSides,
  roll: number,
): string {
  const map = starMap();
  const date = campaign.currentDate;
  const home = homeOf(campaign);
  // systemsOn leaves out retired worlds, and a route reaches every other one,
  // so no jump field is built here (tens of milliseconds for each new date).
  const found = candidates(
    sides,
    map.systemsOn(date),
    home,
    date,
    searchRadius(campaign),
  );
  const weights = found.systems.map((system) =>
    weightOf(system, found.profile, date),
  );
  let left = roll * weights.reduce((sum, weight) => sum + weight, 0);
  const system =
    found.systems.find((_, index) => (left -= weights[index] ?? 0) < 0) ?? home;
  return map.resolveId(system.name) === system.id ? system.name : system.id;
}
