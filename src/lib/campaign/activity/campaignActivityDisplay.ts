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

import { formatScenarioType } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { ACTIVITY_LOG_CATEGORIES } from '@/types/campaign/ActivityLog';

export interface ICampaignActivityDisplayRow {
  readonly id: string;
  readonly campaignDay: number;
  readonly category: ActivityLogCategory;
  readonly message: string;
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

/** Authoritative journal row → the four fields the surfaces render. */
export function toCampaignActivityDisplayRow(
  entry: ICampaignActivityEntry,
): ICampaignActivityDisplayRow {
  return {
    id: String(entry.ordinal),
    campaignDay: entry.campaignDay,
    category: entry.category,
    message: plainMessage(entry.message),
  };
}

/** Solo FIFO row → the same four fields, dropping timestamp and payload. */
function toLocalActivityDisplayRow(
  entry: IActivityLogEntry,
): ICampaignActivityDisplayRow {
  return {
    id: entry.id,
    campaignDay: entry.campaignDay,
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
): readonly ICampaignActivityDisplayRow[] {
  return entries.map(toCampaignActivityDisplayRow);
}

function toLocalActivityDisplayRows(
  entries: readonly IActivityLogEntry[],
): readonly ICampaignActivityDisplayRow[] {
  return entries.map(toLocalActivityDisplayRow);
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
): readonly ICampaignActivityDisplayRow[] {
  if (feed.source === 'local') {
    return joinContractEnds(toLocalActivityDisplayRows(feed.entries));
  }
  if (
    feed.source === 'authoritative' &&
    (feed.status === 'ready' || feed.status === 'error')
  ) {
    return joinContractEnds(toCampaignActivityDisplayRows(feed.entries));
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
