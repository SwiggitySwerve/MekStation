/**
 * Which way the company takes, and what faction standing does to it. A faction
 * that outlawed it, or one at war with its own House or Clan, closes the
 * systems it holds (MekHQ FactionStandingUtilities.java:486-575 at e7adc2c6f),
 * and a journey goes around them (Campaign.java:4468-4473). With no way around
 * there is no journey (RouteAlternativesPlanner.java:217-232). A liked
 * employer's command circuit shortens the recharges.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { isInTransit } from '@/lib/campaign/isInTransit';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { getStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';
import { isContract } from '@/types/campaign/Mission';

import type { BarredJump, IRechargeStop } from './jumpGraph';

import { selectSignedContracts } from '../campaign/campaignCommandSelectors';
import {
  hasCommandCircuitAccess,
  isOutlawed,
} from '../campaign/factionStanding/standingEffects';
import { homeFactionCodes } from '../campaign/homeFaction';
import { factionCodesOf } from './factionNames';
import { starMap } from './starMap';
import { DEFAULT_STARMAP_TRAVEL_RULES } from './starmapTravelRules';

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
    const own = standings.filter(([name]) =>
      factionCodesOf(name).includes(code),
    );
    return own.length === 0
      ? 0
      : Math.max(...own.map(([, { regard }]) => regard));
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
 * What is closed to the company; undefined when nothing can be: the switches
 * (MekHQ CampaignOptions.java:621-623, which guard war as well as outlawry,
 * Campaign.java:4425-4431), or nobody outlawed it and it has no faction.
 */
function closures(campaign: ICampaign) {
  const { options, currentDate } = campaign;
  if (!options.trackFactionStanding) return undefined;
  if (options.standingClosesSystems === false) return undefined;
  const own = homeFactionCodes(campaign);
  const standings = Object.values(campaign.factionStandings ?? {});
  if (
    own.length === 0 &&
    !standings.some((s) => isOutlawed(getStandingLevel(s.regard)))
  ) {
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
    contracts.flatMap((c) =>
      [c.employerId, c.targetId].flatMap(factionCodesOf),
    ),
  );
  // Closed to the company only when every holder is its enemy
  // (FactionStandingUtilities.java:524-533).
  const isEnemyHeld = ({ factionCodes, isAbandoned }: IStarSystem): boolean =>
    !isAbandoned &&
    factionCodes.length > 0 &&
    factionCodes.every((code) =>
      own.some((mine) => map.diplomacy.isAtWar(mine, code, currentDate)),
    );

  // A route search asks about the same systems many times.
  const known = new Map<
    string,
    { outlawed: boolean; closedBy?: 'outlawry' | 'war' }
  >();
  const judge = (id: string) => {
    let verdict = known.get(id);
    if (!verdict) {
      const system = map.findSystem(id, currentDate);
      const outlawed = !!system && isOutlawedIn(campaign, system);
      // Always open: a system without people, the system of an unfinished
      // contract and one its employer or target holds
      // (FactionStandingUtilities.java:486-508, Campaign.java:4398-4401).
      const open =
        !system ||
        map.systemPopulationOn(id, currentDate) === 0 ||
        contractSystems.has(id) ||
        system.factionCodes.some((code) => contractCodes.has(code));
      verdict = {
        outlawed,
        closedBy: open
          ? undefined
          : outlawed
            ? 'outlawry'
            : isEnemyHeld(system)
              ? 'war'
              : undefined,
      };
      known.set(id, verdict);
    }
    return verdict;
  };
  // The company may always leave a system where it is outlawed, though not one
  // it is merely at war with (FactionStandingUtilities.java:510-516).
  const barred: BarredJump = (fromId, toId) =>
    judge(toId).closedBy !== undefined &&
    !(fromId !== undefined && judge(fromId).outlawed);
  return {
    barred,
    closedBy: (id: string) => judge(id).closedBy,
    isContractSystem: (id: string) => contractSystems.has(id),
  };
}

/**
 * Whether the JumpShips recharge on a command circuit: the best regard among
 * the employers of contracts not yet started reaches the level that has one
 * (MekHQ FactionStandingUtilities.java:359-384, Campaign.java:661-666,
 * CampaignOptions.java:611-613). MekHQ pushes a contract's start back while the
 * company is not where it is fought (CampaignNewDayManager.java:2229-2243), so
 * a contract has not started while its start date is ahead, or the company is
 * on the road or in another system.
 */
function hasCommandCircuit(campaign: ICampaign): boolean {
  const { options, currentDate, arrivesOn } = campaign;
  if (!options.trackFactionStanding) return false;
  if (options.standingCommandCircuit === false) return false;
  const map = starMap();
  const here = campaign.currentSystemId ?? 'terra';
  const onTheRoad = isInTransit(arrivesOn, currentDate);
  const regards = selectSignedContracts(campaign)
    .filter(({ startDate, systemId }) => {
      if (startDate && new Date(startDate) > currentDate) return true;
      const target = map.resolveId(systemId);
      return target !== undefined && (onTheRoad || target !== here);
    })
    .map(
      ({ employerId }) => campaign.factionStandings?.[employerId]?.regard ?? 0,
    );
  return (
    regards.length > 0 &&
    hasCommandCircuitAccess(getStandingLevel(Math.max(...regards)))
  );
}

export interface ICompanyRoute {
  /** Absent when no JumpShip can get there at all. */
  readonly route?: readonly IRechargeStop[];
  /** Why the company may not make the journey, in words for the player. */
  readonly closedReason?: string;
  /** The route's recharges are a command circuit's. */
  readonly commandCircuit?: boolean;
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
  const commandCircuit = hasCommandCircuit(campaign);
  const way = (barred?: BarredJump) =>
    map.routeBetween(from.id, to.id, rangeLy, date, barred, commandCircuit);
  const shut = closures(campaign);
  if (!shut) return { route: way(), commandCircuit };
  if (shut.barred(from.id, to.id)) {
    const why =
      shut.closedBy(to.id) === 'war'
        ? `at war with the company's own faction`
        : 'where the company is outlawed';
    return {
      route: way(),
      commandCircuit,
      closedReason: `${to.name} is closed to the company: it is held by ${to.faction}, ${why}.`,
    };
  }
  const around = way(shut.barred);
  if (around) return { route: around, commandCircuit };
  const route = way();
  // The way to a contract's system is never closed (Campaign.java:4398-4401).
  if (!route || shut.isContractSystem(to.id)) return { route, commandCircuit };
  const causes = new Set(
    route.flatMap(({ systemId }) =>
      systemId === undefined ? [] : (shut.closedBy(systemId) ?? []),
    ),
  );
  const through = !causes.has('war')
    ? 'where the company is outlawed'
    : causes.has('outlawry')
      ? 'where the company is outlawed or whose holders are at war with its own faction'
      : `held by factions at war with the company's own faction`;
  return {
    route,
    commandCircuit,
    closedReason: `Every way to ${to.name} leads through systems ${through}.`,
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
