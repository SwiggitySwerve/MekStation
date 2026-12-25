/**
 * The signed-in player's finished battles: how each ended for them, who
 * played, Watch for a saved replay, and for the host Delete. The newest ten
 * show first; Show All reads the rest.
 */
import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import type {
  IMatchHistory,
  IMatchHistoryRow,
  MatchHistoryResult,
} from '@/lib/multiplayer/matchHistoryTypes';

import { formatAuditTimestamp } from '@/components/audit/auditEventFormatters';
import {
  AppIcon,
  Button,
  buttonClasses,
  ConfirmDialog,
  EmptyState,
  LoadingState,
  Notice,
} from '@/components/ui';
import { KindSign } from '@/components/ui/LogKind';
import { defaultSeats } from '@/types/multiplayer/Lobby';

import { teamSize } from './teamSize';

/** How many battles are asked for before Show All. */
const FIRST_MATCHES = 10;

export interface IMatchHistoryProps {
  /** Bearer token of the signed-in player. */
  readonly wireToken: string;
}

/** The server's own message for a refused request, else its status. */
async function refusal(res: Response): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return data.error ?? `HTTP ${res.status}`;
}

/** Who played, side against side. */
function playersOf({ sides }: IMatchHistoryRow): string {
  return sides.map((players) => players.join(', ')).join(' vs ');
}

/** The result as its shared icon; a player without a side gets the winners. */
function ResultSign({
  result,
}: {
  readonly result: MatchHistoryResult;
}): React.ReactElement {
  if (result.kind === 'draw') return <KindSign kind="draw" />;
  if (result.kind === 'lost') return <KindSign kind="defeat" />;
  return (
    <KindSign
      kind="victory"
      word={result.kind === 'winner' ? 'Winner' : undefined}
    />
  );
}

/** One finished battle with its actions; they wrap below on a narrow screen. */
function MatchRow({
  match,
  onDelete,
}: {
  readonly match: IMatchHistoryRow;
  readonly onDelete: (match: IMatchHistoryRow) => void;
}): React.ReactElement {
  const players = playersOf(match);
  const ended = formatAuditTimestamp(match.endedAt);
  const name = `${players}, ${ended}`;
  return (
    <li
      className="border-border-theme-subtle flex flex-wrap items-center gap-x-3 gap-y-2 border-b py-2"
      data-testid="match-history-row"
    >
      <ResultSign result={match.result} />
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-text-theme-primary text-sm font-semibold [overflow-wrap:anywhere]">
          {players}
        </p>
        {match.result.kind === 'winner' && (
          <p className="text-text-theme-secondary text-xs [overflow-wrap:anywhere]">
            Winner: {match.result.players.join(', ')}
          </p>
        )}
        <p className="text-text-theme-secondary text-xs tabular-nums">
          {match.layout
            ? teamSize(defaultSeats(match.layout))
            : 'Campaign Mission'}{' '}
          · {ended}
        </p>
      </div>
      {(match.replaySaved || match.canDelete) && (
        <div className="ml-auto flex gap-2">
          {match.replaySaved && (
            <Link
              href={`/replay-library?replay=${encodeURIComponent(match.matchId)}`}
              prefetch={false}
              aria-label={`Watch ${name}`}
              className={buttonClasses('secondary')}
            >
              <AppIcon name="play" size="inline" aria-hidden="true" />
              Watch
            </Link>
          )}
          {match.canDelete && (
            <Button
              variant="danger"
              aria-label={`Delete ${name}`}
              onClick={() => onDelete(match)}
            >
              Delete
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** The Match History list, its states and the question before a delete. */
export function MatchHistory({
  wireToken,
}: IMatchHistoryProps): React.ReactElement {
  const [history, setHistory] = useState<IMatchHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [asking, setAsking] = useState<IMatchHistoryRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /** Reads the list again: the newest ten, or all of it after Show All. */
  const load = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      const res = await fetch(
        `/api/multiplayer/history${showAll ? '' : `?limit=${FIRST_MATCHES}`}`,
        { headers: { Authorization: `Bearer ${wireToken}` } },
      );
      if (!res.ok) throw new Error(await refusal(res));
      setHistory((await res.json()) as IMatchHistory);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unknown error');
    }
  }, [showAll, wireToken]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Deletes the battle that was asked about; a refusal stays in the dialog. */
  const remove = async ({ matchId }: IMatchHistoryRow): Promise<void> => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(
        `/api/multiplayer/history/${encodeURIComponent(matchId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${wireToken}` },
        },
      );
      if (!res.ok) throw new Error(await refusal(res));
      setAsking(null);
      await load();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Unknown error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section data-testid="match-history">
      <h2 className="text-text-theme-primary mb-2 text-lg font-semibold">
        Match History
      </h2>

      {error !== null && (
        <Notice
          className="mb-3"
          data-testid="match-history-error"
          action={<Button onClick={() => void load()}>Try Again</Button>}
        >
          Match history could not be loaded: {error}
        </Notice>
      )}

      {history === null && error === null && (
        <LoadingState message="Loading match history..." />
      )}

      {history !== null && history.matches.length === 0 && (
        <EmptyState
          title="No Finished Battles"
          message="A battle you finish is listed here."
        />
      )}

      {history !== null && history.matches.length > 0 && (
        <ul aria-label="Match History">
          {history.matches.map((match) => (
            <MatchRow
              key={match.matchId}
              match={match}
              onDelete={(chosen) => {
                setDeleteError(null);
                setAsking(chosen);
              }}
            />
          ))}
        </ul>
      )}

      {history?.more && (
        <Button
          variant="ghost"
          className="mt-2"
          isLoading={showAll && error === null}
          onClick={() => setShowAll(true)}
        >
          Show All
        </Button>
      )}

      <ConfirmDialog
        isOpen={asking !== null}
        title="Delete Battle?"
        confirmLabel="Delete Battle"
        busy={deleting}
        error={deleteError}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          if (asking) void remove(asking);
        }}
      >
        {asking && (
          <p className="mb-2">
            {playersOf(asking)}, {formatAuditTimestamp(asking.endedAt)}
          </p>
        )}
        <p>
          The battle and its replay are gone for everyone. This cannot be
          undone.
        </p>
      </ConfirmDialog>
    </section>
  );
}
