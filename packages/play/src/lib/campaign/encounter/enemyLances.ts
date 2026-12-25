/**
 * Whether each lance of a campaign's enemy is 'Mechs, vehicles or both, after
 * MekHQ e7adc2c (AtBDynamicScenarioFactory.java:3409-3622). Three numbers of the
 * Options page weigh the three kinds; the faction shifts them.
 *
 * Differences: with no weight on vehicles there are none at all, not even for
 * pirates and Clans, so that a campaign can stay as it was; and nobody brings
 * ProtoMechs, which no campaign can field. MekHQ rolls each lance once and has no
 * limit on units; `selectBattleOpponents` has one and rolls again for a force as
 * strong as it should be, so a strong company meets fewer vehicles than rolled.
 *
 * Needs the star map (loadStarMap).
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IEnvironmentalConditions } from '@/types/gameplay';

import { enemyTraits } from '@/lib/campaign/contracts/enemySkill';
import { factionCodesOf } from '@/lib/starmap/factionNames';
import { Era, getEraDefinition } from '@/types/temporal/Era';
import { isAirless, isHarmfulAir } from '@/types/unit/CombatUnitFamily';

/** At this gravity or less nobody sends vehicles (:781-784). */
const LEAST_GRAVITY = 0.2;

/** How often a lance is of each kind, as weights, and what its vehicles carry. */
export interface IEnemyLances {
  readonly mechs: number;
  readonly mixed: number;
  readonly vehicles: number;
  /**
   * Only battle armor rides in the vehicles, because the air harms people on
   * foot. It only saves draws: `canFight` strikes them too. MekHQ gives them
   * environment suits (:2540-2570), which are no design of their own.
   */
  readonly armoredTroopsOnly?: true;
}

export type EnemyUnitKind = 'mech' | 'vehicle';

/**
 * Undefined when the enemy brings 'Mechs only: in a campaign that says so, and
 * in a battle without air, in toxic air or in hardly any gravity (:755-787).
 */
export function enemyLancesOf(
  options: Partial<ICampaignOptions> | undefined,
  field: Partial<IEnvironmentalConditions> | undefined,
): IEnemyLances | undefined {
  const {
    enemyMechLances: mechs = 1,
    enemyMixedLances: mixed = 0,
    enemyVehicleLances: vehicles = 0,
  } = options ?? {};
  const barred =
    isAirless(field?.atmosphere) ||
    field?.taint === 'toxic' ||
    (field?.gravity ?? 1) <= LEAST_GRAVITY;
  return mixed + vehicles > 0 && !barred
    ? {
        mechs,
        mixed,
        vehicles,
        ...(field && isHarmfulAir(field) && { armoredTroopsOnly: true }),
      }
    : undefined;
}

/** Hell's Horses, Stone Lion and Blood Spirit. */
const VEHICLE_CLANS = ['CHH', 'CSL', 'CBS'];
/** An ordinary Clan force; MekHQ's ratings run from F, 0, to A*, 5. */
const CLAN_RATING = 4;
/** Any other ordinary force: C. */
const USUAL_RATING = 2;

/** The rating of an enemy that has none of its own. */
export const ordinaryRating = (faction: string): number =>
  enemyTraits(faction || 'Pirates').isClan ? CLAN_RATING : USUAL_RATING;
const CLAN_TARGET = 6;
const VEHICLE_CLAN_TARGET = 8;

export interface IEnemyLanceRequest {
  readonly faction: string;
  readonly year: number;
  /** The enemy's equipment rating, where it has one. */
  readonly equipment: number | undefined;
  readonly lances: IEnemyLances;
  /** At least this many units are rolled for. */
  readonly units: number;
  readonly random: () => number;
}

/** What each unit of a force is, lance by lance. */
export function rollEnemyKinds({
  faction,
  year,
  equipment = CLAN_RATING,
  lances,
  units,
  random,
}: IEnemyLanceRequest): readonly EnemyUnitKind[] {
  const { isClan, isMinorPower, isPirate } = enemyTraits(faction || 'Pirates');
  const codes = factionCodesOf(faction);
  const is = (...wanted: readonly string[]): boolean =>
    codes.some((code) => wanted.includes(code));
  // formationBaseSize in mm-data's data/universe/factions.
  const size = isClan || is('MH') ? 5 : is('CS', 'WOB') ? 6 : 4;
  const die = (): number => 1 + Math.floor(random() * 6);

  let { mechs, mixed, vehicles } = lances;
  if (isClan) {
    // Only a Clan of the late Republic or after cannot field all it wants.
    const more = is('CHH') ? 1 : -1;
    mechs += more < 0 ? 1 : 0;
    mixed = Math.max(0, mixed + more);
    vehicles = Math.max(0, vehicles + more);
  } else if (isMinorPower || isPirate) {
    mechs = Math.max(0, mechs - 1);
    mixed += 1;
    vehicles += 1;
  }
  const richClan =
    isClan && year < (getEraDefinition(Era.LATE_REPUBLIC)?.startYear ?? 0);
  const target = is(...VEHICLE_CLANS)
    ? VEHICLE_CLAN_TARGET
    : CLAN_TARGET - equipment;

  const lance = (): readonly EnemyUnitKind[] => {
    const all = (kind: EnemyUnitKind) =>
      Array.from({ length: size }, () => kind);
    if (richClan) return all(die() + die() <= target ? 'vehicle' : 'mech');
    const roll = random() * (mechs + mixed + vehicles);
    if (roll < vehicles) return all('vehicle');
    if (roll < vehicles + mixed)
      return all('mech').map((kind) => (random() < 0.5 ? 'vehicle' : kind));
    return all('mech');
  };
  return Array.from({ length: Math.ceil(units / size) }, lance).flat();
}
