import { useEffect, useState } from 'react';

import type { BattleResult } from '@/types/gameplay/BattleResult';
import type { MatchLogSummary } from '@/types/gameplay/MatchLogSummary';

import {
  victoryReasonLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';
import { loadJson, untilAnswered } from '@/utils/loadJson';

/** A finished match as the games list shows it. */
export interface GameSummary {
  readonly id: string;
  /** When it was played: the stored id means nothing to a player. */
  readonly name: string;
  readonly turn: number;
  /** For example "Opponent Victory". */
  readonly resultLabel: string;
  /** Why it ended, for example "Last side standing". */
  readonly reasonLabel: string;
  /** The player's own result; null when no winner was recorded. */
  readonly result: BattleResult | null;
  /** The recorded reason code; empty for a log without one. */
  readonly reason: string;
}

export type MatchHistory =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly games: readonly GameSummary[] }
  | { readonly status: 'error'; readonly message: string };

function winnerLabel(winner: string | null | undefined): string {
  switch (winner) {
    case 'player':
      return 'Player Victory';
    case 'opponent':
      return 'Opponent Victory';
    case 'draw':
      return 'Draw';
    default:
      return 'No Winner';
  }
}

/** The player's own result: the list is always read from the player's side. */
function playerResult(winner: string): BattleResult {
  if (winner === 'draw') return 'draw';
  return winner === 'opponent' ? 'defeat' : 'victory';
}

function endReasonLabel({ reason, winner }: MatchLogSummary): string {
  if (!reason) return 'Battle logged';
  return victoryReasonLabel(
    reason as IPostBattleReport['reason'],
    playerResult(winner),
  );
}

function mapMatchLogToGame(summary: MatchLogSummary): GameSummary {
  return {
    id: summary.id,
    name: `Match of ${new Date(summary.createdAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })}`,
    turn: summary.turnCount,
    resultLabel: winnerLabel(summary.winner),
    reasonLabel: endReasonLabel(summary),
    result: ['player', 'opponent', 'draw'].includes(summary.winner)
      ? playerResult(summary.winner)
      : null,
    reason: summary.reason ?? '',
  };
}

/** Loads the match history from `GET /api/matches` after mount. */
export function useMatchHistory(): MatchHistory {
  const [load, setLoad] = useState<MatchHistory>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const fail = (message: string) => setLoad({ status: 'error', message });
    untilAnswered(
      () =>
        loadJson<{ matches: readonly MatchLogSummary[] }>(
          'The games could not be loaded',
          '/api/matches',
          { signal },
        ),
      fail,
      signal,
    )
      .then(({ matches }) => {
        const games = matches.map(mapMatchLogToGame);
        if (!signal.aborted) setLoad({ status: 'ready', games });
      })
      .catch((error: Error) => {
        if (!signal.aborted) fail(error.message);
      });
    return () => controller.abort();
  }, []);

  return load;
}
