/**
 * What the home door tells a guest about the game behind it. A friend's own
 * MekStation reads this before it joins (`GET /api/door/game`) and then keeps
 * the record of the battle (`GET /api/door/record/<matchId>/<from>`).
 */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IMatchRecordEntry,
  IMatchRecordHeader,
  IMatchRecordRefusal,
} from '@/lib/multiplayer/server/matchRecordTypes';

/** The build the host runs. Null in a build that was not given a fingerprint. */
export interface IDoorBuild {
  readonly appVersion: string;
  readonly rulesFingerprint: string | null;
  readonly catalogFingerprint: string | null;
}

export interface IDoorGameInfo {
  readonly kind: 'battle' | 'campaign';
  /** The match, or the session a campaign's missions are launched from. */
  readonly matchId: string;
  readonly roomCode: string;
  /** Null for a single battle. */
  readonly campaignId: string | null;
  readonly build: IDoorBuild;
  /** The public key the host's computer signs records with; null without records. */
  readonly recordKey: string | null;
  /** The matches whose record may be asked for. */
  readonly battles: readonly string[];
}

export const ASK_TO_JOIN = '/door/ask';

/** Below /door/, where a browser sends the cookie of a remembered device. */
export const JOIN_WITH_CODE = '/door/code';

// Earlier hosts ignore extra fields on /door. A saved return must fail closed.
export const RETURN_TO_GAME = '/door/return';

export const DIFFERENT_GAME =
  'The host has a different game open. Ask them to open the game you chose.';

/** Told to anybody who is no player of a battle that has begun. */
export const BATTLE_STARTED =
  'This battle has already started. Use the browser you joined with.';

/** The most entries one answer holds; `more` says that there are others. */
export const DOOR_RECORD_PAGE = 500;

export type DoorRecordAnswer =
  | {
      readonly kind: 'copy';
      readonly header: IMatchRecordHeader;
      readonly headerDigest: string;
      readonly entries: readonly IMatchRecordEntry[];
      readonly more: boolean;
      /**
       * The last entry that may be had now. Less than what the asker holds means
       * that the host has gone back and the later entries no longer count.
       */
      readonly lastSequence: number;
      /**
       * The chain digest of that entry, also when none is sent: an asker who
       * holds another one there has a history that no longer counts. Absent
       * from an older host.
       */
      readonly lastDigest?: string | null;
      /** The battle is over: nothing is added after the last entry. */
      readonly finished: boolean;
    }
  | IMatchRecordRefusal;

/** The first host keeps control of this computer's network if the lead moves. */
export function mayOpenHomeDoor(meta: IMatchMeta, playerId: string): boolean {
  return (
    meta.hostPlayerId === playerId ||
    (meta.status === 'active' &&
      !meta.coopCampaign &&
      meta.firstHost?.playerId === playerId)
  );
}
