import { useEffect, useState } from 'react';

import type { MatchLogSummary } from '@/types/gameplay/MatchLogSummary';

import {
  victoryReasonLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

export interface GameSummary {
  id: string;
  name: string;
  status: 'active' | 'completed' | 'abandoned';
  turn: number;
  /** Legacy force summaries; absent for match-log rows. */
  playerForce?: string;
  opponentForce?: string;
  /** Match-log result, e.g. "Opponent victory". */
  resultLabel?: string;
  /** Match-log end reason, e.g. "Last side standing". */
  reasonLabel?: string;
  createdAt: string;
  updatedAt: string;
}

export type MatchHistory =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly games: readonly GameSummary[] }
  | { readonly status: 'error' };

function winnerLabel(winner: string | null | undefined): string {
  switch (winner) {
    case 'player':
      return 'Player victory';
    case 'opponent':
      return 'Opponent victory';
    case 'draw':
      return 'Draw';
    default:
      return 'No winner';
  }
}

function endReasonLabel(reason: string | undefined): string {
  if (!reason) return 'Battle logged';
  return victoryReasonLabel(reason as IPostBattleReport['reason']);
}

function mapMatchLogToGame(summary: MatchLogSummary): GameSummary {
  const createdAt = new Date(summary.createdAt).toISOString();
  return {
    id: summary.id,
    name: `Match ${summary.id}`,
    status: 'completed',
    turn: summary.turnCount,
    resultLabel: winnerLabel(summary.winner),
    reasonLabel: endReasonLabel(summary.reason),
    createdAt,
    updatedAt: createdAt,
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
