/**
 * Which way the company may take: a faction that outlawed it closes the systems
 * it holds (MekHQ FactionStandingUtilities.java:486-575 at e7adc2c6f), and a
 * journey goes around them (Campaign.java:4468-4473). With no way around there
 * is no journey (RouteAlternativesPlanner.java:217-232). MekHQ's rule about
 * being at war with the campaign's own faction is left out: a campaign here has
 * no faction of its own.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { getStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';
import { isContract } from '@/types/campaign/Mission';

import type { BarredJump, IRechargeStop } from './jumpGraph';

import { isOutlawed } from '../campaign/factionStanding/standingEffects';
import { starMap } from './starMap';
import { CONTRACT_FACTION_CODES } from './starmapTravelLenses';
import { DEFAULT_STARMAP_TRAVEL_RULES } from './starmapTravelRules';

const CODE_BY_NAME: Readonly<Record<string, string>> = CONTRACT_FACTION_CODES;

const codeOf = (factionName: string): string | undefined =>
  CODE_BY_NAME[factionName.toLowerCase()];

/**
 * The regard each holder of a system has for the company. A holder no contract
 * names has the default regard of 0.
 */
export function holderRegards(
  campaign: ICampaign,
  system: Pick<IStarSystem, 'factionCodes'>,
): readonly number[] {
  const standings = Object.entries(campaign.factionStandings ?? {});
  return system.factionCodes.map((code) => {
    const own = standings.find(([name]) => codeOf(name) === code);
    return own?.[1].regard ?? 0;
  });
}

/**
 * The company is outlawed in a system when the best regard any of its holders
 * has for it is at an outlawed level. A holder no contract names has the
 * default regard of 0. A system nobody holds outlaws nobody.
 */
function isOutlawedIn(campaign: ICampaign, system: IStarSystem): boolean {
  if (system.isAbandoned || system.factionCodes.length === 0) return false;
  const best = Math.max(...holderRegards(campaign, system));
  return isOutlawed(getStandingLevel(best));
}

/**
 * What faction standing closes to the company; undefined when nothing can be
 * closed: the switches (MekHQ CampaignOptions.java:621-623) or no faction has
 * outlawed it.
 */
function closures(campaign: ICampaign) {
  const { options, currentDate } = campaign;
  if (!options.trackFactionStanding) return undefined;
  if (options.standingClosesSystems === false) return undefined;
  const standings = Object.values(campaign.factionStandings ?? {});
  if (!standings.some((s) => isOutlawed(getStandingLevel(s.regard)))) {
    return undefined;
  }

  const map = starMap();
  const contracts = Array.from(campaign.missions.values())
    .filter(isContract)
    .filter(({ status }) => !isTerminalMissionStatus(status));
  const contractSystems = new Set(
    contracts.map(({ systemId }) => map.resolveId(systemId)),
  );
  const contractCodes = new Set(
    contracts.flatMap((c) => [c.employerId, c.targetId].map(codeOf)),
  );

  // A route search asks about the same systems many times.
  const known = new Map<string, { outlawed: boolean; closed: boolean }>();
  const judge = (id: string) => {
    let verdict = known.get(id);
    if (!verdict) {
      const system = map.findSystem(id, currentDate);
      const outlawed = !!system && isOutlawedIn(campaign, system);
      // Always open: a system without people, the system of an unfinished
      // contract and one its employer or target holds
      // (FactionStandingUtilities.java:486-508, Campaign.java:4398-4401).
      const closed =
        outlawed &&
        system.population !== 0 &&
        !contractSystems.has(id) &&
        !system.factionCodes.some((code) => contractCodes.has(code));
      known.set(id, (verdict = { outlawed, closed }));
    }
    return verdict;
  };
  // The company may always leave a system where it is outlawed
  // (FactionStandingUtilities.java:510-516).
  const barred: BarredJump = (fromId, toId) =>
    judge(toId).closed && !(fromId !== undefined && judge(fromId).outlawed);
  return { barred, isContractSystem: (id: string) => contractSystems.has(id) };
}

export interface ICompanyRoute {
  /** Absent when no JumpShip can get there at all. */
  readonly route?: readonly IRechargeStop[];
  /** Why the company may not make the journey, in words for the player. */
  readonly closedReason?: string;
}

/**
 * The way the company takes from where it is to a system: around closed
 * systems where it can. When it may not go, the route is the plain one, so a
 * journey already made can still be priced. Needs the star map (loadStarMap).
 */
export function companyRoute(
  campaign: ICampaign,
  destinationSystemId: string,
  rangeLy: number = DEFAULT_STARMAP_TRAVEL_RULES.maxJumpDistanceLy,
): ICompanyRoute {
  const map = starMap();
  const date = campaign.currentDate;
  const from =
    map.findSystem(campaign.currentSystemId ?? 'terra', date) ??
    map.findSystem('terra', date);
  const to = map.findSystem(destinationSystemId, date);
  if (!from || !to) return {};
  const way = (barred?: BarredJump) =>
    map.routeBetween(from.id, to.id, rangeLy, date, barred);
  const shut = closures(campaign);
  if (!shut) return { route: way() };
  if (shut.barred(from.id, to.id)) {
    return {
      route: way(),
      closedReason: `${to.name} is closed to the company: it is held by ${to.faction}, where the company is outlawed.`,
    };
  }
  const around = way(shut.barred);
  if (around) return { route: around };
  const route = way();
  // The way to a contract's system is never closed (Campaign.java:4398-4401).
  if (!route || shut.isContractSystem(to.id)) return { route };
  return {
    route,
    closedReason: `Every way to ${to.name} leads through systems where the company is outlawed.`,
  };
}

/**
 * Why the company may not travel to the system; undefined when it may. Needs
 * the star map (loadStarMap).
 */
export function closedSystemReason(
  campaign: ICampaign,
  systemId: string,
): string | undefined {
  return closures(campaign)
    ? companyRoute(campaign, systemId).closedReason
    : undefined;
}
