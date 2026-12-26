/** The enemy units of a campaign battle, sized to the units the player sends. */
import type { IRATEntry } from '@/constants/scenario/rats';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { selectUnitsFromRAT } from '@/constants/scenario/rats';
import { factionTitle } from '@/lib/campaign/contracts/contractSelection';
import { largestEnemy } from '@/lib/campaign/coop/missionPlaces';
import { factionName } from '@/lib/campaign/factionName';
import {
  fieldedAircraftTable,
  lowestBattleValue,
  fieldedUnitTable,
  fieldedVehicleTable,
  type IUnitTable,
} from '@/lib/campaign/factionUnitTables';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { isContract, type IMission } from '@/types/campaign/Mission';
import { UnitTypeCategory } from '@/types/scenario';

import { drawAirSupport } from './enemyAirSupport';
import {
  ordinaryRating,
  rollEnemyKinds,
  type IEnemyLances,
} from './enemyLances';
import { drawTroops } from './enemyTroops';
import { stableStringHash } from './materializeCampaignMissionEncounter.forceUnits';

/** Forces drawn before the one closest to the wanted strength is taken. */
const DRAWS = 40;
/**
 * A draw adds units until it comes this near to the wanted strength. With
 * vehicles, the kinds of the lances are rolled again when no draw does, and so
 * often at most.
 */
const NEAR = 0.05;
const ROLLS = 8;

/**
 * The terms of a mission fought outside a contract battle: the faction it is
 * against, or pirates when it names none, in the campaign's year and as strong
 * as the units sent.
 */
export function missionBattleTerms(
  missionId: string,
  mission: IMission | undefined,
  campaignDate: Date | string,
): Pick<IContractBattle, 'id' | 'enemy' | 'strengthPercent' | 'offeredOn'> {
  return {
    id: missionId,
    enemy: mission && isContract(mission) ? mission.targetId : '',
    strengthPercent: 100,
    offeredOn: new Date(campaignDate).toISOString(),
  };
}

/** How well equipped a mission's enemy is; undefined for an ordinary one. */
export const enemyEquipmentOf = (
  mission: IMission | undefined,
): number | undefined =>
  mission && isContract(mission) ? mission.enemyEquipment : undefined;

/** The enemy force's name: its faction, "House Kurita", or pirates. */
export function enemyForceName(enemy: string): string {
  // Older contracts keep the faction in lower case.
  const name = enemy === enemy.toLowerCase() ? factionName(enemy) : enemy;
  return factionTitle(name) || 'Pirates';
}

export interface IBattleOpponent {
  readonly unitRef: string;
  readonly bv: number;
  /** The place in the list of the vehicle it starts in. */
  readonly ridesIn?: number;
}

/**
 * Needs `loadStarMap`, `loadRatedForces` for an enemy with a rating,
 * `loadVehicleForces` for one with vehicles and `loadAircraftForces` for one with
 * air support, whose fighters are last in the list. The troops a vehicle brings
 * follow it in the list and count toward the strength and the places.
 */
export function selectBattleOpponents({
  battle,
  equipment,
  lances,
  airSupport = false,
  playerBV,
  playerUnits,
  unitLimit = Infinity,
  seed,
  canFight = () => true,
}: {
  readonly battle: Pick<
    IContractBattle,
    'id' | 'enemy' | 'strengthPercent' | 'offeredOn'
  >;
  /** `enemyEquipmentOf` the mission. */
  readonly equipment: number | undefined;
  /** `enemyLancesOf` the campaign; undefined for 'Mechs only. */
  readonly lances: IEnemyLances | undefined;
  /** `bringsAirSupport`. */
  readonly airSupport?: boolean;
  readonly playerBV: number;
  readonly playerUnits: number;
  /** The most units the map or the formation can hold, where that is known. */
  readonly unitLimit?: number;
  readonly seed: string;
  /** Whether a design can fight in this battle; others are never drawn. */
  readonly canFight?: (unitRef: string) => boolean;
}): readonly IBattleOpponent[] {
  const strength = (playerBV * battle.strengthPercent) / 100;
  const year = Number(battle.offeredOn.slice(0, 4));
  const able = ({ entries }: IUnitTable) => ({
    entries: entries.filter(({ sourceUnitId }) => canFight(sourceUnitId)),
  });
  const mechs = able(fieldedUnitTable(battle.enemy, year, equipment));
  const none: IUnitTable = { entries: [] };
  const motorPool = (kind?: Parameters<typeof fieldedVehicleTable>[3]) =>
    lances
      ? able(fieldedVehicleTable(battle.enemy, year, equipment, kind))
      : none;
  const vehicles = motorPool();
  const troops = {
    infantry: lances?.armoredTroopsOnly ? none : motorPool('infantry'),
    battleArmor: motorPool('battleArmor'),
  };
  const mostUnits = Math.min(largestEnemy(playerUnits), unitLimit);
  const seeded = new SeededRandom(stableStringHash(`${seed}:${battle.id}`));
  const random = () => seeded.next();
  /** What fights on the ground: up to `maxUnits` worth about `target`. */
  function groundForce(target: number, maxUnits: number): readonly IRATEntry[] {
    const miss = (units: readonly IRATEntry[]): number =>
      Math.abs(units.reduce((sum, { bv }) => sum + bv, 0) - target);
    const closest = (draws: readonly (readonly IRATEntry[])[]) =>
      draws.reduce((a, b) => (miss(b) < miss(a) ? b : a));
    const draw = (table: Parameters<typeof selectUnitsFromRAT>[0]) =>
      closest(
        Array.from({ length: DRAWS }, () =>
          selectUnitsFromRAT(table, target, {
            maxUnits,
            bvTolerance: NEAR,
            randomFn: random,
            carried: ({ sourceUnitId, unitType }) =>
              unitType === UnitTypeCategory.Vehicle
                ? drawTroops(
                    sourceUnitId,
                    troops,
                    equipment ?? ordinaryRating(battle.enemy),
                    random,
                  )
                : [],
          }),
        ),
      );
    const drawLances = (mix: IEnemyLances) => {
      const kinds = rollEnemyKinds({
        faction: battle.enemy,
        year,
        equipment,
        lances: mix,
        units: maxUnits,
        random,
      });
      return draw((place) => (kinds[place] === 'vehicle' ? vehicles : mechs));
    };
    let best: readonly IRATEntry[];
    // None built yet, or none that can fight in this air.
    if (!lances || vehicles.entries.length === 0) best = draw(mechs);
    else {
      best = drawLances(lances);
      for (let roll = 1; roll < ROLLS && miss(best) > target * NEAR; roll += 1)
        best = closest([best, drawLances(lances)]);
    }
    // A force too weak for any unit in the table meets the lightest one there is.
    return best.length
      ? best
      : [
          lowestBattleValue([
            ...mechs.entries,
            ...able(fieldedUnitTable('', year, equipment)).entries,
          ]),
        ];
  }

  const fighters = airSupport
    ? [
        ...drawAirSupport({
          table: able(fieldedAircraftTable(battle.enemy, year, equipment)),
          faction: battle.enemy,
          target: strength,
          // Never more in the air than on the ground.
          mostUnits: Math.floor(mostUnits / 2),
          random,
        }),
      ]
    : [];
  const ground = () =>
    groundForce(
      strength - fighters.reduce((sum, { bv }) => sum + bv, 0),
      mostUnits - fighters.length,
    );
  let force = ground();
  while (fighters.length > force.length) {
    fighters.pop();
    force = ground();
  }
  const comesItself = ({ unitType }: IRATEntry): boolean =>
    unitType !== UnitTypeCategory.Infantry &&
    unitType !== UnitTypeCategory.BattleArmor;
  return [...force, ...fighters].map((unit, place, all) => ({
    unitRef: unit.sourceUnitId,
    bv: unit.bv,
    ...(!comesItself(unit) && {
      ridesIn: all.slice(0, place).findLastIndex(comesItself),
    }),
  }));
}
