import type { NextRouter } from 'next/router';

import type { MissionGround } from '@/lib/campaign/scenario/battleOnGround';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IMission } from '@/types/campaign/Mission';
import type { IEncounter, IMapConfiguration } from '@/types/encounter';

import { linkBattleEncounter } from '@/lib/campaign/contracts/contractBattles';
import {
  battleSetup,
  clearMissionMap,
} from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { missionOptionalRules } from '@/lib/campaign/encounter/enemyAirSupport';
import { EncounterStatus } from '@/types/encounter';
import { decodePathSegment, routeParam } from '@/utils/routeSegments';

import { COOP_MISSION_PLACEHOLDER } from '../coopMissionDescription';

export { routeParam };
export type { MissionGround };

export function missionRouteIdFromPath(asPath: string): string | null {
  const segments = asPath
    .split('?')[0]
    .split('/')
    .filter(Boolean)
    .map(decodePathSegment);
  const missionsIndex = segments.indexOf('missions');
  const missionId = missionsIndex >= 0 ? segments[missionsIndex + 1] : null;
  return missionId && segments[missionsIndex + 2] === 'launch'
    ? missionId
    : null;
}

export function searchParam(search: string, key: string): string | null {
  return routeParam(new URLSearchParams(search).get(key) ?? undefined);
}

export function missionKeyFromRouter(
  router: Pick<NextRouter, 'asPath' | 'query'>,
): string | null {
  return (
    routeParam(router.query.missionId) ??
    browserMissionRouteId() ??
    missionRouteIdFromPath(router.asPath)
  );
}

/** The battle a Missions-page link names; it stays through the customizer. */
export function battleKeyFromRouter(
  router: Pick<NextRouter, 'query'>,
): string | null {
  return routeParam(router.query.battle) ?? browserSearchParam('battle');
}

export function customizerResultFromRouter(
  router: Pick<NextRouter, 'query'>,
): string | null {
  return (
    routeParam(router.query.customizerResult) ??
    browserSearchParam('customizerResult')
  );
}

function browserMissionRouteId(): string | null {
  if (typeof window === 'undefined') return null;
  return missionRouteIdFromPath(window.location.pathname);
}

function browserSearchParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return searchParam(window.location.search, name);
}

/** The units on the players' side of the map: theirs and the employer's. */
export function unitsOnMap(
  battle: IContractBattle | undefined,
  playerUnits: number,
): number {
  return playerUnits + (battle?.allies?.length ?? 0);
}

/**
 * The map of a mission: the battle's own, with the host's terrain or board if
 * chosen. Another climate comes with the battle (`battleOnGround`).
 */
export function missionMap(
  battle: IContractBattle | undefined,
  ground?: MissionGround | null,
  /** Units the players send; a large force gets a larger map. */
  playerUnits = 0,
): IMapConfiguration {
  const units = unitsOnMap(battle, playerUnits);
  const own = battle
    ? battleSetup(battle, units).mapConfig
    : clearMissionMap(units);
  if (!ground || 'climate' in ground) return own;
  return {
    ...own,
    ...ground,
    ...('board' in ground && { radius: ground.board.radius }),
  };
}

export function buildLaunchEncounter(
  campaign: ICampaign,
  missionId: string,
  /** On the ground chosen for it (`battleOnGround`). */
  battle: IContractBattle | undefined,
  ground?: MissionGround | null,
  playerUnits = 0,
): IEncounter {
  const mission = campaign.missions.get(missionId);
  const mapConfig = missionMap(battle, ground, playerUnits);
  return {
    id: `enc-${missionId}`,
    name: mission?.name ?? `Mission ${missionId}`,
    description: mission?.description ?? COOP_MISSION_PLACEHOLDER,
    status: EncounterStatus.Ready,
    mapConfig,
    victoryConditions: battle ? battleSetup(battle).victoryConditions : [],
    optionalRules: missionOptionalRules(battle, campaign.options),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    campaignMeta: {
      campaignId: campaign.id,
      contractId: mission?.id ?? missionId,
      scenarioId: battle?.id ?? mission?.scenarioIds[0] ?? missionId,
    },
  };
}

/** The mission with the encounter opened for it, or for its battle `battleId`. */
export function withLaunchedEncounter(
  mission: IMission,
  encounterId: string,
  battleId?: string,
): IMission {
  const launched = withMissionScenario(mission, encounterId);
  return battleId
    ? linkBattleEncounter(launched, battleId, encounterId)
    : launched;
}

export function withMissionScenario(
  mission: IMission,
  encounterId: string,
): IMission {
  if (mission.scenarioIds.includes(encounterId)) {
    return mission;
  }
  return {
    ...mission,
    scenarioIds: [encounterId, ...mission.scenarioIds],
    updatedAt: new Date().toISOString(),
  };
}
