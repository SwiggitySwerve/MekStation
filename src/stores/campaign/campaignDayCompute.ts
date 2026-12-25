/**
 * Campaign days computed through the day pipeline, not yet written to the
 * campaign store: campaignDayCommit installs and saves them.
 */

import type { ICampaignWithBattleState } from '@/lib/campaign/processors/postBattleProcessor';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '@/types/combat/CombatOutcome';

import { battleNews } from '@/lib/campaign/battleNews';
import {
  appendDailyBattleAuditEntry,
  buildDailyBattleAuditEntry,
} from '@/lib/campaign/dailyBattleAuditBuilder';
import { convertToLegacyDayReport } from '@/lib/campaign/dayAdvancement';
import {
  describeDayProcessorFailure,
  getDayPipeline,
  type IDayEvent,
} from '@/lib/campaign/dayPipeline';
import { DayReport } from '@/lib/campaign/dayReportTypes';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { ICampaign } from '@/types/campaign/Campaign';

import type { IDayAdvanceSnapshot } from './dayAdvanceSnapshot';
import type { CampaignGet } from './useCampaignStore.types';

import { campaignDayStores } from './campaignDayStores';
import {
  captureDayAdvanceSnapshot,
  recordPipelineWrites,
  rollbackLastDay,
} from './dayAdvanceSnapshot';
import {
  snapshotRosterPilots,
  withBattleQueueAttached,
} from './useCampaignStore.persistence';

/** The days one commit advances: a single day, or a whole journey. */
export interface ICampaignAdvance {
  readonly days: number;
  /** What a toast calls it when it is not saved. */
  readonly name: string;
  /** Where the company goes when the days are a journey. */
  readonly travelToSystemId?: string;
  /** Applied to the campaign before its first day (a travel fee). */
  readonly depart?: (campaign: ICampaign) => ICampaign;
  /**
   * The computed days as they go in the stores, before any does; a throw
   * refuses the advance. `snapshot` holds the roster before and after them.
   */
  readonly settle?: (
    days: readonly IComputedDay[],
    snapshot: IDayAdvanceSnapshot,
  ) => readonly IComputedDay[];
  /** Runs once the days are in the stores, before the save. */
  readonly arrive?: (days: readonly IComputedDay[]) => void;
  /** Set when the days may be fewer than `days`: those before a stop count. */
  readonly run?: IDayRun;
}

/** Days asked for together (startDayRun), saved in one step or a few. */
export interface IDayRun {
  /**
   * Whether the step must be saved with `day` as its last. `stepStart` is the
   * campaign its first day started from.
   */
  readonly endsStep: (day: IComputedDay, stepStart: ICampaign) => boolean;
  /** Why the day after the step could not be computed, if it could not. */
  failure?: unknown;
  /** Gets one report per day once the step is saved. */
  readonly saved: (reports: readonly DayReport[]) => void;
  /** One report per saved day. */
  readonly reports: readonly DayReport[];
  /**
   * Asked after a step was saved, when days are left: whether the run goes on.
   * If not, the player is told why, once.
   */
  readonly mayGoOn: () => boolean;
}

export const ONE_DAY: ICampaignAdvance = { days: 1, name: 'day advance' };

/** A day the pipeline ran, not yet written to the campaign store. */
export interface IComputedDay {
  /** The battle queue the day started from. */
  readonly queuedOutcomes: readonly ICombatOutcome[];
  readonly report: DayReport;
  /** The day's campaign, with its battle audit entry. */
  readonly campaign: ICampaign;
  readonly events: readonly IDayEvent[];
  readonly pendingBattleOutcomes: ICombatOutcome[];
  readonly processedBattleIds: string[];
  readonly outcomeApplyErrors: Record<string, string>;
  /** Outcome-apply errors that are new this day; toasted once it is saved. */
  readonly outcomeErrorToasts: readonly string[];
  readonly dayNumber?: number;
}

function collectOutcomeErrors(
  events: readonly { readonly type: string; readonly data?: unknown }[],
  previousErrors: Record<string, string>,
  queuedOutcomes: readonly ICombatOutcome[],
): Record<string, string> {
  const stillQueued = new Set(queuedOutcomes.map((outcome) => outcome.matchId));
  const nextErrors: Record<string, string> = {};
  for (const event of events) {
    if (event.type !== 'post_battle_apply_failed') continue;
    const data = event.data as { matchId?: unknown; error?: unknown };
    if (typeof data.matchId === 'string' && typeof data.error === 'string') {
      nextErrors[data.matchId] = data.error;
    }
  }
  for (const [matchId, message] of Object.entries(previousErrors)) {
    if (stillQueued.has(matchId) && !(matchId in nextErrors)) {
      nextErrors[matchId] = message;
    }
  }
  return nextErrors;
}

function collectAppliedOutcomesForAudit(
  queuedBeforeDay: readonly ICombatOutcome[],
  recentlyApplied: readonly ICombatOutcome[],
  events: readonly { readonly type: string; readonly data?: unknown }[],
): readonly ICombatOutcome[] {
  const appliedIds: string[] = [];
  for (const event of events) {
    if (event.type !== 'post_battle_applied') continue;
    const matchId = (event.data as { matchId?: unknown } | undefined)?.matchId;
    if (typeof matchId === 'string') {
      appliedIds.push(matchId);
    }
  }

  if (appliedIds.length === 0) {
    return [];
  }

  const byMatchId = new Map<string, ICombatOutcome>();
  for (const outcome of [...queuedBeforeDay, ...recentlyApplied]) {
    byMatchId.set(outcome.matchId, outcome);
  }

  return appliedIds
    .map((matchId) => byMatchId.get(matchId))
    .filter((outcome): outcome is ICombatOutcome => Boolean(outcome));
}

/** What a day starts from: the state the day before it left. */
type IDayStart = Pick<
  IComputedDay,
  | 'campaign'
  | 'pendingBattleOutcomes'
  | 'processedBattleIds'
  | 'outcomeApplyErrors'
>;

/**
 * Run the days of `advance` in turn, each from what the day before it left,
 * starting from the departed `campaign` and the store's battle queue. Writes
 * nothing to the campaign store. Throws when a day processor threw or the
 * advance refuses its days (`settle`). A run keeps the days before one that
 * threw, takes that one's writes back and notes why.
 */
export function computeDays(
  get: CampaignGet,
  campaign: ICampaign,
  snapshot: IDayAdvanceSnapshot,
  advance: ICampaignAdvance,
): readonly IComputedDay[] {
  registerBuiltinProcessors(campaignDayStores);
  const { pendingBattleOutcomes, processedBattleIds, outcomeApplyErrors } =
    get();
  let start: IDayStart = {
    campaign: advance.depart?.(campaign) ?? campaign,
    pendingBattleOutcomes,
    processedBattleIds,
    outcomeApplyErrors,
  };
  const { run } = advance;
  if (run) run.failure = undefined;
  const stepStart = start.campaign;
  const days: IComputedDay[] = [];
  while (days.length < advance.days) {
    const dayStart = captureDayAdvanceSnapshot(get, start.campaign);
    let day: IComputedDay;
    try {
      day = computeDay(start, snapshot);
    } catch (error) {
      if (!run || days.length === 0) throw error;
      run.failure = error;
      rollbackLastDay(snapshot, dayStart, start.campaign.missions);
      break;
    }
    days.push(day);
    start = day;
    if (days.length < advance.days && run?.endsStep(day, stepStart)) break;
  }
  return advance.settle?.(days, snapshot) ?? days;
}

/**
 * Run the day pipeline once from `start`. The processors' own roster and
 * vault writes are noted on `snapshot` so a rollback takes them back.
 */
function computeDay(
  start: IDayStart,
  snapshot: IDayAdvanceSnapshot,
): IComputedDay {
  const { campaign, pendingBattleOutcomes, processedBattleIds } = start;
  const campaignWithOutcomes = withBattleQueueAttached(
    campaign,
    pendingBattleOutcomes,
    processedBattleIds,
  );
  const beforeRosterPilots = snapshotRosterPilots();
  const pipelineResult = getDayPipeline().processDay(campaignWithOutcomes);
  if (pipelineResult.failure) {
    // The processors that ran before the failure may have written the roster
    // or the vault; note it so the rollback takes those writes back.
    recordPipelineWrites(snapshot, new Map());
    throw new Error(describeDayProcessorFailure(pipelineResult.failure));
  }
  const dayReport = convertToLegacyDayReport(pipelineResult);
  const news = [
    ...battleNews(
      pipelineResult.campaign,
      pipelineResult.date,
      campaignDayStores.roster.getState().units,
    ),
    ...(dayReport.news ?? []),
  ];
  const report = { ...dayReport, ...(news.length > 0 && { news }) };
  recordPipelineWrites(snapshot, report.campaign.missions);
  const postPipeline = report.campaign as ICampaign & {
    readonly pendingBattleOutcomes?: readonly ICombatOutcome[];
    readonly processedBattleIds?: readonly string[];
    readonly recentlyAppliedOutcomes?: readonly IAppliedCombatOutcome[];
    readonly dayNumber?: number;
  };
  const auditEntry = buildDailyBattleAuditEntry({
    before: campaignWithOutcomes as ICampaignWithBattleState,
    after: report.campaign as ICampaignWithBattleState,
    beforeRoster: beforeRosterPilots,
    afterRoster: snapshotRosterPilots(),
    appliedOutcomes: collectAppliedOutcomesForAudit(
      campaignWithOutcomes.pendingBattleOutcomes ?? [],
      postPipeline.recentlyAppliedOutcomes ?? [],
      pipelineResult.events,
    ),
    events: pipelineResult.events,
    date: pipelineResult.date,
  });
  const pendingOutcomes = [...(postPipeline.pendingBattleOutcomes ?? [])];
  const previousErrors = start.outcomeApplyErrors;
  const outcomeApplyErrors = collectOutcomeErrors(
    pipelineResult.events,
    previousErrors,
    pendingOutcomes,
  );
  return {
    queuedOutcomes: pendingBattleOutcomes,
    report,
    campaign: appendDailyBattleAuditEntry(report.campaign, auditEntry),
    events: pipelineResult.events,
    pendingBattleOutcomes: pendingOutcomes,
    processedBattleIds: [
      ...(postPipeline.processedBattleIds ?? processedBattleIds),
    ],
    outcomeApplyErrors,
    outcomeErrorToasts: Object.entries(outcomeApplyErrors)
      .filter(([matchId, error]) => error !== previousErrors[matchId])
      .map(([matchId, error]) => `Battle ${matchId}: ${error}`),
    dayNumber: postPipeline.dayNumber,
  };
}
