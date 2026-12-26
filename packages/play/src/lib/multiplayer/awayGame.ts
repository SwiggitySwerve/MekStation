/**
 * A game this player joined on a friend's computer, as their own MekStation
 * shows it: sent by `/api/multiplayer/away-games`.
 */

export type AwayGameState =
  /** The friend's computer answers and the copy is up to date. */
  | 'following'
  /** It does not answer; it is asked again by itself. */
  | 'away'
  /** The door does not admit this session to the game right now. */
  | 'needs-code'
  /** The battle is over and all of it is here. */
  | 'finished';

export interface IAwayGame {
  readonly matchId: string;
  readonly kind: 'battle' | 'campaign';
  /** `192.168.1.20:3816`. */
  readonly address: string;
  readonly displayName: string;
  readonly joinedAt: string;
  readonly state: AwayGameState;
  /** Battles whose record is here from the first entry to the last. */
  readonly savedBattles: number;
  /** When the campaign was last copied, or null without a copy. */
  readonly campaignKeptAt: string | null;
  /** Why a copy is missing or may differ, in plain words. */
  readonly notice: string | null;
}

/** A local handle for checking the host's decision. The ticket stays on this computer's server. */
export interface IWaitingForHost {
  readonly requestId: string;
  readonly word: string;
}

export type AwayAdmission = { readonly game: IAwayGame } | IWaitingForHost;
