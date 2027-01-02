import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';

import { contractPlanet } from '../campaign/contracts/contractPlanet';
import { homeFactionCodes } from '../campaign/homeFaction';
import {
  hpgFactLine,
  type IPlanetFactLine,
  peopleLine,
  planetFactLines,
} from './planetFactLines';
import { starMap } from './starMap';
import { DEFAULT_STARMAP_TRAVEL_RULES } from './starmapTravelRules';

export type StarmapMarketQuality = 'capital' | 'industrial' | 'frontier';
export type StarmapRiskLevel = 'low' | 'medium' | 'high';

export interface IStarmapSystemLens {
  readonly systemId: string;
  readonly systemName: string;
  readonly faction: string;
  /** The people of the whole system in words, `None` or `Not Recorded`. */
  readonly people: string;
  /** Undefined when no JumpShip can get there. */
  readonly jumpsRequired?: number;
  readonly withinTravelOrderRange: boolean;
  readonly contractCount: number;
  readonly nearestDeadlineDate?: string;
  readonly marketQuality: StarmapMarketQuality;
  readonly riskLevel: StarmapRiskLevel;
  /** What its main planet is like, as far as it is recorded on that date. */
  readonly planet: readonly IPlanetFactLine[];
  /** Its HPG station, which counts for contracts. */
  readonly hpg: IPlanetFactLine;
  /** The year it was abandoned; absent while somebody owns it. */
  readonly abandonedSince?: number;
}

/** What one system means to the company. Needs the star map (loadStarMap). */
export function buildStarmapSystemLens(
  campaign: ICampaign,
  systemId: string,
): IStarmapSystemLens | undefined {
  const map = starMap();
  const system = map.findSystem(systemId, campaign.currentDate);
  if (!system) return undefined;
  const jumpsRequired = map.jumpsBetween(
    campaign.currentSystemId ?? 'terra',
    systemId,
    DEFAULT_STARMAP_TRAVEL_RULES.maxJumpDistanceLy,
    campaign.currentDate,
  );
  const contracts = Array.from(campaign.missions.values()).filter(
    (mission) =>
      map.resolveId(mission.systemId) === systemId &&
      !isTerminalMissionStatus(mission.status),
  );
  return {
    systemId,
    systemName: system.name,
    faction: system.faction,
    people: peopleLine(map.systemPopulationOn(systemId, campaign.currentDate)),
    jumpsRequired,
    withinTravelOrderRange:
      jumpsRequired !== undefined &&
      jumpsRequired <= DEFAULT_STARMAP_TRAVEL_RULES.maxJumpsPerTravelOrder,
    contractCount: contracts.length,
    nearestDeadlineDate: contracts
      .map((mission) => mission.endDate)
      .filter((date): date is string => typeof date === 'string')
      .sort()[0],
    marketQuality: marketQualityFor(system),
    riskLevel: riskLevelFor(campaign, system, contracts.length),
    planet: planetFactLines(
      map.planetOn(systemId, campaign.currentDate),
      contractPlanet({ systemId }, campaign.currentDate).conditions,
    ),
    hpg: hpgFactLine(map.hpgOn(systemId, campaign.currentDate)),
    abandonedSince: map.abandonedSince(systemId, campaign.currentDate),
  };
}

function marketQualityFor(system: IStarSystem): StarmapMarketQuality {
  const population = system.population ?? 0;
  if (population >= 4_000_000_000) return 'capital';
  if (population >= 1_000_000_000) return 'industrial';
  return 'frontier';
}

function riskLevelFor(
  campaign: ICampaign,
  system: IStarSystem,
  contractCount: number,
): StarmapRiskLevel {
  if (contractCount > 0) return 'high';
  const own = homeFactionCodes(campaign);
  if (system.factionCodes.some((code) => own.includes(code) || code === 'CS')) {
    return 'low';
  }
  return system.isAbandoned || system.factionCodes.includes('IND')
    ? 'medium'
    : 'high';
}
