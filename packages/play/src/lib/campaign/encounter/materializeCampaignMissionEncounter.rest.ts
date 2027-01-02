/**
 * REST choreography for scenario materialization.
 *
 * A mutating call can fail with HTTP 200 and `success: false`;
 * `assertOperationSuccess` turns that into an error.
 *
 * @module lib/campaign/encounter/materializeCampaignMissionEncounter.rest
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IMission } from '@/types/campaign/Mission';
import type { ForceType, IForce } from '@/types/force';

import {
  loadAircraftForces,
  loadRatedForces,
  loadVehicleForces,
} from '@/constants/scenario/rats/factionForces';
import { soloFormationFor } from '@/lib/campaign/battle/soloDeploymentCapacity';
import {
  type BattleAir,
  designAirRefusal,
} from '@/lib/campaign/readiness/airReadiness';
import { loadStarMap } from '@/lib/starmap/starMap';
import { VictoryConditionType } from '@/types/encounter';
import { itemAt } from '@/utils/indexed';
import { newRecordId } from '@/utils/uuid';

import type { AssignedForceUnit } from './materializeCampaignMissionEncounter.forceUnits';

import { enemyEquipmentOf, selectBattleOpponents } from './battleOpponents';
import { battleSetup, clearMissionMap } from './buildEncounterFromScenario';
import { bringsAirSupport, missionOptionalRules } from './enemyAirSupport';
import { enemyLancesOf } from './enemyLances';
import {
  apiJsonHeaders,
  createOnce,
  type FetchImpl,
  readApiJson,
} from './materializeCampaignMissionEncounter.api';
import { type IMadeMissionMap, onItsSite } from './missionBoard';

type CampaignMissionSource = Pick<ICampaign, 'id' | 'name' | 'missions'> &
  Partial<Pick<ICampaign, 'options'>>;
/** Creates a force with these units in its slots, in order, or nothing. */
export async function createAssignedForceWithUnits({
  campaignId,
  generatedFor,
  name,
  units,
  forceType = soloFormationFor(units.length),
  ...sending
}: {
  readonly campaignId?: string;
  /** Digest of the encounter and settings the player agreed to replace. */
  readonly generatedFor?: string;
  readonly name: string;
  /** The smallest usual formation with a place for every unit, unless named. */
  readonly forceType?: ForceType;
  readonly units: readonly AssignedForceUnit[];
} & Parameters<typeof createOnce>[4]): Promise<{
  readonly forceId: string;
  readonly totalBV: number;
  /** The turn each late unit arrives, by its slot. */
  readonly arrivals: Readonly<Record<string, number>>;
  /** The vehicle each unit starts in, both by their slot. */
  readonly aboard: Readonly<Record<string, string>>;
}> {
  if (!forceType) throw new Error('Too many units for one formation');
  const id = newRecordId('force');
  const { force } = await createOnce<{
    readonly force: Pick<IForce, 'id' | 'assignments' | 'stats'>;
  }>(
    '/api/forces',
    {
      id,
      name,
      generatedFor,
      forceType,
      units: units.map(({ unitRef, pilotRef, rosterUnitId }) => ({
        unitId: unitRef,
        pilotId: pilotRef,
        rosterUnitId,
        campaignId: rosterUnitId ? campaignId : undefined,
      })),
    },
    [id],
    'Failed to create force',
    sending,
  );

  const arrivals: Record<string, number> = {};
  const aboard: Record<string, string> = {};
  const slotOf = (index: number) => itemAt(force.assignments, index).id;
  units.forEach(({ arrivesOnTurn, ridesIn }, index) => {
    if (arrivesOnTurn) arrivals[slotOf(index)] = arrivesOnTurn;
    if (ridesIn !== undefined) aboard[slotOf(index)] = slotOf(ridesIn);
  });
  return { forceId: force.id, totalBV: force.stats.totalBV, arrivals, aboard };
}

export interface IOpenedEncounter {
  readonly encounterId: string;
  /** What to tell the player about the map of the battle's site. */
  readonly mapNote?: string;
}

/**
 * Creates the encounter with its settings, both forces and the map of the
 * battle's site, or nothing.
 */
export async function createConfiguredEncounter({
  campaign,
  mission,
  name,
  battle,
  site,
  map,
  playerUnits,
  arrivals,
  aboard,
  playerForceId,
  opponentForceId,
  ...sending
}: {
  readonly campaign: CampaignMissionSource;
  readonly mission: IMission | undefined;
  readonly name: string;
  readonly battle?: IContractBattle;
  /** The site of a battle handed over without `battle`; it gives only the map. */
  readonly site?: IContractBattle['site'];
  /** The map the player was shown; used if it is the one of this battle. */
  readonly map?: IMadeMissionMap;
  /** How many units the player sends; a large force gets a larger map. */
  readonly playerUnits: number;
  /** The player's late units (`IMapConfiguration.arrivals`). */
  readonly arrivals: Readonly<Record<string, number>>;
  /** The enemy's troops in their vehicles (`IMapConfiguration.aboard`). */
  readonly aboard: Readonly<Record<string, string>>;
  readonly playerForceId: string;
  readonly opponentForceId: string;
} & Parameters<typeof createOnce>[4]): Promise<IOpenedEncounter> {
  const { mapConfig: usualMap, victoryConditions } = battle
    ? battleSetup(battle, playerUnits)
    : {
        mapConfig: clearMissionMap(playerUnits),
        victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
      };
  const ground = battle ?? (site && { site, scenarioType: '', conditions: {} });
  const { mapConfig, note } = ground
    ? await onItsSite(usualMap, ground, playerUnits, { map })
    : { mapConfig: usualMap };
  const id = newRecordId('encounter');
  const { encounter } = await createOnce<{
    readonly encounter: { readonly id: string };
  }>(
    '/api/encounters',
    {
      id,
      name,
      description: mission?.description ?? `A battle of ${campaign.name}.`,
      settings: {
        mapConfig: {
          ...mapConfig,
          ...(Object.keys(arrivals).length > 0 && { arrivals }),
          ...(Object.keys(aboard).length > 0 && { aboard }),
        },
        victoryConditions,
        optionalRules: missionOptionalRules(battle, campaign.options),
        playerForceId,
        opponentForceId,
      },
    },
    [id],
    'Failed to create encounter',
    sending,
  );
  return { encounterId: encounter.id, ...(note && { mapNote: note }) };
}

/** How well the enemy is equipped, and whether vehicles and aircraft help it. */
export const enemyBrings = (
  { options }: CampaignMissionSource,
  mission: IMission | undefined,
  battle: IContractBattle | undefined,
): Pick<
  Parameters<typeof selectBattleOpponents>[0],
  'equipment' | 'lances' | 'airSupport'
> => ({
  equipment: enemyEquipmentOf(mission),
  airSupport: bringsAirSupport(battle, options),
  lances: enemyLancesOf(
    options,
    battle && battleSetup(battle).mapConfig.conditions,
  ),
});

/** What the enemy is measured against: a Battle Value and so many units. */
interface IMeasuredForce {
  readonly playerBV: number;
  readonly playerUnits: number;
}

/**
 * The units that start on the map, or the battle's own lance when that is worth
 * more, whether all of it was sent or not (`../contracts/RULES.md`).
 */
export async function forceToAnswer({
  campaignId,
  sentBV,
  sent,
  ownLance,
  fetchImpl,
}: {
  readonly campaignId: string;
  /** The Battle Value of the force made of `sent`. */
  readonly sentBV: number;
  readonly sent: readonly AssignedForceUnit[];
  /** The units of the battle's own lance that are fit to fight. */
  readonly ownLance: readonly AssignedForceUnit[];
  readonly fetchImpl: FetchImpl;
}): Promise<IMeasuredForce> {
  const starting = sent.filter(({ arrivesOnTurn }) => !arrivesOnTurn);
  const startingIds = new Set(starting.map(({ rosterUnitId }) => rosterUnitId));
  if (
    starting.length === sent.length &&
    ownLance.every(({ rosterUnitId }) => startingIds.has(rosterUnitId))
  )
    return { playerBV: sentBV, playerUnits: sent.length };
  const groups = [starting, ownLance];
  const { battleValues } = await readApiJson<{
    readonly battleValues: readonly number[];
  }>(
    await fetchImpl(
      `/api/campaigns/${encodeURIComponent(campaignId)}/battle-value`,
      {
        method: 'POST',
        headers: apiJsonHeaders(),
        body: JSON.stringify({
          groups: groups.map((units) =>
            units.map(({ unitRef, rosterUnitId }) => ({
              unitRef,
              rosterUnitId,
            })),
          ),
        }),
      },
    ),
    'Failed to measure the deployed force',
  );
  return groups
    .map(({ length }, index) => ({
      playerBV: battleValues[index] ?? 0,
      playerUnits: length,
    }))
    .reduce((a, b) => (b.playerBV > a.playerBV ? b : a));
}

/** The enemy of a campaign battle, measured against `playerBV`. */
export async function opponentsFor({
  playerBV,
  air,
  ...request
}: Omit<Parameters<typeof selectBattleOpponents>[0], 'canFight'> & {
  /** The battle's air when some design would die in it. */
  readonly air?: BattleAir;
}): Promise<{
  readonly units: readonly AssignedForceUnit[];
}> {
  if (!(playerBV > 0))
    throw new Error('The deployed force has no Battle Value.');
  // The tables of what a faction fields come with the map.
  await loadStarMap();
  await Promise.all([
    request.equipment !== undefined && loadRatedForces(),
    request.lances && loadVehicleForces(),
    request.airSupport && loadAircraftForces(),
  ]);
  // A design's file is read once it is drawn. One that would die in this air is
  // struck from the table and the enemy drawn again.
  const doomed = new Set<string>();
  let units: readonly AssignedForceUnit[];
  let struck: number;
  do {
    struck = doomed.size;
    units = selectBattleOpponents({
      ...request,
      playerBV,
      canFight: (unitRef) => !doomed.has(unitRef),
    }).map(({ bv: _bv, ...unit }) => unit);
    if (air)
      await Promise.all(
        units.map(async (unit) => {
          if (await designAirRefusal(unit, air)) doomed.add(unit.unitRef);
        }),
      );
  } while (doomed.size > struck);
  return {
    units,
  };
}
