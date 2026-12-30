import React from 'react';

import type { ICommandAuthorityProjection } from '@/types/command-screen';
import type {
  CommandCommitStatus,
  CommandScreenViewerRole,
  IPlayerCommandResult,
} from '@/types/command-screen/CommandScreenTypes';

import {
  BattleAction,
  BattleRow,
  BattleSection,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { LogRow } from '@/components/ui/Log';
import { KindSign, type LogKind } from '@/components/ui/LogKind';
import { COMMAND_PATH_LABELS } from '@/lib/command-screen/commandAuthorityProjection';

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
    <div className="border-edge-box text-text-theme-primary border-t py-1 text-xs">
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
      className="text-text-theme-secondary flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
    >
      <span
        data-testid="network-command-authority-role"
        className="text-text-theme-primary font-normal"
      >
        {VIEWER_ROLE_LABELS[projection.viewerRole] ?? 'Player'}
      </span>
      {!completed && (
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
          className="py-1 text-emerald-200"
        >
          You see public results
        </span>
      )}
      {projection.canViewPrivateGmMetadata && (
        <span
          data-testid="network-command-authority-private"
          className="py-1 text-violet-200"
        >
          You see private details
        </span>
      )}
    </div>
  );
}

/** The phase hint shares the action row until someone asks to read it. */
export function MatchActions({
  guidance,
  children,
}: React.PropsWithChildren<{
  readonly guidance: string | undefined;
}>): React.ReactElement | null {
  const [expanded, setExpanded] = React.useState(false);
  const instructions = React.useId();
  const hasActions = React.Children.toArray(children).length > 0;
  if (!hasActions && !guidance) return null;
  const heading = hasActions ? 'Actions' : 'Phase Guide';
  return (
    <div role="group" aria-label={heading} className={styles.actions}>
      <strong className="mr-auto font-semibold">{heading}</strong>
      {children}
      {guidance && (
        <>
          <BattleAction
            icon={expanded ? 'chevron-up' : 'info'}
            label="Phase instructions"
            aria-expanded={expanded}
            aria-controls={instructions}
            onClick={() => setExpanded(!expanded)}
          />
          <BattleSection
            id={instructions}
            hidden={!expanded}
            className="w-full"
          >
            <BattleRow>{guidance}</BattleRow>
          </BattleSection>
        </>
      )}
    </div>
  );
}

/** Rewind opens a preview and correction has its own disclosure. Keep both
 * entry points available without opening a second menu. */
export function MatchGmTools({
  children,
}: React.PropsWithChildren): React.ReactElement {
  const heading = React.useId();
  return (
    <BattleRow
      role="group"
      aria-labelledby={heading}
      className={styles.gmTools}
    >
      <strong id={heading} className="font-normal text-violet-200">
        GM Tools
      </strong>
      {children}
    </BattleRow>
  );
}
