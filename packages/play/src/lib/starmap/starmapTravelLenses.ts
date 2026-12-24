import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';

import { starMap } from './starMap';
import {
  DEFAULT_STARMAP_TRAVEL_RULES,
  type IStarmapTravelRules,
} from './starmapTravelRules';

export type StarmapMarketQuality = 'capital' | 'industrial' | 'frontier';
export type StarmapRiskLevel = 'low' | 'medium' | 'high';

export interface IStarmapSystemLens {
  readonly systemId: string;
  readonly systemName: string;
  readonly faction: string;
  /** Undefined when no JumpShip can get there. */
  readonly jumpsRequired?: number;
  readonly withinTravelOrderRange: boolean;
  readonly contractCount: number;
  readonly nearestDeadlineDate?: string;
  readonly marketQuality: StarmapMarketQuality;
  readonly riskLevel: StarmapRiskLevel;
}

/**
 * MegaMek's code of the realm behind each faction name contracts use, in
 * lower case. Kell Hounds and Wolf's Dragoons hold no realm and are not here.
 */
export const CONTRACT_FACTION_CODES = {
  davion: 'FS',
  steiner: 'LA',
  liao: 'CC',
  marik: 'FWL',
  kurita: 'DC',
  wolf: 'CW',
  'jade falcon': 'CJF',
  'ghost bear': 'CGB',
} as const;

/** The codes whose space a company of each faction is at home in. */
export const FACTION_CODES: Readonly<Record<string, readonly string[]>> = {
  davion: [CONTRACT_FACTION_CODES.davion, 'FC'],
  steiner: [CONTRACT_FACTION_CODES.steiner, 'FC'],
  lyran: [CONTRACT_FACTION_CODES.steiner, 'FC'],
  liao: [CONTRACT_FACTION_CODES.liao],
  marik: [CONTRACT_FACTION_CODES.marik],
  kurita: [CONTRACT_FACTION_CODES.kurita],
  comstar: ['CS'],
};

/** What one system means to the company. Needs the star map (loadStarMap). */
export function buildStarmapSystemLens(
  campaign: ICampaign,
  systemId: string,
  rules: IStarmapTravelRules = DEFAULT_STARMAP_TRAVEL_RULES,
): IStarmapSystemLens | undefined {
  const map = starMap();
  const system = map.findSystem(systemId, campaign.currentDate);
  if (!system) return undefined;
  const jumpsRequired = map.jumpsBetween(
    campaign.currentSystemId ?? 'terra',
    systemId,
    rules.maxJumpDistanceLy,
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
    jumpsRequired,
    withinTravelOrderRange:
      jumpsRequired !== undefined &&
      jumpsRequired <= rules.maxJumpsPerTravelOrder,
    contractCount: contracts.length,
    nearestDeadlineDate: contracts
      .map((mission) => mission.endDate)
      .filter((date): date is string => typeof date === 'string')
      .sort()[0],
    marketQuality: marketQualityFor(system),
    riskLevel: riskLevelFor(campaign, system, contracts.length),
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
  const own = FACTION_CODES[campaign.factionId.toLowerCase()] ?? [];
  if (system.factionCodes.some((code) => own.includes(code) || code === 'CS')) {
    return 'low';
  }
  return system.isAbandoned || system.factionCodes.includes('IND')
    ? 'medium'
    : 'high';
}
