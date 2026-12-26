/**
 * REST choreography for scenario materialization.
 *
 * The three calls that actually build an encounter out of the forces
 * API: create a force with its units, create and
 * configure the encounter, attach a force to a side. Extracted from the
 * materializer so that file stays the ORCHESTRATION - which order things
 * happen in, and what refuses - rather than also being the transport.
 *
 * Every response goes through `assertOperationSuccess`: a 200 carrying
 * `success: false` is a failure, and treating it as one here means the
 * caller never has to re-check.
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
import { encounterPath } from '@/services/encounter/encounterApiPath';
import { TerrainPreset, VictoryConditionType } from '@/types/encounter';
import { itemAt } from '@/utils/indexed';
import { newRecordId } from '@/utils/uuid';

import type { AssignedForceUnit } from './materializeCampaignMissionEncounter.forceUnits';

import { enemyEquipmentOf, selectBattleOpponents } from './battleOpponents';
import { battleSetup, missionMapRadius } from './buildEncounterFromScenario';
import { bringsAirSupport, missionOptionalRules } from './enemyAirSupport';
import { enemyLancesOf } from './enemyLances';
import {
  type ApiFailurePayload,
  apiJsonHeaders,
  assertOperationSuccess,
  createOnce,
  type FetchImpl,
  readApiJson,
} from './materializeCampaignMissionEncounter.api';

type CampaignMissionSource = Pick<ICampaign, 'id' | 'name' | 'missions'> &
  Partial<Pick<ICampaign, 'options'>>;
interface EncounterApiResponse extends ApiFailurePayload {
  readonly id?: string;
  readonly encounter?: {
    readonly id: string;
  };
}

/** Creates a force with these units in its slots, in order, or nothing. */
export async function createAssignedForceWithUnits({
  campaignId,
  name,
  units,
  forceType = soloFormationFor(units.length),
  ...sending
}: {
  readonly campaignId?: string;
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
      forceType,
      units: units.map(({ unitRef, pilotRef, rosterUnitId }) => ({
        unitId: unitRef,
        pilotId: pilotRef,
        rosterUnitId,
        campaignId: rosterUnitId ? campaignId : undefined,
      })),
    },
    `/api/forces/${id}`,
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

export async function createConfiguredEncounter({
  campaign,
  mission,
  name,
  battle,
  playerUnits,
  arrivals,
  aboard,
  fetchImpl,
}: {
  readonly campaign: CampaignMissionSource;
  readonly mission: IMission | undefined;
  readonly name: string;
  readonly battle?: IContractBattle;
  /** How many units the player sends; a large force gets a larger map. */
  readonly playerUnits: number;
  /** The player's late units (`IMapConfiguration.arrivals`). */
  readonly arrivals: Readonly<Record<string, number>>;
  /** The enemy's troops in their vehicles (`IMapConfiguration.aboard`). */
  readonly aboard: Readonly<Record<string, string>>;
  readonly fetchImpl: FetchImpl;
}): Promise<string> {
  const createResponse = await fetchImpl('/api/encounters', {
    method: 'POST',
    headers: apiJsonHeaders(),
    body: JSON.stringify({
      name,
      description: mission?.description ?? `A battle of ${campaign.name}.`,
    }),
  });
  const created = await readApiJson<EncounterApiResponse>(
    createResponse,
    'Failed to create encounter',
  );
  assertOperationSuccess(created, 'Failed to create encounter');

  const encounterId = created.encounter?.id ?? created.id;
  if (!encounterId) {
    throw new Error('Encounter creation did not return an encounter id');
  }

  const { mapConfig, victoryConditions } = battle
    ? battleSetup(battle, playerUnits)
    : {
        mapConfig: {
          radius: missionMapRadius(playerUnits),
          terrain: TerrainPreset.Clear,
          playerDeploymentZone: 'south',
          opponentDeploymentZone: 'north',
        },
        victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
      };
  const patchResponse = await fetchImpl(encounterPath(encounterId), {
    method: 'PATCH',
    headers: apiJsonHeaders(),
    body: JSON.stringify({
      mapConfig: {
        ...mapConfig,
        ...(Object.keys(arrivals).length > 0 && { arrivals }),
        ...(Object.keys(aboard).length > 0 && { aboard }),
      },
      victoryConditions,
      optionalRules: missionOptionalRules(battle, campaign.options),
    }),
  });
  const patched = await readApiJson<ApiFailurePayload>(
    patchResponse,
    'Failed to configure encounter',
  );
  assertOperationSuccess(patched, 'Failed to configure encounter');
  return encounterId;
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

export async function attachEncounterForce({
  encounterId,
  forceId,
  side,
  fetchImpl,
}: {
  readonly encounterId: string;
  readonly forceId: string;
  readonly side: 'player-force' | 'opponent-force';
  readonly fetchImpl: FetchImpl;
}): Promise<void> {
  const response = await fetchImpl(`${encounterPath(encounterId)}/${side}`, {
    method: 'PUT',
    headers: apiJsonHeaders(),
    body: JSON.stringify({ forceId }),
  });
  const payload = await readApiJson<ApiFailurePayload>(
    response,
    `Failed to attach ${side}`,
  );
  assertOperationSuccess(payload, `Failed to attach ${side}`);
}
