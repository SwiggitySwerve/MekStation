/** What the record of a hosted match says about itself and its entries. */

/** One player named in the first entry of a record. */
export interface IMatchRecordPlayer {
  readonly playerId: string;
  /** Known only for a player who sat down in a lobby. */
  readonly displayName?: string;
  readonly side?: 'player' | 'opponent';
  /** Units this player brought; absent when the side shares its units. */
  readonly unitIds?: readonly string[];
}

/**
 * What the record names before its first event: who leads, who plays and the
 * build it began on. Every entry's signature covers it.
 */
export interface IMatchRecordHeader {
  readonly formatVersion: 1;
  readonly matchId: string;
  readonly startedAt: string;
  readonly appVersion: string;
  /** Null in a build that was not given one, such as a test run. */
  readonly rulesFingerprint: string | null;
  readonly catalogFingerprint: string | null;
  readonly gmPlayerId: string;
  readonly players: readonly IMatchRecordPlayer[];
}

/** The state digest stored with the newest entry of a record. */
export interface IMatchRecordState {
  readonly sequence: number;
  readonly stateDigest: string;
}

export type MatchRecordCheck =
  /** Begun before records were signed, imported, or still in its lobby. */
  | { readonly kind: 'unsigned' }
  | {
      readonly kind: 'intact';
      readonly header: IMatchRecordHeader;
      /**
       * The first entry after which this build reaches another state than the
       * one recorded; null when all agree.
       */
      readonly stateDiffersAt: number | null;
    }
  | {
      readonly kind: 'broken';
      readonly problem: 'missing' | 'moved' | 'changed' | 'signature';
      readonly sequence: number;
      readonly message: string;
    };
