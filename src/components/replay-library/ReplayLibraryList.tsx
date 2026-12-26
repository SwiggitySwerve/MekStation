import React from 'react';

import type { TabItem } from '@/components/ui/Tabs';
import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import {
  formatAuditEventType,
  formatAuditTimestamp,
} from '@/components/audit/auditEventFormatters';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { LogSign } from '@/components/ui/Log';
import { KindSign, LOG_KINDS, type LogKind } from '@/components/ui/LogKind';
import { GameSide, ReplaySource } from '@/types/gameplay';

export type SourceFilter = 'all' | ReplaySource;

export interface IReplayLibraryListResponse {
  readonly entries: readonly IReplayManifestEntry[];
  readonly total: number;
}

const SOURCE_LABELS: Readonly<Record<ReplaySource, string>> = {
  [ReplaySource.Swarm]: 'Swarm',
  [ReplaySource.Quick]: 'Quick',
  [ReplaySource.PvP]: 'Multiplayer',
  [ReplaySource.Campaign]: 'Campaign',
  [ReplaySource.Encounter]: 'Encounter',
};

/** A row shows its mode as an icon; a swarm run has none and keeps its word. */
const SOURCE_ICONS: Partial<Record<ReplaySource, AppIconName>> = {
  [ReplaySource.Quick]: 'quick',
  [ReplaySource.PvP]: 'players',
  [ReplaySource.Campaign]: 'campaign',
  [ReplaySource.Encounter]: 'encounter',
};

/**
 * The one tab, besides All, that lists an entry. A campaign battle is filed as
 * an encounter and carries `campaign`, which puts it under Campaign.
 */
export function libraryTab(entry: IReplayManifestEntry): ReplaySource {
  return entry.replaySource === ReplaySource.Encounter && entry.campaign
    ? ReplaySource.Campaign
    : entry.replaySource;
}

/** The tabs over the list, each with how many battles it holds. */
export function sourceTabs(
  entries: readonly IReplayManifestEntry[],
): TabItem<SourceFilter>[] {
  const tab = (id: SourceFilter, label: string, count: number) => ({
    id,
    label,
    count,
    'data-testid': `source-filter-${id}`,
  });
  return [
    tab('all', 'All', entries.length),
    ...[
      ReplaySource.Swarm,
      ReplaySource.Quick,
      ReplaySource.Campaign,
      ReplaySource.Encounter,
      ReplaySource.PvP,
    ].map((source) =>
      tab(
        source,
        SOURCE_LABELS[source],
        entries.filter((entry) => libraryTab(entry) === source).length,
      ),
    ),
  ];
}

/** What a player calls this battle. Its id is for the file system. */
export function replayTitle(entry: IReplayManifestEntry): string {
  switch (entry.replaySource) {
    case ReplaySource.Encounter:
      return entry.encounterName || 'Unnamed Encounter';
    case ReplaySource.Swarm:
      return entry.configName || 'Swarm Run';
    case ReplaySource.PvP:
      if (!entry.opponentName) return 'Multiplayer Match';
      return entry.playerName
        ? `${entry.playerName} vs ${entry.opponentName}`
        : `Against ${entry.opponentName}`;
    case ReplaySource.Campaign:
      return 'Campaign Battle';
    case ReplaySource.Quick:
      return 'Quick Game';
  }
}

/** The winning side of a match between players, by its players' names. */
function matchWinner(
  entry: Extract<IReplayManifestEntry, { replaySource: ReplaySource.PvP }>,
): string {
  if (entry.winnerName) return entry.winnerName;
  const won = entry.winner === GameSide.Player;
  return (
    (won ? entry.playerName : entry.opponentName) ||
    `${won ? 'Player' : 'Opponent'} side`
  );
}

/**
 * The result as the player saw it. A swarm run has no player, so it names the
 * winning side. A match between players may be watched from either side; its
 * winner is named in the details line.
 */
function resultOf(entry: IReplayManifestEntry): {
  readonly kind: LogKind;
  readonly word?: string;
} {
  const { replaySource, winner } = entry;
  const named =
    entry.replaySource === ReplaySource.PvP && entry.winnerName !== undefined;
  if (!winner && !named) return { kind: 'draw', word: 'No Winner' };
  if (entry.replaySource === ReplaySource.PvP) return { kind: 'battle' };
  const won = winner === GameSide.Player;
  return {
    kind: won ? 'victory' : 'defeat',
    word:
      replaySource === ReplaySource.Swarm
        ? `${won ? 'Player' : 'Opponent'} side wins`
        : undefined,
  };
}

function ReplayDetails({
  entry,
}: {
  readonly entry: IReplayManifestEntry;
}): React.ReactElement | null {
  switch (entry.replaySource) {
    case ReplaySource.Encounter:
      return (
        <span data-testid="replay-meta-encounter">
          {(entry.playerForceSummary || entry.opponentSummary) && (
            <>
              <span data-testid="replay-player-force-summary">
                {entry.playerForceSummary || 'Unknown force'}
              </span>{' '}
              vs{' '}
              <span data-testid="replay-opponent-summary">
                {entry.opponentSummary || 'unknown opponent'}
              </span>{' '}
              ·{' '}
            </>
          )}
          <span data-testid="replay-template-type">
            {formatAuditEventType(entry.templateType ?? 'custom')}
          </span>
        </span>
      );
    case ReplaySource.Swarm:
      return (
        <span data-testid="replay-meta-swarm">
          Seed <span data-testid="replay-seed">{entry.seed}</span>
        </span>
      );
    case ReplaySource.Quick:
      return (
        <span data-testid="replay-meta-quick">
          vs{' '}
          <span data-testid="replay-ai-variant">
            {entry.aiVariant === 'unknown'
              ? 'unknown opponent'
              : entry.aiVariant}
          </span>
        </span>
      );
    case ReplaySource.Campaign:
      return (
        <span data-testid="replay-meta-campaign">
          <KindSign kind="difficulty" />{' '}
          <span data-testid="replay-difficulty">
            {formatAuditEventType(entry.difficulty)}
          </span>
        </span>
      );
    case ReplaySource.PvP:
      return entry.winner || entry.winnerName !== undefined ? (
        <span data-testid="replay-meta-pvp">
          {matchWinner(entry)} <KindSign kind="victory" word="wins" />
        </span>
      ) : null;
  }
}

/** One battle: how it ended, its name, who fought, when, Watch and Delete. */
export function ReplayRow({
  entry,
  onWatch,
  onDelete,
}: {
  readonly entry: IReplayManifestEntry;
  readonly onWatch: (entry: IReplayManifestEntry) => void;
  readonly onDelete: (entry: IReplayManifestEntry) => void;
}): React.ReactElement {
  const { kind, word = LOG_KINDS[kind].word } = resultOf(entry);
  const title = replayTitle(entry);
  const source = SOURCE_LABELS[libraryTab(entry)];
  const sourceIcon = SOURCE_ICONS[libraryTab(entry)];
  return (
    <li
      className="border-border-theme-subtle flex items-center gap-3 border-b py-2"
      data-testid={`replay-row-${entry.id}`}
    >
      <span data-testid="replay-winner">
        <KindSign kind={kind} word={word} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2
            className="text-text-theme-primary text-sm font-semibold break-words"
            data-testid="replay-title"
          >
            {title}
          </h2>
          {!title.startsWith(source) && (
            <span
              className="text-text-theme-secondary text-xs"
              data-testid="replay-source"
            >
              {sourceIcon ? (
                <LogSign icon={sourceIcon} word={source} title={source} />
              ) : (
                source
              )}
            </span>
          )}
        </div>
        <p className="text-text-theme-secondary text-xs break-words">
          <ReplayDetails entry={entry} />
        </p>
        <p className="text-text-theme-secondary text-xs tabular-nums">
          <span data-testid="replay-created-at">
            {formatAuditTimestamp(entry.createdAt)}
          </span>{' '}
          ·{' '}
          <span data-testid="replay-turns">
            {entry.turns}{' '}
            <KindSign
              kind="turns"
              word={entry.turns === 1 ? 'turn' : 'turns'}
            />
          </span>
          {entry.bvTotal !== null && (
            <>
              {' '}
              · BV{' '}
              <span data-testid="replay-bv-total">
                {entry.bvTotal.toLocaleString('en-US')}
              </span>
            </>
          )}
        </p>
      </div>
      <Button
        onClick={() => onWatch(entry)}
        leftIcon={<AppIcon name="play" size="inline" />}
        aria-label={`Watch ${title}`}
        data-testid={`replay-watch-${entry.id}`}
      >
        Watch
      </Button>
      <ActionMenu
        label={`More Actions for ${title}`}
        items={[
          { label: 'Delete', danger: true, onSelect: () => onDelete(entry) },
        ]}
      />
    </li>
  );
}
