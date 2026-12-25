/** The enemy units of a campaign battle, sized to the units the player sends. */
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { selectUnitsFromRAT } from '@/constants/scenario/rats';
import { factionTitle } from '@/lib/campaign/contracts/contractSelection';
import { largestEnemy } from '@/lib/campaign/coop/missionPlaces';
import { factionName } from '@/lib/campaign/factionName';
import { fieldedUnitTable } from '@/lib/campaign/factionUnitTables';
import { OPFOR_BV_TOLERANCE } from '@/services/generators/OpForGeneratorService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { isContract, type IMission } from '@/types/campaign/Mission';

import { stableStringHash } from './materializeCampaignMissionEncounter.forceUnits';

/** Forces drawn before the one closest to the wanted strength is taken. */
const DRAWS = 40;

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

/** Needs `loadStarMap`, and `loadRatedForces` for an enemy with a rating. */
export function selectBattleOpponents({
  battle,
  equipment,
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
  readonly playerBV: number;
  readonly playerUnits: number;
  /** The most units the map can hold, where that is known. */
  readonly unitLimit?: number;
  readonly seed: string;
  /** Whether a design can fight in this battle; others are never drawn. */
  readonly canFight?: (unitRef: string) => boolean;
}): readonly { readonly unitRef: string; readonly bv: number }[] {
  const target = (playerBV * battle.strengthPercent) / 100;
  const year = Number(battle.offeredOn.slice(0, 4));
  const fielded = (faction: string) =>
    fieldedUnitTable(faction, year, equipment).entries.filter(
      ({ sourceUnitId }) => canFight(sourceUnitId),
    );
  const table = { entries: fielded(battle.enemy) };
  const random = new SeededRandom(stableStringHash(`${seed}:${battle.id}`));
  const draws = Array.from({ length: DRAWS }, () =>
    selectUnitsFromRAT(table, target, {
      maxUnits: Math.min(largestEnemy(playerUnits), unitLimit),
      bvTolerance: OPFOR_BV_TOLERANCE,
      randomFn: () => random.next(),
    }),
  );
  const miss = (units: (typeof draws)[number]): number =>
    Math.abs(units.reduce((sum, { bv }) => sum + bv, 0) - target);
  const best = draws.reduce((a, b) => (miss(b) < miss(a) ? b : a));
  // A force too weak for any unit in the table meets the lightest one there is.
  const force = best.length
    ? best
    : [
        [...table.entries, ...fielded('')].reduce((a, b) =>
          b.bv < a.bv ? b : a,
        ),
      ];
  return force.map(({ sourceUnitId, bv }) => ({ unitRef: sourceUnitId, bv }));
}
