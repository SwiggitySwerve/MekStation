import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { IDayEvent, IDayProcessor } from '@/lib/campaign/dayPipeline';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract, IMission } from '@/types/campaign/Mission';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { transportShareTo } from '@/lib/campaign/contracts/employerSupport';
import {
  contractProcessor,
  createDailyCostsProcessor,
  repairProgressProcessor,
} from '@/lib/campaign/processors';
import { createFinancialProcessor } from '@/lib/campaign/processors/financialProcessor';
import { projectDays, sumDailyCosts } from '@/lib/campaign/projectDays';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import type { IRechargeStop, IRouteStop } from './jumpGraph';
import type {
  IStarmapDeadlineWarning,
  IStarmapProgressSummary,
  IStarmapRouteContract,
  IStarmapTravelPreview,
} from './starmapTravelTypes';

import { starMap } from './starMap';
import {
  buildStarmapRouteLegs,
  calculateTravelFee,
} from './starmapTravelRoute';
import {
  DEFAULT_STARMAP_TRAVEL_RULES,
  type IStarmapTravelRules,
} from './starmapTravelRules';
import { companyRoute } from './systemAccess';

export type { IStarmapTravelPreview } from './starmapTravelTypes';

export interface IBuildStarmapTravelPreviewOptions {
  readonly rules?: IStarmapTravelRules;
  readonly generatedAt?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What the preview estimates: repairs, contract payments and the bills. Only
 * processors that write nothing outside the campaign they return may be
 * listed. Healing, post-battle, turnover, training and awards write the live
 * roster and pilot stores, so listing one would change real data whenever a
 * player looks at a route. The journey itself runs every registered processor
 * (useCampaignStore.dayActions travelToSystem) and never this list.
 */
const estimateProcessors = (
  stores: ICampaignDayStores,
): readonly IDayProcessor[] =>
  [
    repairProgressProcessor,
    contractProcessor,
    createDailyCostsProcessor(stores),
    createFinancialProcessor(stores),
  ].sort((a, b) => a.phase - b.phase);

/**
 * Whole days the journey along `route` takes: from the start's planet out to
 * its jump point, the waits at the stops between start and end, and from the
 * end's jump point in, rounded up once (MekHQ e7adc2c6f
 * JumpPath.java:143-161,204-218,272-277; LocationUtils.java:227). A company
 * still on its way in to the start has that much less of the way out to fly
 * (JumpPath.java:143-149).
 */
function tripDays(
  campaign: ICampaign,
  route: readonly IRechargeStop[],
): number {
  const toPoint = (stop: IRechargeStop | undefined): number => {
    const days = starMap().daysToJumpPoint(stop?.systemId ?? '') ?? 0;
    // A retired world of an endless class O star counts as none.
    return Number.isFinite(days) ? days : 0;
  };
  const waits = route
    .slice(1, -1)
    .reduce((sum, stop) => sum + stop.rechargeHours / 24, 0);
  const { arrivesOn, currentDate } = campaign;
  const inbound = arrivesOn
    ? Math.max(0, Date.parse(arrivesOn) - currentDate.getTime()) / DAY_MS
    : 0;
  const out = Math.max(0, toPoint(route[0]) - inbound);
  return Math.ceil(out + waits + toPoint(route.at(-1)));
}

/**
 * Days a travel order to the system takes; undefined when there is no way or
 * no trip. Needs the star map (loadStarMap).
 */
export function travelDaysTo(
  campaign: ICampaign,
  systemId: string,
): number | undefined {
  const { route } = companyRoute(campaign, systemId);
  return route && route.length > 1 ? tripDays(campaign, route) : undefined;
}

/** Needs the star map (loadStarMap). */
export function buildStarmapTravelPreview(
  campaign: ICampaign,
  destinationSystemId: string,
  stores: ICampaignDayStores,
  options: IBuildStarmapTravelPreviewOptions = {},
): IStarmapTravelPreview {
  const rules = options.rules ?? DEFAULT_STARMAP_TRAVEL_RULES;
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const map = starMap();
  const fromSystem =
    map.findSystem(campaign.currentSystemId ?? 'terra', campaign.currentDate) ??
    map.findSystem('terra', campaign.currentDate);
  if (!fromSystem) throw new Error('The star map has no Terra.');

  const destinationSystem = map.findSystem(
    destinationSystemId,
    campaign.currentDate,
  );
  const departureDate = campaign.currentDate.toISOString();
  const emptyProgress = buildProgressSummary([]);
  if (!destinationSystem) {
    return blockedPreview({
      campaign,
      fromSystem,
      rules,
      generatedAt,
      departureDate,
      reason: `Destination system "${destinationSystemId}" was not found.`,
      code: 'destination-unknown',
      progressSummary: emptyProgress,
    });
  }

  const currentSystemId = campaign.currentSystemId ?? 'terra';
  if (currentSystemId === destinationSystem.id) {
    return blockedPreview({
      campaign,
      fromSystem,
      destinationSystem,
      rules,
      generatedAt,
      departureDate,
      reason: `${destinationSystem.name} is already the campaign location.`,
      code: 'destination-current-system',
      progressSummary: emptyProgress,
    });
  }

  const { route, closedReason, commandCircuit } = companyRoute(
    campaign,
    destinationSystem.id,
    rules.maxJumpDistanceLy,
  );
  if (!route) {
    return blockedPreview({
      campaign,
      fromSystem,
      destinationSystem,
      rules,
      generatedAt,
      departureDate,
      reason: `No JumpShip can reach ${destinationSystem.name}.`,
      code: 'destination-unreachable',
      progressSummary: emptyProgress,
    });
  }
  const routeLegs = buildStarmapRouteLegs(route);
  const routeContracts = contractsOnRoute(campaign, route);
  const jumpCount = routeLegs.length;
  const distanceLy = routeLegs.reduce((sum, leg) => sum + leg.distanceLy, 0);
  const elapsedDays = tripDays(campaign, route);
  const arrivalDate = addCampaignDays(
    campaign.currentDate,
    elapsedDays,
  ).toISOString();
  // A campaign that does not pay for travel is charged nothing, and no
  // employer share applies (MekHQ e7adc2c CampaignOption.java:805). Unset
  // means it pays.
  const pays = campaign.options.payForTransport !== false;
  const employerShare = pays
    ? transportShareTo(campaign, destinationSystem.id)
    : 0;
  const travelFees = pays
    ? calculateTravelFee(distanceLy, jumpCount, rules)
        .multiply(1 - employerShare)
        .rounded()
    : Money.ZERO;
  const projectionBlockedReasons: string[] = [];
  // Priced like any journey: one already made is finished from this preview.
  if (closedReason) {
    projectionBlockedReasons.push(`system-closed: ${closedReason}`);
  }
  if (jumpCount > rules.maxJumpsPerTravelOrder) {
    projectionBlockedReasons.push(
      `jump-limit: Route requires ${jumpCount} jumps, above the ${rules.maxJumpsPerTravelOrder}-jump travel-order limit.`,
    );
  }

  if (projectionBlockedReasons.length > 0) {
    return {
      status: 'blocked',
      reasons: projectionBlockedReasons,
      rules,
      fromSystem,
      destinationSystem,
      route,
      routeLegs,
      routeContracts,
      distanceLy,
      jumpCount,
      elapsedDays,
      departureDate,
      arrivalDate,
      travelFees,
      employerShare,
      commandCircuit,
      dailyCosts: Money.ZERO,
      projectedFunds: campaign.finances.balance,
      deadlineWarnings: [],
      progressSummary: emptyProgress,
      generatedEvents: [],
      routeAssumptions: rules.routeAssumptions,
      generatedAt,
    };
  }

  const campaignWithTravelFee = departForSystem(campaign, {
    destinationSystem,
    fromSystem,
    jumpCount,
    distanceLy,
    elapsedDays,
    travelFees,
    generatedAt,
  });
  const projection = projectDays(
    campaignWithTravelFee,
    elapsedDays,
    estimateProcessors(stores),
    generatedAt,
  );
  const deadlineWarnings = buildDeadlineWarnings(
    campaign,
    destinationSystem,
    arrivalDate,
  );
  const progressSummary = buildProgressSummary(projection.events);
  const dailyCosts = sumDailyCosts(projection.events);

  return {
    status: 'ready',
    reasons: [],
    rules,
    fromSystem,
    destinationSystem,
    route,
    routeLegs,
    routeContracts,
    distanceLy,
    jumpCount,
    elapsedDays,
    departureDate,
    arrivalDate,
    travelFees,
    employerShare,
    commandCircuit,
    dailyCosts,
    projectedFunds: projection.campaign.finances.balance,
    deadlineWarnings,
    progressSummary,
    generatedEvents: projection.events,
    routeAssumptions: rules.routeAssumptions,
    generatedAt,
  };
}

/**
 * `campaign` as it leaves on the journey `preview` describes: the fee paid
 * (no ledger entry when there is none) and the destination set, the date
 * unchanged. The caller advances the days.
 */
export function departForSystem(
  campaign: ICampaign,
  preview: Pick<
    IStarmapTravelPreview,
    | 'destinationSystem'
    | 'distanceLy'
    | 'elapsedDays'
    | 'fromSystem'
    | 'generatedAt'
    | 'jumpCount'
    | 'travelFees'
  >,
): ICampaign {
  const { destinationSystem, fromSystem, generatedAt, travelFees } = preview;
  if (!destinationSystem) return campaign;
  return {
    ...campaign,
    currentSystemId: destinationSystem.id,
    arrivesOn: addCampaignDays(
      campaign.currentDate,
      preview.elapsedDays,
    ).toISOString(),
    finances: travelFees.isZero()
      ? campaign.finances
      : recordTransaction(campaign.finances, {
          id: `tx-travel-${campaign.id}-${generatedAt}-${destinationSystem.id}`,
          type: TransactionType.Overhead,
          amount: travelFees,
          date: campaign.currentDate,
          description: `Travel fee from ${fromSystem.name} to ${destinationSystem.name} (${preview.jumpCount} jumps, ${formatLy(preview.distanceLy)} LY)`,
        }),
    updatedAt: generatedAt,
  };
}

/** The unfinished missions at the systems `route` stops at after departure. */
function contractsOnRoute(
  campaign: ICampaign,
  route: readonly IRouteStop[],
): readonly IStarmapRouteContract[] {
  const missions = [...campaign.missions.values()].filter(
    ({ status }) => !isTerminalMissionStatus(status),
  );
  return route.slice(1).flatMap((stop, index) =>
    missions
      .filter(
        ({ systemId }) =>
          stop.systemId !== undefined &&
          starMap().resolveId(systemId) === stop.systemId,
      )
      .map(({ id, name }) => ({
        missionId: id,
        missionName: name,
        systemName: stop.name,
        jump: index + 1,
        isAtDestination: index === route.length - 2,
      })),
  );
}

function buildDeadlineWarnings(
  campaign: ICampaign,
  destinationSystem: IStarSystem,
  arrivalDateIso: string,
): readonly IStarmapDeadlineWarning[] {
  const arrivalDate = new Date(arrivalDateIso);
  return Array.from(campaign.missions.values())
    .filter(
      (mission): mission is IContract | IMission =>
        starMap().resolveId(mission.systemId) === destinationSystem.id &&
        !isTerminalMissionStatus(mission.status) &&
        typeof mission.endDate === 'string',
    )
    .map((mission) => {
      const deadline = new Date(
        `${mission.endDate?.slice(0, 10)}T00:00:00.000Z`,
      );
      const daysLate = Math.ceil(
        (arrivalDate.getTime() - deadline.getTime()) / DAY_MS,
      );
      return {
        missionId: mission.id,
        missionName: mission.name,
        systemId: mission.systemId,
        deadlineDate: deadline.toISOString(),
        arrivalDate: arrivalDateIso,
        daysLate,
      };
    })
    .filter((warning) => warning.daysLate > 0);
}

function buildProgressSummary(
  events: readonly IDayEvent[],
): IStarmapProgressSummary {
  // A day event is raised once a job a day, so units are counted by id.
  const units = (type: string): number =>
    new Set(
      events
        .filter((event) => event.type === type)
        .map((event) => event.data?.unitId),
    ).size;
  return {
    repairProgressUnits: units('repair_progress'),
    repairCompletedEvents: events.filter(
      (event) => event.type === 'repair_completed',
    ).length,
    repairBlockedUnits: units('repair_blocked'),
    medicalProjection: 'external-roster',
    medicalSummary:
      'Pilots recover during the journey; this estimate does not show it.',
  };
}

function blockedPreview(input: {
  readonly campaign: ICampaign;
  readonly fromSystem: IStarSystem;
  readonly destinationSystem?: IStarSystem;
  readonly rules: IStarmapTravelRules;
  readonly generatedAt: string;
  readonly departureDate: string;
  readonly reason: string;
  readonly code: string;
  readonly progressSummary: IStarmapProgressSummary;
}): IStarmapTravelPreview {
  return {
    status: 'blocked',
    reasons: [`${input.code}: ${input.reason}`],
    rules: input.rules,
    fromSystem: input.fromSystem,
    destinationSystem: input.destinationSystem,
    route: [],
    routeLegs: [],
    routeContracts: [],
    distanceLy: 0,
    jumpCount: 0,
    elapsedDays: 0,
    departureDate: input.departureDate,
    arrivalDate: input.departureDate,
    travelFees: Money.ZERO,
    dailyCosts: Money.ZERO,
    projectedFunds: input.campaign.finances.balance,
    deadlineWarnings: [],
    progressSummary: input.progressSummary,
    generatedEvents: [],
    routeAssumptions: input.rules.routeAssumptions,
    generatedAt: input.generatedAt,
  };
}

function formatLy(value: number): string {
  return value.toFixed(1);
}
