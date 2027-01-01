import {
  ACTIVITY_LOG_MAX_ENTRIES,
  activityBelongsTo,
  isActivityLogEntry,
  type IActivityLogEntry,
} from '@/types/campaign/ActivityLog';

/** The entry of a loan, whichever save stored it. */
export const loanEntryId = (loanId: string): string => `act-${loanId}`;

/** A repeated entry moves to the end of its campaign's shared log. */
export function appendActivity(
  log: readonly IActivityLogEntry[],
  entry: IActivityLogEntry,
  campaignId = entry.campaignId,
): IActivityLogEntry[] {
  return [
    ...log.filter(
      (e) => e.id !== entry.id || !activityBelongsTo(e, campaignId),
    ),
    entry,
  ].slice(-ACTIVITY_LOG_MAX_ENTRIES);
}

/**
 * Carry only this window's changes onto the latest browser log. Unchanged
 * entries retain their object identity in the store, even after hydration.
 * Replaying the whole stale list would revive deleted or expired entries.
 */
function activityForWrite(
  previous: readonly IActivityLogEntry[],
  local: IActivityLogEntry[],
  latest: IActivityLogEntry[],
): IActivityLogEntry[] {
  if (local === previous) return latest;
  const known = new Set(previous);
  const kept = new Set(local);
  // A correction may remove entries. Leave another window's replacements
  // alone, even if they reuse the same ID.
  const removed = new Set(
    previous
      .filter((entry) => !kept.has(entry))
      .map((entry) => JSON.stringify(entry)),
  );
  let result = removed.size
    ? latest.filter((entry) => !removed.has(JSON.stringify(entry)))
    : latest;
  for (const entry of local)
    if (!known.has(entry)) result = appendActivity(result, entry);
  return result;
}

export interface IPersistedActivity {
  readonly activityLog?: IActivityLogEntry[];
}

interface IActivityWriter<S> {
  read(state: S | undefined): void;
  prepare(local: S, readOther?: () => unknown): S;
  written(local: S, stored: S): void;
}

function currentLog(read: () => unknown): IActivityLogEntry[] | null {
  const list = read();
  return Array.isArray(list) ? list.filter(isActivityLogEntry) : null;
}

/** Activity that did not fit also belongs in a copy restored before the next store write. */
let pendingActivity: {
  readonly previous: IActivityLogEntry[];
  readonly local: IActivityLogEntry[];
} | null = null;

function includePendingActivity(latest: IActivityLogEntry[] | null) {
  if (!pendingActivity) return latest;
  const { previous, local } = pendingActivity;
  return latest ? activityForWrite(previous, local, latest) : local;
}

/**
 * Keep the local and stored lists from the last successful write. A full
 * store must leave its entries available to the next write, including a
 * direct restore of a copy put aside. Only a foreign writer needs a read.
 */
export function createActivityWriter<
  S extends IPersistedActivity,
>(): IActivityWriter<S> {
  let last: { local: S; stored: S } | null = null;

  return {
    read(state) {
      pendingActivity = null;
      last =
        state && Array.isArray(state.activityLog)
          ? { local: state, stored: state }
          : null;
    },
    prepare(local, readOther) {
      pendingActivity = null;
      if (!local.activityLog) return local;
      if (!readOther && local === last?.local) return last.stored;
      const previous = last?.local.activityLog;
      if (previous !== local.activityLog)
        pendingActivity = {
          previous: previous ?? [],
          local: local.activityLog,
        };
      const latest = readOther
        ? currentLog(readOther)
        : last?.stored.activityLog;
      if (!latest || latest === previous) return local;
      return { ...local, activityLog: includePendingActivity(latest) };
    },
    written(local, stored) {
      pendingActivity = null;
      last = { local, stored };
    },
  };
}

/** Keep changes or removals since this copy was put aside. */
export function restoreActivity(
  id: string,
  campaign: string,
  read: () => unknown,
): string | null {
  try {
    const copy = JSON.parse(campaign) as {
      state?: { campaign?: { id?: string } };
    };
    if (copy?.state?.campaign?.id !== id) return null;
    const activityLog = includePendingActivity(currentLog(read));
    return activityLog
      ? JSON.stringify({ ...copy, state: { ...copy.state, activityLog } })
      : campaign;
  } catch {
    // An unreadable copy must not replace the open campaign or its log.
    return null;
  }
}
