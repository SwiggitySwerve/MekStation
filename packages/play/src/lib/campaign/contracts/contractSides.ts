/**
 * Who a market offer is between, after MekHQ (e7adc2c6f): an employer with
 * systems near the company (RandomFactionGenerator.java:324-400) and an enemy
 * by the diplomacy of the date and the type of work (EnemySelectionProfile.java,
 * RandomFactionGenerator.java:420-851). Needs the star map (loadStarMap).
 */
import {
  factionCodesOf,
  factionNameOf,
  isClanFaction,
} from '@/lib/starmap/factionNames';
import { starMap } from '@/lib/starmap/starMap';
import { CampaignType } from '@/types/campaign/CampaignType';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';

import {
  apart,
  CONQUEST_YEARS,
  heldBy,
  homeOf,
  type ICompany,
  type IContractWork,
  searchRadius,
} from './contractLocation';
import {
  EMPLOYER_FACTIONS,
  employersOn,
  HOUSE_EMPLOYERS,
  isDatedCampaign,
  MERCENARY_EMPLOYERS,
} from './contractMarketConstants';

/** MHQConstants.java:611, 616. */
const JIHAD = { from: Date.UTC(3068, 0, 1), to: Date.UTC(3079, 1, 1) };

/**
 * Whether a faction can be a side on a date (RandomFactionGenerator.java:
 * 276-287). A campaign without a date of its own knows only the older names.
 */
function isSide(code: string, date: Date): boolean {
  return isDatedCampaign(date)
    ? starMap().isFactionActive(code, date)
    : EMPLOYER_FACTIONS.some((name) => factionCodesOf(name).includes(code));
}

interface IRegion {
  /** Systems within the search radius, by holder. */
  readonly near: ReadonlyMap<string, number>;
  /** Every holder of a system anywhere. */
  readonly holders: ReadonlySet<string>;
  /** Holders, the closest to the company first. */
  readonly nearestFirst: () => readonly string[];
}

function regionOf(campaign: ICompany): IRegion {
  const home = homeOf(campaign);
  const known = starMap().systemsOn(campaign.currentDate);
  const near = new Map<string, number>();
  const holders = new Set<string>();
  for (const system of known) {
    const inReach = apart(system, home) <= searchRadius(campaign) ** 2;
    for (const code of system.factionCodes) {
      holders.add(code);
      if (inReach) near.set(code, (near.get(code) ?? 0) + 1);
    }
  }
  return {
    near,
    holders,
    nearestFirst: () =>
      [...known]
        .sort((a, b) => apart(a, home) - apart(b, home))
        .flatMap((system) => system.factionCodes),
  };
}

type Weights = Map<string, number>;

/**
 * Adds a faction's weight under the name a contract keeps. The Federated
 * Commonwealth has no name of its own: its weight goes half to each House.
 */
function weigh(
  weights: Weights,
  names: readonly string[],
  weight: number,
): void {
  if (weight <= 0) return;
  for (const name of names) {
    weights.set(name, (weights.get(name) ?? 0) + weight / names.length);
  }
}

const namesOf = (code: string): readonly string[] =>
  code === 'FC' ? ['Davion', 'Steiner'] : [factionNameOf(code)];

/** The name `roll` in [0, 1) falls on. */
function drawn(weights: Weights, roll: number): string | undefined {
  let left = roll * [...weights.values()].reduce((sum, one) => sum + one, 0);
  let last: string | undefined;
  for (const [name, weight] of weights) {
    last = name;
    if ((left -= weight) < 0) break;
  }
  return last;
}

/** One of `items`, all alike, from `roll` in [0, 1); undefined for none. */
const oneOf = <T>(items: readonly T[], roll: number): T | undefined =>
  items[Math.floor(roll * items.length)];

/**
 * Who hires the company, from one random number: every faction with systems
 * in reach, by how many, and the guests in its space by their share
 * (RandomFactionGenerator.java:343-400). Aggregates such as pirates and
 * independent worlds issue no contracts (AbstractContractDeterminationEmployer
 * .java:81-88), and a mercenary company hears only from those that hire one.
 * Mercenary commands keep a share of their own where a Great House is in
 * reach. With nobody in reach, the closest faction offers (own rule; MekHQ
 * makes no offer).
 */
export function contractEmployer(campaign: ICompany, roll: number): string {
  const map = starMap();
  const date = campaign.currentDate;
  const mercenary =
    (campaign.campaignType ?? CampaignType.MERCENARY) ===
    CampaignType.MERCENARY;
  // 'MERC' is offered by no one: mercenary employers are the named commands
  // (RandomFactionGenerator.java:252-264).
  const mayOffer = (code: string): boolean =>
    code !== 'MERC' &&
    isSide(code, date) &&
    (!mercenary || map.usesMercenaries(code, date));
  const isRealm = (code: string): boolean =>
    !map.factionHasTag(code, 'AGGREGATE');

  const region = regionOf(campaign);
  const weights: Weights = new Map();
  for (const [code, count] of region.near) {
    if (!mayOffer(code)) continue;
    if (isRealm(code)) weigh(weights, namesOf(code), count);
    if (!isDatedCampaign(date)) continue;
    for (const guest of map.diplomacy.containedIn(code, date)) {
      if (mayOffer(guest.code) && isRealm(guest.code)) {
        weigh(weights, namesOf(guest.code), Math.ceil(count * guest.fraction));
      }
    }
  }
  if (weights.size === 0) {
    const closest = region
      .nearestFirst()
      .find((code) => mayOffer(code) && isRealm(code));
    weigh(weights, namesOf(closest ?? 'IND'), 1);
  }

  if (HOUSE_EMPLOYERS.some((house) => weights.has(house))) {
    const known = employersOn(date);
    const mercenaries = known.filter((name) =>
      MERCENARY_EMPLOYERS.includes(name),
    );
    const share = mercenaries.length / known.length;
    if (roll < share) {
      return oneOf(mercenaries, roll / share) as string;
    }
    return drawn(weights, (roll - share) / (1 - share)) as string;
  }
  return drawn(weights, roll) as string;
}

type EnemyProfile =
  | 'default'
  | 'pirates'
  | 'rebels'
  | 'raiders'
  | 'atWar'
  | 'occupying';

/** ContractObjectiveType.java:43-131; a type not listed is 'default'. */
const ENEMY_PROFILES: Partial<Record<AtBContractType, EnemyProfile>> = {
  [AtBContractType.PIRATE_HUNTING]: 'pirates',
  [AtBContractType.RIOT_DUTY]: 'rebels',
  [AtBContractType.CADRE_DUTY]: 'raiders',
  [AtBContractType.PLANETARY_ASSAULT]: 'atWar',
  [AtBContractType.RELIEF_DUTY]: 'atWar',
  [AtBContractType.GUERRILLA_WARFARE]: 'occupying',
};

/**
 * Whom the work itself says it is against: riot duty rebels, a pirate hunt
 * pirates and cadre duty either. Undefined for any other work.
 */
export function fixedEnemy(
  type: AtBContractType | undefined,
  employer: string,
  roll: number,
): string | undefined {
  const profile = type && ENEMY_PROFILES[type];
  const rebels = factionNameOf('REB');
  const pirates = factionNameOf(isClanFaction(employer) ? 'BAN' : 'PIR');
  if (profile === 'rebels') return rebels;
  if (profile === 'pirates') return pirates;
  if (profile === 'raiders') return roll < 0.5 ? rebels : pirates;
  return undefined;
}

/**
 * Whom the contract is against, from one random number
 * (EnemySelectionProfile.java). Never a mercenary command: MekHQ swaps one in
 * for some enemies (ChaosContractDeterminationEnemy.java), which is left out.
 * With nobody to fight, rebels (RandomFactionGenerator.java:420-433).
 */
export function contractTarget(
  campaign: ICompany,
  work: IContractWork,
  roll: number,
): string {
  const map = starMap();
  const date = campaign.currentDate;
  const { employer, type } = work;
  const profile = (type && ENEMY_PROFILES[type]) || 'default';
  const fixed = fixedEnemy(type, employer, roll);
  if (fixed) return fixed;

  const ours = factionCodesOf(employer).filter((code) => isSide(code, date));
  // A campaign without a date of its own has no wars or alliances.
  const diplomacy = isDatedCampaign(date) ? map.diplomacy : undefined;
  const atWar = (code: string): boolean =>
    ours.some((own) => diplomacy?.isAtWar(own, code, date));

  /**
   * The names an enemy code may go by; none when it is the employer itself.
   * A faction fights itself only in a civil war (RandomFactionGenerator.java:
   * 650-655). When the two halves of the Commonwealth fight, the one code
   * they share stands for the other House.
   */
  const enemyNames = (code: string): readonly string[] => {
    if (!ours.includes(code)) return namesOf(code);
    if (code === 'FC' && atWar(code)) {
      return [employer === 'Davion' ? 'Steiner' : 'Davion'];
    }
    return diplomacy?.isAtWar(code, code, date) ? [employer] : [];
  };

  const region = regionOf(campaign);
  const belligerents = [...region.holders].filter(
    (code) => isSide(code, date) && atWar(code) && enemyNames(code).length > 0,
  );

  if (
    (profile === 'atWar' || profile === 'occupying') &&
    belligerents.length > 0
  ) {
    // RandomFactionGenerator.java:420-520: a war partner, and for guerrillas
    // first one that holds what was the employer's ten years ago.
    let from = belligerents;
    if (profile === 'occupying') {
      const home = homeOf(campaign);
      const before = new Date(date);
      before.setUTCFullYear(before.getUTCFullYear() - CONQUEST_YEARS);
      const past = factionCodesOf(employer);
      const conquered = heldBy(map.systemsOn(date), belligerents).filter(
        (system) =>
          apart(system, home) <= searchRadius(campaign) ** 2 &&
          map
            .findSystem(system.id, before)
            ?.factionCodes.some((code) => past.includes(code)),
      );
      const occupiers = belligerents.filter(
        (code) =>
          !ours.includes(code) &&
          conquered.some((system) => system.factionCodes.includes(code)),
      );
      if (occupiers.length > 0) from = occupiers;
    }
    const at = roll * from.length;
    const names = enemyNames(from[Math.floor(at)] as string);
    return oneOf(names, at % 1) as string;
  }

  // RandomFactionGenerator.java:601-679 and 821-851.
  const inJihad = date.getTime() > JIHAD.from && date.getTime() < JIHAD.to;
  const weights: Weights = new Map();
  for (const code of new Set([...region.near.keys(), ...belligerents])) {
    if (!isSide(code, date)) continue;
    const names = enemyNames(code);
    if (names.length === 0) continue;
    if (ours.some((own) => diplomacy?.isNeutral(own, code, date))) continue;
    const war = atWar(code);
    const allied =
      !war && ours.some((own) => diplomacy?.isAllied(own, code, date));
    if (allied) continue;
    let weight = region.near.get(code) ?? 0;
    if (war) weight = Math.max(10, weight) * 4;
    if (ours.some((own) => diplomacy?.isRival(own, code, date))) weight *= 2;
    if (inJihad && code === 'WOB') weight *= 2;
    if (ours.includes('CS') && map.factionHasTag(code, 'CLAN')) weight /= 12;
    weigh(weights, names, Math.round(weight));
  }
  return drawn(weights, roll) ?? factionNameOf('REB');
}
