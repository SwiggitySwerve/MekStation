/**
 * Says which saved version the page is showing instead of the current one, or
 * why it cannot show it, and always offers the way back.
 */
import Link from 'next/link';

import { Button } from '@/components/ui';

import type { IVersionedDesign, IViewedVersion } from './useVersionHistory';

/** What the last restore did; nothing before one. */
export function VersionHistoryOutcome({
  message,
}: {
  readonly message: string | null;
}): React.ReactElement | null {
  if (!message) return null;
  return (
    <p
      role="status"
      className="rounded-box mb-6 border-2 border-emerald-500/70 bg-emerald-600/10 p-4 font-semibold text-emerald-400"
    >
      {message}
    </p>
  );
}

export interface IVersionHistoryViewNoticeProps {
  /** The version the link asked for, as written in it. */
  readonly requested: string;
  readonly viewed: Pick<
    IViewedVersion<IVersionedDesign>,
    'status' | 'oldVersion' | 'retry'
  >;
  readonly currentVersion: number;
  readonly currentHref: string;
  /** Absent for view-only designs. */
  readonly onRestore?: (version: number) => void;
}

export function VersionHistoryViewNotice({
  requested,
  viewed,
  currentVersion,
  currentHref,
  onRestore,
}: IVersionHistoryViewNoticeProps): React.ReactElement {
  const { status, oldVersion, retry } = viewed;
  const message = {
    loading: `Loading version ${requested}…`,
    error: `Could not load version ${requested}.`,
    missing: `Version "${requested}" is not in this design's history.`,
    ready: `You are viewing version ${requested}. The current version is ${currentVersion}.`,
  }[status];
  return (
    <div
      data-testid="version-view-notice"
      className="rounded-box mb-6 flex flex-col gap-3 border-2 border-amber-500/70 bg-amber-500/10 p-4 [overflow-wrap:anywhere]"
    >
      <p role="status" className="text-text-theme-primary font-semibold">
        {message}
      </p>
      {status === 'ready' && (
        <p className="text-text-theme-secondary text-sm">
          Downloads, editing and battle eligibility are offered on the current
          version only.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link
          href={currentHref}
          prefetch={false}
          className="border-edge-press text-text-theme-primary hover:border-accent focus-visible:ring-accent rounded-control inline-flex min-h-11 items-center justify-center border px-3 text-sm font-normal focus-visible:ring-2"
        >
          Back To Current Version
        </Link>
        {status === 'ready' && oldVersion !== null && onRestore && (
          <Button
            type="button"
            variant="primary"
            onClick={() => onRestore(oldVersion)}
          >
            Restore This Version
          </Button>
        )}
        {status === 'error' && (
          <Button type="button" variant="secondary" onClick={retry}>
            Try Again
          </Button>
        )}
      </div>
    </div>
  );
}
