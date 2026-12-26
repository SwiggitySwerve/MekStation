/**
 * Display-row adapter for campaign activity.
 *
 * Authoritative entries carry `ordinal` and `occurredAt` and have no
 * `id` or `payload`. The card and log table already key and filter on
 * `{ id, campaignDay, category, message }`. Mapping here — not in the
 * components — keeps both surfaces on one shape and stops anyone from
 * reading a payload the journal row does not have.
 *
 * `ordinal` becomes `id` because it is already this viewer's gapless
 * position. Using the journal sequence instead would reintroduce the
 * concealment side-channel the projection exists to close.
 */

import type { ICampaignActivityEntry } from '@/lib/campaign/activity/campaignActivityProjection';
import type { CampaignActivityFeedState } from '@/lib/campaign/hooks/useCampaignActivityFeed';
import type {
  ActivityLogCategory,
  IActivityLogEntry,
} from '@/types/campaign/ActivityLog';

import {
  addCampaignDays,
  formatCampaignDate,
} from '@/lib/campaign/campaignCalendar';
import { formatScenarioType } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { ACTIVITY_LOG_CATEGORIES } from '@/types/campaign/ActivityLog';

export interface ICampaignActivityDisplayRow {
  readonly id: string;
  readonly campaignDay: number;
  /** The campaign date to show; missing where only the day's number is known. */
  readonly date?: string;
  readonly category: ActivityLogCategory;
  readonly message: string;
}

/**
 * The date of an entry, as an ISO day. One saved without it counts from the
 * campaign's first day, and can be a day late: a finished day was counted as
 * the next one.
 */
export function activityDateOf(
  entry: { readonly campaignDate?: string; readonly campaignDay: number },
  start?: Date,
): string | undefined {
  return (
    entry.campaignDate ??
    (start &&
      addCampaignDays(start, entry.campaignDay).toISOString().slice(0, 10))
  );
}

/**
 * The campaign and unit in the id of a line about repairs that wait for parts
 * (`dayEventActivity.ts`). Before 25 December 2026 the unit stood in a sentence.
 */
const WAITING_UNIT =
  /^(.+)-standing-repair_blocked-(?:Repair blocked for )?(.+?)(?:: missing parts)?-\d+$/;

/**
 * The entries, oldest first, with one line about the waiting repairs of each
 * unit: the latest. Saves from before 25 December 2026 can hold one for each
 * repair. The save itself is left as it is.
 */
export function withLatestWaitingRepairs(
  entries: readonly IActivityLogEntry[],
): readonly IActivityLogEntry[] {
  const latest = new Map<string, IActivityLogEntry>();
  const unitOf = ({ id }: IActivityLogEntry) =>
    WAITING_UNIT.exec(id)?.slice(1).join();
  for (const entry of entries) {
    const unit = unitOf(entry);
    if (unit) latest.set(unit, entry);
  }
  return entries.filter((entry) => {
    const unit = unitOf(entry);
    return !unit || latest.get(unit) === entry;
  });
}

/** The date as a row's field, or nothing. */
function shownDate(
  entry: Parameters<typeof activityDateOf>[0],
  start?: Date,
): Pick<ICampaignActivityDisplayRow, 'date'> {
  const day = activityDateOf(entry, start);
  return day ? { date: formatCampaignDate(new Date(day)) } : {};
}

/** The categories to choose from: the game master's only when a row has it. */
export function activityCategoriesFor(
  rows: readonly ICampaignActivityDisplayRow[],
): readonly ActivityLogCategory[] {
  return ACTIVITY_LOG_CATEGORIES.filter(
    (category) =>
      category !== 'game-master' ||
      rows.some((row) => row.category === category),
  );
}

export interface ICampaignActivityFeedNotice {
  readonly testid: string;
  readonly message: string;
  /** A refresh warning accompanies previously loaded authoritative rows. */
  readonly keepsEntries?: true;
}

const SHARED_ACTIVITY_LOG_LOADING_MESSAGE = 'Loading the shared campaign log.';

export const SHARED_ACTIVITY_LOG_EMPTY_MESSAGE =
  'The shared log has nothing yet.';

const SHARED_ACTIVITY_LOG_ERROR_FALLBACK =
  'The shared campaign log could not be loaded.';

/** The message without the ids and code words older entries were saved with. */
function plainMessage(message: string): string {
  return message
    .replace(/^Launchable encounter created for .*$/, 'Battle ready to launch')
    .replace(/^Removed participant pid_\S+/, 'Removed participant Player')
    .replace(
      /^(Scenario generated for .*: )([a-z_]+)$/,
      (_, start: string, type: string) => start + formatScenarioType(type),
    );
}

/** Authoritative journal row → the fields the surfaces render. */
export function toCampaignActivityDisplayRow(
  entry: ICampaignActivityEntry,
  start?: Date,
): ICampaignActivityDisplayRow {
  return {
    id: String(entry.ordinal),
    campaignDay: entry.campaignDay,
    ...shownDate(entry, start),
    category: entry.category,
    message: plainMessage(entry.message),
  };
}

/** Solo FIFO row → the same fields, dropping timestamp and payload. */
function toLocalActivityDisplayRow(
  entry: IActivityLogEntry,
  start?: Date,
): ICampaignActivityDisplayRow {
  return {
    id: entry.id,
    campaignDay: entry.campaignDay,
    ...shownDate(entry, start),
    category: entry.category,
    message: plainMessage(entry.message),
  };
}

/**
 * Preserve caller order. The projection already chose the sequence;
 * sorting here by day or message would silently rewrite history.
 */
export function toCampaignActivityDisplayRows(
  entries: readonly ICampaignActivityEntry[],
  start?: Date,
): readonly ICampaignActivityDisplayRow[] {
  return entries.map((entry) => toCampaignActivityDisplayRow(entry, start));
}

function toLocalActivityDisplayRows(
  entries: readonly IActivityLogEntry[],
  start?: Date,
): readonly ICampaignActivityDisplayRow[] {
  return entries.map((entry) => toLocalActivityDisplayRow(entry, start));
}

const RESULT = /^Contract "(.*)" fulfilled \(([A-Za-z ]+)\)$/;
const PAYMENT = /^Contract "(.*)" final payment: (.+)$/;

/**
 * The end of a contract is stored as its result and its final payment. Shown,
 * they are one row, where the first of them stands.
 */
function joinContractEnds(
  rows: readonly ICampaignActivityDisplayRow[],
): readonly ICampaignActivityDisplayRow[] {
  const joined: ICampaignActivityDisplayRow[] = [];
  for (const row of rows) {
    const { campaignDay, message } = row;
    const result = RESULT.exec(message);
    const payment = PAYMENT.exec(message);
    const name = (result ?? payment)?.[1];
    const other = result ? PAYMENT : RESULT;
    const at =
      name === undefined
        ? -1
        : joined.findIndex(
            (before) =>
              before.campaignDay === campaignDay &&
              other.exec(before.message)?.[1] === name,
          );
    if (at < 0) {
      joined.push(row);
      continue;
    }
    const first = joined[at];
    const verdict = (result ?? RESULT.exec(first.message))?.[2];
    const paid = (payment ?? PAYMENT.exec(first.message))?.[2];
    joined[at] = {
      ...first,
      message: `Contract "${name}" closed (${verdict}); paid ${paid}`,
    };
  }
  return joined;
}

/**
 * Ready rows and same-viewer history retained after a refresh error.
 * Loading, forbidden, and needs-identity never expose previous rows.
 */
export function displayRowsFromCampaignActivityFeed(
  feed: CampaignActivityFeedState,
  /** The campaign's first day, from which a day's number tells its date. */
  start?: Date,
): readonly ICampaignActivityDisplayRow[] {
  if (feed.source === 'local') {
    return joinContractEnds(
      toLocalActivityDisplayRows(withLatestWaitingRepairs(feed.entries), start),
    );
  }
  if (
    feed.source === 'authoritative' &&
    (feed.status === 'ready' || feed.status === 'error')
  ) {
    return joinContractEnds(toCampaignActivityDisplayRows(feed.entries, start));
  }
  return [];
}

function nonBlank(value: string | undefined, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

/**
 * Status copy the card and log table share. Forbidden keeps the server
 * string so a 403 cannot collapse into the empty-ready sentence.
 */
export function campaignActivityFeedNotice(
  feed: CampaignActivityFeedState,
): ICampaignActivityFeedNotice | null {
  if (feed.source === 'needs-identity') {
    return {
      testid: 'activity-log-needs-identity',
      message: feed.message,
    };
  }
  if (feed.source !== 'authoritative') return null;
  if (feed.status === 'loading') {
    return {
      testid: 'activity-log-loading',
      message: SHARED_ACTIVITY_LOG_LOADING_MESSAGE,
    };
  }
  if (feed.status === 'forbidden') {
    return {
      testid: 'activity-log-forbidden',
      message: nonBlank(feed.message, 'forbidden'),
    };
  }
  if (feed.status === 'error') {
    if (feed.entries.length > 0) {
      return {
        testid: 'activity-log-error',
        message: `The shared campaign log could not be refreshed. Showing previously loaded entries.${feed.message ? ` ${feed.message}` : ''}`,
        keepsEntries: true,
      };
    }
    return {
      testid: 'activity-log-error',
      message: nonBlank(feed.message, SHARED_ACTIVITY_LOG_ERROR_FALLBACK),
    };
  }
  if (feed.status === 'ready' && feed.entries.length === 0) {
    return {
      testid: 'activity-log-empty',
      message: SHARED_ACTIVITY_LOG_EMPTY_MESSAGE,
    };
  }
  return null;
}
