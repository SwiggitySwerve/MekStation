/**
 * Presentational panels split from `NetworkedGameSurface`: the command
 * result feed and the selection summary render read-only session facts
 * and change for display reasons, not for the surface's wiring reasons
 * (the split also keeps the surface inside the modularity budget).
 */

import React from 'react';

import type { ICommandAuthorityProjection } from '@/types/command-screen';
import type {
  CommandCommitStatus,
  CommandScreenViewerRole,
  IPlayerCommandResult,
} from '@/types/command-screen/CommandScreenTypes';

import { LogRow } from '@/components/ui/Log';
import { KindSign, type LogKind } from '@/components/ui/LogKind';
import { COMMAND_PATH_LABELS } from '@/lib/command-screen/commandAuthorityProjection';
import { GamePhase } from '@/types/gameplay/GameSessionInterfaces';

import styles from './NetworkedGameSurface.module.css';

/** Older results stay in the match log; the live feed shows only the latest. */
export const MAX_VISIBLE_COMMAND_RESULTS = 5;

const RESULT_STATUS_SIGNS: Readonly<
  Record<CommandCommitStatus, { kind: LogKind; word: string }>
> = {
  committed: { kind: 'passed', word: 'Applied' },
  rejected: { kind: 'failed', word: 'Rejected' },
  drift: { kind: 'timeUp', word: 'Out of date' },
  'manual-required': { kind: 'byHand', word: 'Needs manual resolution' },
};

/** A command's outcome as its icon; an unknown status shows as it is. */
function StatusSign({
  status,
}: {
  readonly status: CommandCommitStatus;
}): React.ReactElement {
  if (!Object.hasOwn(RESULT_STATUS_SIGNS, status)) return <>{status}</>;
  return <KindSign {...RESULT_STATUS_SIGNS[status]} />;
}

export function NetworkedCommandResultFeed({
  results,
}: {
  readonly results: readonly {
    readonly publicSummary: string;
    readonly result: IPlayerCommandResult;
  }[];
}): React.ReactElement | null {
  if (results.length === 0) return null;
  const hiddenCount = Math.max(0, results.length - MAX_VISIBLE_COMMAND_RESULTS);
  const visible = results.slice(hiddenCount);
  return (
    <div className="border-border-theme bg-surface-deep/50 text-text-theme-primary rounded-lg border p-2 text-xs">
      <ul
        data-testid="network-command-result-feed"
        aria-label="Command results"
      >
        {visible.map((entry, index) => (
          <li
            key={`${entry.result.commandId}-${entry.result.previewId ?? hiddenCount + index}`}
            data-testid="network-command-result-entry"
            data-status={entry.result.status}
          >
            <LogRow
              text={entry.publicSummary}
              result={<StatusSign status={entry.result.status} />}
            />
          </li>
        ))}
      </ul>
      {hiddenCount > 0 && (
        <p
          data-testid="network-command-result-overflow"
          className="text-text-theme-muted mt-1 px-1"
        >
          {hiddenCount} earlier {hiddenCount === 1 ? 'result' : 'results'} not
          shown
        </p>
      )}
    </div>
  );
}

// =============================================================================
// Selection summary
// =============================================================================

interface ISelectionSummaryProps {
  readonly selectedUnitId: string | null;
  readonly targetUnitId: string | null;
  readonly phase: GamePhase;
}

/**
 * Small read-out of the current map selection so the player can see
 * what their next intent will act on. Purely informational.
 */
export function SelectionSummary({
  selectedUnitId,
  targetUnitId,
  phase,
}: ISelectionSummaryProps): React.ReactElement {
  const isAttackPhase =
    phase === GamePhase.WeaponAttack || phase === GamePhase.PhysicalAttack;
  return (
    <div
      data-testid="selection-summary"
      className="text-text-theme-secondary shrink-0 text-right text-xs"
    >
      <p>
        Unit:{' '}
        <span className="text-text-theme-primary font-mono">
          {selectedUnitId ?? '—'}
        </span>
      </p>
      {isAttackPhase && (
        <p>
          Target:{' '}
          <span className="text-text-theme-primary font-mono">
            {targetUnitId ?? '—'}
          </span>
        </p>
      )}
    </div>
  );
}

const VIEWER_ROLE_LABELS: Readonly<Record<CommandScreenViewerRole, string>> = {
  'solo-player': 'Solo player',
  'owner-gm': 'Owner GM',
  'host-gm': 'Host',
  'guest-player': 'Guest player',
  spectator: 'Spectator',
};

/**
 * Role and command path in plain language. The raw contract tokens stay on
 * `data-*` attributes for tests and diagnostics, never as visible copy.
 */
export function NetworkedAuthorityStrip({
  projection,
  completed = false,
}: {
  readonly projection: ICommandAuthorityProjection;
  readonly completed?: boolean;
}): React.ReactElement {
  return (
    <div
      data-testid="network-command-authority-projection"
      data-viewer-role={projection.viewerRole}
      data-command-path={projection.commandPath}
      role="group"
      aria-label="Command authority"
      className="text-text-theme-secondary flex flex-wrap items-center gap-x-3 gap-y-1 text-xs max-sm:!border-b-0 max-sm:!pb-0"
    >
      <span
        data-testid="network-command-authority-role"
        className="text-text-theme-primary font-medium"
      >
        {VIEWER_ROLE_LABELS[projection.viewerRole] ?? 'Player'}
      </span>
      {completed ? (
        <span>Battle complete</span>
      ) : (
        <>
          <span
            data-testid="network-command-authority-summary"
            className="sr-only"
          >
            {projection.summary}
          </span>
          <span
            data-testid="network-command-authority-path"
            data-command-path={projection.commandPath}
          >
            {COMMAND_PATH_LABELS[projection.commandPath] ??
              'Orders unavailable'}
          </span>
        </>
      )}
      {projection.publicResultOnly && (
        <span
          data-testid="network-command-authority-public-only"
          className="rounded border border-emerald-700/70 bg-emerald-950/40 px-1.5 py-0.5 text-emerald-200"
        >
          Public results
        </span>
      )}
      {projection.canViewPrivateGmMetadata && (
        <span
          data-testid="network-command-authority-private"
          className="rounded border border-violet-700/70 bg-violet-950/40 px-1.5 py-0.5 text-violet-200"
        >
          GM-private
        </span>
      )}
    </div>
  );
}

/** Rewind opens a preview and correction has its own disclosure. Keep both
 * entry points available without opening a second menu. */
export function MatchGmTools({
  children,
}: React.PropsWithChildren): React.ReactElement {
  return (
    <fieldset
      className={`${styles.gmTools} max-sm:-mt-1.5 max-sm:!border-t-0 max-sm:!pt-0`}
    >
      <legend className="pr-2 text-sm font-medium text-violet-200 max-sm:leading-4">
        GM Tools
      </legend>
      {children}
    </fieldset>
  );
}
