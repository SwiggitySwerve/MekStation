import { useEffect, useState } from 'react';

import type { BattleResult } from '@/types/gameplay/BattleResult';
import type { MatchLogSummary } from '@/types/gameplay/MatchLogSummary';

import {
  victoryReasonLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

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
  | { readonly status: 'error' };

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
    let active = true;
    async function fetchMatches(): Promise<void> {
      try {
        const response = await fetch('/api/matches');
        // Read the body before looking at the status: an unread body leaves
        // the request open and the page never goes network-idle.
        const body = (await response.json()) as {
          matches?: readonly MatchLogSummary[];
        };
        if (!response.ok || !body.matches) {
          throw new Error(`match list request failed: ${response.status}`);
        }
        const games = body.matches.map(mapMatchLogToGame);
        if (active) setLoad({ status: 'ready', games });
      } catch {
        if (active) setLoad({ status: 'error' });
      }
    }
    void fetchMatches();
    return () => {
      active = false;
    };
  }, []);

  return load;
}
