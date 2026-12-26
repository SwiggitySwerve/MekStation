/** What `GET /api/multiplayer/history` answers and the screen reads. */
import type { TeamLayout } from '@/types/multiplayer/Lobby';

/** How the battle ended for the player who asks. */
export type MatchHistoryResult =
  | { readonly kind: 'won' | 'lost' | 'draw' }
  /** The player had no side (a host who only ran the game). */
  | { readonly kind: 'winner'; readonly players: readonly string[] };

export interface IMatchHistoryRow {
  readonly matchId: string;
  /** Time of the `GameEnded` event. */
  readonly endedAt: string;
  /** Null for a campaign mission, which has no lobby layout. */
  readonly layout: TeamLayout | null;
  /** Display names, one list for each side. */
  readonly sides: readonly (readonly string[])[];
  readonly result: MatchHistoryResult;
  readonly campaignMission: boolean;
  readonly replaySaved: boolean;
  readonly canDelete: boolean;
}

export interface IMatchHistory {
  readonly matches: readonly IMatchHistoryRow[];
  /** True when the limit left older matches unread. */
  readonly more: boolean;
}
