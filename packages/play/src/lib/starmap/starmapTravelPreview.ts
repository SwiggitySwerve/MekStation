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
import {
  findSystemById,
  loadInnerSphereSeed,
  resolveSystemId,
} from '@/lib/starmap/loadInnerSphereSeed';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import type {
  IStarmapDeadlineWarning,
  IStarmapProgressSummary,
  IStarmapTravelPreview,
} from './starmapTravelTypes';

import {
  buildStarmapRouteLegs,
  calculateTravelFee,
  distanceBetweenSystems,
} from './starmapTravelRoute';
import {
  DEFAULT_STARMAP_TRAVEL_RULES,
  type IStarmapTravelRules,
} from './starmapTravelRules';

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

/** Jumps and days for `distanceLy`. */
function tripLength(
  distanceLy: number,
  rules: IStarmapTravelRules,
): { readonly jumpCount: number; readonly elapsedDays: number } {
  const jumpCount = Math.max(
    1,
    Math.ceil(distanceLy / rules.maxJumpDistanceLy),
  );
  return {
    jumpCount,
    elapsedDays:
      jumpCount * rules.rechargeDaysPerJump + rules.transitBufferDays,
  };
}

/** Every system one travel order reaches from `fromSystemId`, by name. */
export function travelDestinations(
  fromSystemId = 'terra',
  rules: IStarmapTravelRules = DEFAULT_STARMAP_TRAVEL_RULES,
): readonly {
  readonly id: string;
  readonly name: string;
  readonly days: number;
}[] {
  const from = findSystemById(fromSystemId) ?? findSystemById('terra');
  if (!from) return [];
  return loadInnerSphereSeed()
    .systems.filter(({ id }) => id !== from.id)
    .map((system) => ({
      system,
      ...tripLength(distanceBetweenSystems(from, system), rules),
    }))
    .filter(({ jumpCount }) => jumpCount <= rules.maxJumpsPerTravelOrder)
    .map(({ system: { id, name }, elapsedDays: days }) => ({ id, name, days }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function buildStarmapTravelPreview(
  campaign: ICampaign,
  destinationSystemId: string,
  stores: ICampaignDayStores,
  options: IBuildStarmapTravelPreviewOptions = {},
): IStarmapTravelPreview {
  const rules = options.rules ?? DEFAULT_STARMAP_TRAVEL_RULES;
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const fromSystem = findSystemById(campaign.currentSystemId ?? 'terra');
  const fallbackFrom = fromSystem ?? findSystemById('terra');
  if (!fallbackFrom) {
    throw new Error('Starmap seed is missing canonical Terra system.');
  }

  const destinationSystem = findSystemById(destinationSystemId);
  const departureDate = campaign.currentDate.toISOString();
  const emptyProgress = buildProgressSummary([]);
  if (!destinationSystem) {
    return blockedPreview({
      campaign,
      fromSystem: fallbackFrom,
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
      fromSystem: fallbackFrom,
      destinationSystem,
      rules,
      generatedAt,
      departureDate,
      reason: `${destinationSystem.name} is already the campaign location.`,
      code: 'destination-current-system',
      progressSummary: emptyProgress,
    });
  }

  const distanceLy = distanceBetweenSystems(fallbackFrom, destinationSystem);
  const { jumpCount, elapsedDays } = tripLength(distanceLy, rules);
  const routeLegs = buildStarmapRouteLegs({
    fromSystem: fallbackFrom,
    destinationSystem,
    jumpCount,
    distanceLy,
    rules,
  });
  const arrivalDate = addCampaignDays(
    campaign.currentDate,
    elapsedDays,
  ).toISOString();
  const employerShare = transportShareTo(campaign, destinationSystem.id);
  const travelFees = calculateTravelFee(distanceLy, jumpCount, rules).multiply(
    1 - employerShare,
  );
  const projectionBlockedReasons: string[] = [];
  if (jumpCount > rules.maxJumpsPerTravelOrder) {
    projectionBlockedReasons.push(
      `Route requires ${jumpCount} jumps, above the ${rules.maxJumpsPerTravelOrder}-jump travel-order limit.`,
    );
  }

  if (projectionBlockedReasons.length > 0) {
    return {
      status: 'blocked',
      reasons: projectionBlockedReasons,
      rules,
      fromSystem: fallbackFrom,
      destinationSystem,
      routeLegs: routeLegs.map((leg) => ({
        ...leg,
        status: 'illegal',
        reasons: [...leg.reasons, ...projectionBlockedReasons],
      })),
      distanceLy,
      jumpCount,
      elapsedDays,
      departureDate,
      arrivalDate,
      travelFees,
      employerShare,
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
    fromSystem: fallbackFrom,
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
    fromSystem: fallbackFrom,
    destinationSystem,
    routeLegs,
    distanceLy,
    jumpCount,
    elapsedDays,
    departureDate,
    arrivalDate,
    travelFees,
    employerShare,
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
 * and the destination set, the date unchanged. The caller advances the days.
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
    finances: {
      ...campaign.finances,
      transactions: [
        ...campaign.finances.transactions,
        {
          id: `tx-travel-${campaign.id}-${generatedAt}-${destinationSystem.id}`,
          type: TransactionType.Overhead,
          amount: travelFees,
          date: campaign.currentDate,
          description: `Travel fee from ${fromSystem.name} to ${destinationSystem.name} (${preview.jumpCount} jumps, ${formatLy(preview.distanceLy)} LY)`,
        },
      ],
      balance: campaign.finances.balance.subtract(travelFees),
    },
    updatedAt: generatedAt,
  };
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
        resolveSystemId(mission.systemId) === destinationSystem.id &&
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
  return {
    repairProgressEvents: events.filter(
      (event) => event.type === 'repair_progress',
    ).length,
    repairCompletedEvents: events.filter(
      (event) => event.type === 'repair_completed',
    ).length,
    repairBlockedEvents: events.filter(
      (event) => event.type === 'repair_blocked',
    ).length,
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
    routeLegs: [],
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
