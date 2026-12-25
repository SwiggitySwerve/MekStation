/** What the record of a hosted match says about itself and its entries. */

import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

/** One player named in the first entry of a record. */
export interface IMatchRecordPlayer {
  readonly playerId: string;
  /** Known only for a player who sat down in a lobby. */
  readonly displayName?: string;
  readonly side?: `${GameSide}`;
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

/** One entry of a record with its proof, as one device hands it to another. */
export interface IMatchRecordEntry {
  readonly sequence: number;
  readonly event: IGameEvent;
  /** Chains the event to the entry before it. */
  readonly digest: string | null;
  readonly stateDigest: string | null;
  /** The public key of the device that wrote the entry. */
  readonly signer: string | null;
  readonly signature: string | null;
}

/** What is left of a record up to its first damaged entry. */
export interface IIntactMatchPart {
  readonly header: IMatchRecordHeader;
  /** The first damaged entry, and what is wrong with it. */
  readonly sequence: number;
  readonly message: string;
  /** The events before it. */
  readonly events: readonly IGameEvent[];
}

/** Entries that follow each other, and the first entry they belong to. */
export interface IMatchRecordStretch {
  readonly headerDigest: string;
  readonly entries: readonly IMatchRecordEntry[];
}

/** How another copy of a record stands to this one. */
export type MatchRecordComparison =
  | { readonly kind: 'same' }
  /** This copy lacks the other's entries from `from` on. */
  | { readonly kind: 'behind'; readonly from: number }
  /** The other copy lacks this one's entries from `from` on. */
  | { readonly kind: 'ahead'; readonly from: number }
  /** Both go on after the last shared entry, but differently from `at` on. */
  | { readonly kind: 'split'; readonly at: number }
  /** Their first entries name another match, build, GM or players. */
  | { readonly kind: 'other-record' };

export interface IMatchRecordRefusal {
  readonly kind: 'refused';
  readonly reason:
    /** This device has no signed record of the match to work with. */
    | 'not-held'
    /** This device's own copy is damaged. */
    | 'own-copy'
    | 'hidden-information'
    | 'other-record'
    | 'split'
    | 'missing'
    | 'moved'
    | 'changed'
    | 'signature'
    | 'foreign-key';
  /** The first entry the refusal is about; null when it is about all. */
  readonly sequence: number | null;
  readonly message: string;
}

export type MatchRecordCopy =
  | ({ readonly kind: 'copy' } & IMatchRecordStretch)
  | IMatchRecordRefusal;

export type MatchRecordCatchUp =
  | {
      readonly kind: 'accepted';
      /** How many entries were new here. */
      readonly added: number;
      /** As in an intact `MatchRecordCheck`. */
      readonly stateDiffersAt: number | null;
    }
  | IMatchRecordRefusal;
