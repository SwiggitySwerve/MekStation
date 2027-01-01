/**
 * How skilled and how well equipped the enemy of a new offer is, after MekHQ e7adc2c
 * (AbstractContractGeneration.java:584-634, ChaosEmployerForceRating.java,
 * ContractImportance.java, ChaosPlanetStrategicValue.java). No dice are
 * rolled: the faction, the year, the work and the world decide. The monthly
 * morale check reads the skill, and a battle draws its enemy by the equipment.
 *
 * Differences: a world's HPG station counts only with the option `hpgStations`,
 * without which a world is worth up to four points of 22 less; an employer is
 * the holder of systems or a mercenary command, the only two kinds that hire
 * here; and MekHQ's options for a more skilled enemy and for scaling to the
 * player do not exist here.
 *
 * Needs the star map (loadStarMap).
 */
import type { IEnemyFactionTraits } from '@/lib/campaign/scenario/contractMorale';
import type { TechRating } from '@/types/starmap/StarSystem';

import { factionCodesOf } from '@/lib/starmap/factionNames';
import { starMap } from '@/lib/starmap/starMap';
import {
  AtBContractType,
  CONTRACT_TYPE_DEFINITIONS,
} from '@/types/campaign/contracts/contractTypes';
import { HPG_CLASSES } from '@/types/starmap/StarSystem';

import { MERCENARY_EMPLOYERS } from './contractMarketConstants';

/** `SkillLevel.getAdjustedValue()`: Ultra-Green 0 up to Legendary 6. */
const REGULAR = 2;
const VETERAN = 3;
const LEGENDARY = 6;
/** Equipment ratings run from F, 0, to A*. */
const RATED_C = 2;
const RATED_A_STAR = 5;

/**
 * The importance of the work, 0 to 5 (ContractObjectiveType.java:43-131 and
 * the force commitment of ChaosObjectiveType.java:56-71, plus 2).
 */
const WORK_POINTS: Readonly<Record<AtBContractType, number>> = {
  [AtBContractType.GARRISON_DUTY]: 3,
  [AtBContractType.CADRE_DUTY]: 0,
  [AtBContractType.SECURITY_DUTY]: 3,
  [AtBContractType.RIOT_DUTY]: 3,
  [AtBContractType.RETAINER]: 3,
  [AtBContractType.DIVERSIONARY_RAID]: 2,
  [AtBContractType.OBJECTIVE_RAID]: 2,
  [AtBContractType.RECON_RAID]: 2,
  [AtBContractType.EXTRACTION_RAID]: 2,
  [AtBContractType.OBSERVATION_RAID]: 2,
  [AtBContractType.ASSASSINATION]: 1,
  [AtBContractType.GUERRILLA_WARFARE]: 1,
  [AtBContractType.ESPIONAGE]: 1,
  [AtBContractType.SABOTAGE]: 1,
  [AtBContractType.TERRORISM]: 1,
  [AtBContractType.MOLE_HUNTING]: 1,
  [AtBContractType.PIRATE_HUNTING]: 1,
  [AtBContractType.PLANETARY_ASSAULT]: 5,
  [AtBContractType.RELIEF_DUTY]: 5,
};

/** ChaosPlanetStrategicValue.java: A is worth 4 points and F none. */
const RATING_POINTS: Readonly<Record<TechRating, number>> = {
  Advanced: 4,
  A: 4,
  B: 3,
  C: 2,
  D: 1,
  F: 0,
  Regressed: 0,
};

/** The faction facts the morale check reads. */
export function enemyTraits(faction: string): IEnemyFactionTraits {
  const codes = factionCodesOf(faction);
  const has = (tag: string): boolean =>
    codes.some((code) => starMap().factionHasTag(code, tag));
  return {
    isClan: has('CLAN'),
    isRebel: has('REBEL'),
    isMinorPower: has('MINOR'),
    isMercenary: has('MERC') || MERCENARY_EMPLOYERS.includes(faction),
    isPirate: has('PIRATE'),
  };
}

function factionDelta(faction: string, traits: IEnemyFactionTraits): number {
  const codes = factionCodesOf(faction);
  let delta = 0;
  if (traits.isRebel || traits.isPirate) delta -= 2;
  if (codes.includes('IND')) delta -= 1;
  if (traits.isMinorPower) delta -= 1;
  if (traits.isClan) delta += 2;
  if (codes.includes('CS') || codes.includes('WOB')) delta += 1;
  return delta;
}

/** The Succession Wars cost the Inner Sphere skill. */
function eraDelta(year: number): number {
  if (year >= 2866 && year <= 3038) return -2;
  return year >= 2830 && year <= 3048 ? -1 : 0;
}

function populationPoints(population: number): number {
  if (population <= 0) return 0;
  if (population < 1_000_000) return 1;
  if (population < 100_000_000) return 2;
  return population < 1_000_000_000 ? 3 : 4;
}

const ratingPoints = (rating?: TechRating): number =>
  rating === undefined ? 0 : RATING_POINTS[rating];

/**
 * What a world adds to the importance of the work, 0 to 5
 * (ChaosPlanetStrategicValue.java, ContractImportance.java:115-126). With
 * `stations`, the main planet's HPG station counts too.
 */
function worldPoints(name: string, date: Date, stations?: boolean): number {
  const map = starMap();
  const systemId = map.resolveId(name) ?? name;
  const system = map.findSystem(systemId, date);
  const { ratings } = map.planetOn(systemId, date);
  const value =
    ratingPoints(ratings?.tech) +
    ratingPoints(ratings?.industry) +
    ratingPoints(ratings?.output) +
    populationPoints(system?.population ?? 0) +
    // A class's points are its place in the list: A 4 down to none 0.
    (stations ? HPG_CLASSES.indexOf(map.hpgOn(systemId, date).planet) : 0) +
    ((system?.factionCodes.length ?? 0) > 1 ? 2 : 0);
  return value <= 3 ? 0 : Math.min(5, Math.ceil((value - 3) / 4));
}

interface IRatedOffer {
  readonly employer: string;
  readonly target: string;
  readonly system: string;
  readonly type: AtBContractType;
  /** The campaign's option `hpgStations`. */
  readonly hpgStations?: boolean;
}

/** What the enemy has over an average force, in skill as in equipment. */
function qualityDelta(date: Date, offer: IRatedOffer): number {
  const { employer, target, system, type, hpgStations } = offer;
  const score =
    (MERCENARY_EMPLOYERS.includes(employer) ? 1 : 3) +
    WORK_POINTS[type] +
    worldPoints(system, date, hpgStations);
  const importance = score <= 3 ? -1 : score <= 7 ? 0 : score <= 10 ? 1 : 2;
  const traits = enemyTraits(target);
  return (
    factionDelta(target, traits) +
    importance +
    (traits.isClan ? 0 : eraDelta(date.getUTCFullYear()))
  );
}

/** The enemy's skill on MegaMek's scale, Ultra-Green 0 to Legendary 6. */
export function contractEnemySkill(date: Date, offer: IRatedOffer): number {
  // On garrison work the enemy attacks, and the attacker sends better people.
  const attacks = CONTRACT_TYPE_DEFINITIONS[offer.type].group === 'garrison';
  const skill = REGULAR + qualityDelta(date, offer) + (attacks ? 1 : 0);
  const least = enemyTraits(offer.target).isClan ? VETERAN : 0;
  return Math.min(LEGENDARY, Math.max(least, skill));
}

/** The enemy's equipment rating, F 0 to A* 5. Attacking does not change it. */
export function contractEnemyEquipment(date: Date, offer: IRatedOffer): number {
  const rating = RATED_C + qualityDelta(date, offer);
  return Math.min(RATED_A_STAR, Math.max(0, rating));
}
