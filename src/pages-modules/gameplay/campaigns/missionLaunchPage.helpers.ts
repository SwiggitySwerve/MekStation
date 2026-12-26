import type { NextRouter } from 'next/router';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IMission } from '@/types/campaign/Mission';
import type {
  IEncounter,
  IImportedBoard,
  IMapConfiguration,
} from '@/types/encounter';

import { battleToFight } from '@/lib/campaign/contracts/contractBattles';
import {
  battleSetup,
  missionMapRadius,
} from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { missionOptionalRules } from '@/lib/campaign/encounter/enemyAirSupport';
import { EncounterStatus, TerrainPreset } from '@/types/encounter';

export function routeParam(
  value: string | string[] | undefined,
): string | null {
  const candidate = Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
  if (!candidate || /^\[[^\]]+\]$/.test(candidate)) return null;
  return candidate;
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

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

/** What the host fights on instead of the ground the weather gives. */
export type MissionGround =
  | { readonly terrain: TerrainPreset; readonly mapNumber?: number }
  | { readonly board: IImportedBoard };

/** The map of a mission: the battle's own, with the host's ground if chosen. */
export function missionMap(
  battle: IContractBattle | undefined,
  ground?: MissionGround | null,
  /** Units the players send; a large force gets a larger map. */
  playerUnits = 0,
): IMapConfiguration {
  return {
    ...(battle
      ? battleSetup(battle, playerUnits).mapConfig
      : {
          radius: missionMapRadius(playerUnits),
          terrain: TerrainPreset.Clear,
          playerDeploymentZone: 'south',
          opponentDeploymentZone: 'north',
        }),
    ...ground,
    ...(ground && 'board' in ground && { radius: ground.board.radius }),
  };
}

export function buildLaunchEncounter(
  campaign: ICampaign,
  missionId: string,
  battleId?: string | null,
  ground?: MissionGround | null,
  playerUnits = 0,
): IEncounter {
  const mission = campaign.missions.get(missionId);
  const battle = battleToFight(mission, battleId);
  const mapConfig = missionMap(
    battle,
    ground,
    playerUnits + (battle?.allies?.length ?? 0),
  );
  return {
    id: `enc-${missionId}`,
    name: mission?.name ?? `Mission ${missionId}`,
    description: mission?.description ?? 'Co-op campaign mission.',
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
