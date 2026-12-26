/**
 * Passing a signed match record between devices: what this one may hand out,
 * how it begins to keep another device's record and how it catches up. No
 * network code; the caller brings the entries.
 */

import type Database from 'better-sqlite3';

import type { DoorRecordAnswer } from '@/lib/multiplayer/homeDoorGame';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IMatchRecordEntry,
  IMatchRecordHeader,
  IMatchRecordRefusal,
  IMatchRecordStretch,
  MatchRecordCatchUp,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';

import { DOOR_RECORD_PAGE } from '@/lib/multiplayer/homeDoorGame';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import type { MatchRecordBook } from './DurableMatchStore.record';

import { recordIsClosed } from './fogMatchAdmission';
import { findBrokenEntry, matchRecordHeaderDigest } from './matchRecord';
import {
  asRows,
  keptMatchMeta,
  playOn,
  proveArrived,
  readRecordHeader,
} from './matchRecordAdoption';
import { notOverYet, refused } from './matchRecordOpenness';
import { provenRecords } from './matchRecordProven';

/** A match another device leads, as it arrived. */
export interface IAdoptedMatchRecord {
  readonly header: IMatchRecordHeader;
  readonly entries: readonly IMatchRecordEntry[];
  /** The key that must have signed every entry. */
  readonly expectedSigner: string;
  /** Where the record was taken from. */
  readonly keptFrom: string;
  /**
   * The device that leads the match says the battle is over. The entry that
   * ends it may still be to come. A battle that runs is not taken.
   */
  readonly finished: boolean;
}

/** This device's record, with every entry checked. */
interface IOwnRecord extends IMatchRecordStretch {
  readonly header: IMatchRecordHeader;
}

const notHeld = (): IMatchRecordRefusal =>
  refused('not-held', null, 'This device holds no signed record of the match.');

export class MatchRecordExchange {
  constructor(
    private readonly db: Database.Database,
    private readonly book: MatchRecordBook,
  ) {}

  /**
   * At most `DOOR_RECORD_PAGE` entries from `from` on, for another device, once
   * the battle has its end and is closed. Before that the answer is the same in
   * every battle; one that was closed without an end keeps it.
   */
  page = (matchId: string, from: number): DoorRecordAnswer => {
    if (this.book.head(matchId) === null) return notHeld();
    if (this.meta(matchId).status !== 'completed') return notOverYet();
    const own = this.ownRecord(matchId);
    if ('reason' in own) return own;
    const { header, headerDigest, entries } = own;
    if (!hasCommittedGameEnded(entries.map(({ event }) => event)))
      return notOverYet();
    const start = Math.max(from, 0);
    const end = start + DOOR_RECORD_PAGE;
    return {
      kind: 'copy',
      header,
      headerDigest,
      entries: entries.slice(start, end),
      more: end < entries.length,
      lastSequence: entries.length - 1,
      lastDigest: entries.at(-1)?.digest ?? null,
      finished: true,
    };
  };

  /**
   * Begins to keep the record of a match unknown here, all or none. Every
   * entry must run from the first and be signed by `expectedSigner`. A record
   * already held that this key signed last is caught up with `receive`.
   *
   * Runs in the caller's transaction.
   */
  adopt = (
    input: IAdoptedMatchRecord,
    receive: (
      matchId: string,
      stretch: IMatchRecordStretch,
    ) => MatchRecordCatchUp,
  ): MatchRecordCatchUp => {
    if (!input.finished) return notOverYet();
    const header = readRecordHeader(input.header);
    if (header === null)
      return refused(
        'changed',
        null,
        'The first entry of the record is not one this build can read.',
      );
    const { matchId } = header;
    const headerDigest = matchRecordHeaderDigest(header);
    const match = this.db
      .prepare('SELECT 1 FROM mp_matches WHERE match_id = ?')
      .get(matchId);
    if (match) {
      const newest = this.book.read(matchId)?.entries.at(-1);
      // A match led here is never taken from outside, not even entries this
      // computer signed and a rewind has since moved aside.
      return newest?.signer === input.expectedSigner &&
        !this.book.signsWith(input.expectedSigner)
        ? receive(matchId, { headerDigest, entries: input.entries })
        : refused(
            newest ? 'foreign-key' : 'not-held',
            null,
            'This device already has a match with this id that it did not take from that device.',
          );
    }

    const added = asRows(input.entries);
    if ('reason' in added) return added;
    const first = added[0];
    if (!first) return refused('missing', 0, 'Entry 0 is missing.');
    const unproven = proveArrived(added, {
      headerDigest,
      after: null,
      signer: input.expectedSigner,
    });
    if (unproven) return unproven;
    if (first.event.type !== GameEventType.GameCreated)
      return refused('changed', 0, 'Entry 0 does not create a game.');
    if (first.event.gameId !== matchId)
      return refused('other-record', 0, 'Entry 0 creates another game.');
    const stateDiffersAt = playOn(this.book, matchId, null, added);

    const now = new Date().toISOString();
    const meta = keptMatchMeta(
      header,
      first.event.payload as IGameCreatedPayload,
      now,
    );
    this.db
      .prepare(
        `INSERT INTO mp_matches
           (match_id, status, room_code, created_at, updated_at, meta_json)
         VALUES (?, ?, NULL, ?, ?, ?)`,
      )
      .run(matchId, meta.status, meta.createdAt, now, JSON.stringify(meta));
    this.book.keep(header, input.keptFrom);
    this.book.add(matchId, added);
    return { kind: 'accepted', added: added.length, stateDiffersAt };
  };

  /**
   * Adds entries of a finished battle, all or none; `adopt` judges whether it
   * is one. They must continue this
   * device's own record and be signed by the key that signed its newest
   * entry; entries it already has are compared and skipped. Whoever leads a
   * game may change later, which needs an entry that says so first.
   *
   * Runs in the caller's transaction and reads nothing outside it. It is for
   * a copy nobody here is playing: a live host keeps its own state.
   */
  receive = (
    matchId: string,
    stretch: IMatchRecordStretch,
  ): MatchRecordCatchUp => {
    const own = this.ownRecord(matchId);
    if ('reason' in own) return own;
    const newest = own.entries.at(-1);
    if (!newest?.digest)
      return refused(
        'not-held',
        null,
        'This device has no entry yet, so it does not know whose key to trust.',
      );
    if (stretch.headerDigest !== own.headerDigest)
      return refused(
        'other-record',
        null,
        'The entries belong to a match with another first entry.',
      );
    const other = stretch.entries.find(
      ({ sequence, digest }) =>
        sequence <= newest.sequence && own.entries[sequence]?.digest !== digest,
    );
    if (other)
      return refused(
        'split',
        other.sequence,
        `The two records differ from entry ${other.sequence} on.`,
      );

    const added = asRows(
      stretch.entries.filter(({ sequence }) => sequence > newest.sequence),
    );
    if ('reason' in added) return added;
    const unproven = proveArrived(added, {
      headerDigest: own.headerDigest,
      after: { sequence: newest.sequence, digest: newest.digest },
      signer: newest.signer,
    });
    if (unproven) return unproven;
    const stateDiffersAt = playOn(
      this.book,
      matchId,
      this.book.stateAt(matchId, newest.sequence, newest.digest),
      added,
    );
    this.book.add(matchId, added);
    return { kind: 'accepted', added: added.length, stateDiffersAt };
  };

  /**
   * Deletes a copy of another device's record, for the one that takes its
   * place in the same transaction. A match led here has no `kept_from` and
   * stays. The rows go with the match row.
   */
  forget = (matchId: string): void => {
    if (this.book.keptFrom(matchId) === null) return;
    this.db.prepare('DELETE FROM mp_matches WHERE match_id = ?').run(matchId);
    provenRecords(this.db).delete(matchId);
  };

  private meta(matchId: string): IMatchMeta {
    const { meta_json } = this.db
      .prepare('SELECT meta_json FROM mp_matches WHERE match_id = ?')
      .get(matchId) as { meta_json: string };
    return JSON.parse(meta_json) as IMatchMeta;
  }

  /**
   * This device's whole record, checked, unless it is still closed. The
   * chain is worked out over every event each time, so an earlier one that was
   * changed or removed is noticed; only signatures not yet checked by this
   * process are checked.
   */
  private ownRecord(matchId: string): IOwnRecord | IMatchRecordRefusal {
    const record = this.book.read(matchId);
    if (record === null) return notHeld();
    if (recordIsClosed(this.meta(matchId))) return notOverYet();
    const { header, entries, lastSequence } = record;
    const headerDigest = matchRecordHeaderDigest(header);
    const known = provenRecords(this.db);
    const before = known.get(matchId);
    const stands =
      before?.headerDigest === headerDigest &&
      entries[before.sequence]?.digest === before.digest;
    const broken = findBrokenEntry(entries, {
      headerDigest,
      after: null,
      lastSequence,
      signedThrough: stands ? before.sequence : -1,
    });
    if (broken) return refused('own-copy', broken.sequence, broken.message);
    known.set(matchId, {
      headerDigest,
      sequence: lastSequence,
      digest: entries.at(-1)?.digest ?? null,
    });
    return { header, headerDigest, entries };
  }
}
