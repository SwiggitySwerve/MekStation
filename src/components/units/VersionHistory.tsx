/**
 * The "Version History" card of a saved design: newest first, with View,
 * Compare and Restore on every version but the current one.
 */
import Link from 'next/link';
import { useState } from 'react';

import type { IVersionMetadata } from '@/types/persistence/UnitPersistence';

import { Button, Card, CardSection } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogRow, LogSign } from '@/components/ui/Log';

import type { VersionLoad } from './useVersionHistory';

const SHOWN_AT_FIRST = 10;

const actionClasses =
  'text-text-theme-secondary hover:text-accent hover:bg-surface-raised focus-visible:ring-accent inline-flex min-h-6! min-w-8 items-center justify-center rounded-control p-0! focus-visible:ring-2 pointer-coarse:min-h-11! pointer-coarse:min-w-11';

export interface IVersionHistoryProps {
  readonly history: VersionLoad<readonly IVersionMetadata[]>;
  readonly onRetry: () => void;
  readonly currentVersion: number;
  /** The older version the page is showing, if any. */
  readonly viewingVersion: number | null;
  readonly viewHref: (version: number) => string;
  readonly compareHref: (version: number) => string;
  /** False for view-only designs, which the server refuses to restore. */
  readonly canRestore: boolean;
  readonly onRestore: (version: number) => void;
}

/** True for the note the server writes on a restore given no note. */
export function isAutomaticRevertNote({
  notes,
  revertSource,
}: IVersionMetadata): boolean {
  return (
    revertSource !== null && notes === `Reverted from version ${revertSource}`
  );
}

function VersionRow({
  entry,
  ...props
}: IVersionHistoryProps & {
  readonly entry: IVersionMetadata;
}): React.ReactElement {
  const { version, savedAt, notes, revertSource } = entry;
  const current = version === props.currentVersion;
  const viewing = version === props.viewingVersion;
  return (
    <li aria-label={`Version ${version}`}>
      <LogRow
        icon="document"
        iconClassName={current ? 'text-emerald-400' : 'text-text-theme-muted'}
        current={viewing}
        className="[overflow-wrap:anywhere]"
        text={
          <>
            <span className="font-semibold">
              <span className="sr-only">Version </span>
              {version}
            </span>{' '}
            {current && (
              <span title="Current">
                <LogSign
                  icon="check-circle"
                  word="Current"
                  className="text-emerald-400"
                />
              </span>
            )}
            {viewing && (
              <span title="Viewing">
                <LogSign icon="eye" word="Viewing" className="text-amber-400" />
              </span>
            )}
            {revertSource !== null && (
              <span title={`Restored From Version ${revertSource}`}>
                <LogSign
                  icon="undo"
                  word="Restored From Version"
                  className="text-cyan-400"
                />{' '}
                {revertSource}
              </span>
            )}{' '}
            {!isAutomaticRevertNote(entry) && notes}
          </>
        }
        detail={
          <span className="text-text-theme-secondary">
            {new Date(savedAt).toLocaleString()}
          </span>
        }
        result={
          !current && (
            <span className="flex">
              {!viewing && (
                <Link
                  href={props.viewHref(version)}
                  prefetch={false}
                  aria-label={`View Version ${version}`}
                  title="View"
                  className={actionClasses}
                >
                  <AppIcon name="eye" />
                </Link>
              )}
              <Link
                href={props.compareHref(version)}
                prefetch={false}
                aria-label={`Compare With Current, Version ${version}`}
                title="Compare With Current"
                className={actionClasses}
              >
                <AppIcon name="compare" />
              </Link>
              {props.canRestore && (
                <button
                  type="button"
                  aria-label={`Restore Version ${version}`}
                  title="Restore"
                  className={actionClasses}
                  onClick={() => props.onRestore(version)}
                >
                  <AppIcon name="undo" />
                </button>
              )}
            </span>
          )
        }
      />
    </li>
  );
}

function VersionList(
  props: IVersionHistoryProps & {
    readonly versions: readonly IVersionMetadata[];
  },
): React.ReactElement {
  const { versions, canRestore } = props;
  const [showAll, setShowAll] = useState(false);
  const single = versions.length === 1;
  const oldest = versions[versions.length - 1]?.version ?? 1;
  return (
    <div className="flex flex-col gap-3">
      {single ? (
        <p className="text-text-theme-secondary text-sm">
          This design has only one saved version.
        </p>
      ) : (
        <ul>
          {(showAll ? versions : versions.slice(0, SHOWN_AT_FIRST)).map(
            (entry) => (
              <VersionRow key={entry.version} {...props} entry={entry} />
            ),
          )}
        </ul>
      )}
      {!showAll && versions.length > SHOWN_AT_FIRST && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={() => setShowAll(true)}
        >
          Show All
        </Button>
      )}
      {!single && !canRestore && (
        <p className="text-text-theme-secondary text-sm">
          This design is view-only, so its versions cannot be restored.
        </p>
      )}
      {oldest > 1 && (
        <p className="text-text-theme-secondary text-sm">
          Versions older than version {oldest} are no longer kept.
        </p>
      )}
    </div>
  );
}

export function VersionHistory(
  props: IVersionHistoryProps,
): React.ReactElement {
  const { history, onRetry } = props;
  return (
    <Card variant="dark" className="mt-6" data-testid="version-history">
      <CardSection title="Version History" className="mb-3" />
      {history.status === 'loading' && (
        <p className="text-text-theme-muted text-sm">
          Loading version history…
        </p>
      )}
      {history.status === 'error' && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="min-w-0 flex-1 text-sm text-red-400">
            Could not load the version history.
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Try Again: Version History"
            onClick={onRetry}
          >
            Try Again
          </Button>
        </div>
      )}
      {history.status === 'ready' && (
        <VersionList {...props} versions={history.value} />
      )}
    </Card>
  );
}
