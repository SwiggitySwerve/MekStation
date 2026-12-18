/**
 * Presentational panels split from `NetworkedGameSurface`: the command
 * result feed and the selection summary render read-only session facts
 * and change for display reasons, not for the surface's wiring reasons
 * (the split also keeps the surface inside the modularity budget).
 */

import React from 'react';

import type { ICommandAuthorityProjection } from '@/types/command-screen';
import type {
  CommandAuthorityPath,
  CommandCommitStatus,
  CommandScreenViewerRole,
  IPlayerCommandResult,
} from '@/types/command-screen/CommandScreenTypes';

import { GamePhase } from '@/types/gameplay/GameSessionInterfaces';

/** Older results stay in the match log; the live feed shows only the latest. */
export const MAX_VISIBLE_COMMAND_RESULTS = 5;

const RESULT_STATUS_LABELS: Readonly<Record<CommandCommitStatus, string>> = {
  committed: 'Applied',
  rejected: 'Rejected',
  drift: 'Out of date',
  'manual-required': 'Needs manual resolution',
};

const RESULT_STATUS_TONE: Readonly<Record<CommandCommitStatus, string>> = {
  committed: 'text-emerald-300',
  rejected: 'text-rose-300',
  drift: 'text-amber-300',
  'manual-required': 'text-amber-300',
};

/** @spec openspec/specs/multiplayer-game-surface/spec.md */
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
        className="space-y-1"
      >
        {visible.map((entry, index) => (
          <li
            key={`${entry.result.commandId}-${entry.result.previewId ?? hiddenCount + index}`}
            data-testid="network-command-result-entry"
            data-status={entry.result.status}
            className="flex items-baseline justify-between gap-2 px-1 py-0.5"
          >
            <span className="font-medium">{entry.publicSummary}</span>
            <span
              className={`shrink-0 ${RESULT_STATUS_TONE[entry.result.status] ?? 'text-text-theme-secondary'}`}
            >
              {RESULT_STATUS_LABELS[entry.result.status] ?? entry.result.status}
            </span>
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
  'host-gm': 'Host GM',
  'guest-player': 'Guest player',
  spectator: 'Spectator',
};

const COMMAND_PATH_LABELS: Readonly<Record<CommandAuthorityPath, string>> = {
  'direct-commit': 'Your orders apply directly',
  'host-authoritative': 'You resolve orders for the match',
  'host-approved-proposal': 'Host approves your proposals',
  'host-validated-intent': 'Host validates your orders',
  'public-mirror': 'Public results only',
  'read-only': 'Watching, no orders',
};

/**
 * Role and command path in plain language. The raw contract tokens stay on
 * `data-*` attributes for tests and diagnostics, never as visible copy.
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */
export function NetworkedAuthorityStrip({
  projection,
}: {
  readonly projection: ICommandAuthorityProjection;
}): React.ReactElement {
  return (
    <div
      data-testid="network-command-authority-projection"
      data-viewer-role={projection.viewerRole}
      data-command-path={projection.commandPath}
      role="group"
      aria-label="Command authority"
      className="text-text-theme-secondary flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
    >
      <span
        data-testid="network-command-authority-role"
        className="text-text-theme-primary font-medium"
      >
        {VIEWER_ROLE_LABELS[projection.viewerRole] ?? 'Player'}
      </span>
      <span data-testid="network-command-authority-summary" className="sr-only">
        {projection.summary}
      </span>
      <span
        data-testid="network-command-authority-path"
        data-command-path={projection.commandPath}
      >
        {COMMAND_PATH_LABELS[projection.commandPath] ?? 'Orders unavailable'}
      </span>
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
