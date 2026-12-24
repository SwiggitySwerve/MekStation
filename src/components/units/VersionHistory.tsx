/**
 * The "Version History" card of a saved design: newest first, with View,
 * Compare and Restore on every version but the current one.
 */
import Link from 'next/link';
import { useState } from 'react';

import type { IVersionMetadata } from '@/types/persistence/UnitPersistence';

import { Badge, Button, Card, CardSection } from '@/components/ui';

import type { VersionLoad } from './useVersionHistory';

const SHOWN_AT_FIRST = 10;

const linkClasses =
  'border-border-theme text-text-theme-primary hover:border-accent focus-visible:ring-accent inline-flex min-h-11 items-center justify-center rounded-lg border px-3 text-sm font-medium focus-visible:ring-2';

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
    <li
      aria-label={`Version ${version}`}
      className={`flex min-w-0 flex-col gap-2 rounded-lg border p-3 [overflow-wrap:anywhere] ${
        current
          ? 'border-emerald-500/70 bg-emerald-600/10'
          : viewing
            ? 'border-amber-500/70 bg-amber-500/10'
            : 'border-border-theme-subtle'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-text-theme-primary font-semibold">
          Version {version}
        </span>
        {current && (
          <Badge variant="success" size="lg" className="font-bold">
            Current
          </Badge>
        )}
        {viewing && (
          <Badge variant="amber" size="lg" className="font-bold">
            Viewing
          </Badge>
        )}
        <span className="text-text-theme-secondary text-sm">
          {new Date(savedAt).toLocaleString()}
        </span>
      </div>
      {revertSource !== null && (
        <p className="text-sm text-cyan-400">
          Restored From Version {revertSource}
        </p>
      )}
      {notes && <p className="text-text-theme-secondary text-sm">{notes}</p>}
      {!current && (
        <div className="flex flex-wrap gap-2">
          {!viewing && (
            <Link
              href={props.viewHref(version)}
              prefetch={false}
              aria-label={`View Version ${version}`}
              className={linkClasses}
            >
              View
            </Link>
          )}
          <Link
            href={props.compareHref(version)}
            prefetch={false}
            aria-label={`Compare With Current, Version ${version}`}
            className={linkClasses}
          >
            Compare With Current
          </Link>
          {props.canRestore && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-label={`Restore Version ${version}`}
              onClick={() => props.onRestore(version)}
            >
              Restore
            </Button>
          )}
        </div>
      )}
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
        <ul className="flex flex-col gap-2">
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
            aria-label="Retry Version History"
            onClick={onRetry}
          >
            Retry
          </Button>
        </div>
      )}
      {history.status === 'ready' && (
        <VersionList {...props} versions={history.value} />
      )}
    </Card>
  );
}
