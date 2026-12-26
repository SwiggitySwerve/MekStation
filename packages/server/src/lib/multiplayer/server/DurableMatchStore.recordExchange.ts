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
  MatchRecordCopy,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';

import { DOOR_RECORD_PAGE } from '@/lib/multiplayer/homeDoorGame';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import type { MatchRecordBook } from './DurableMatchStore.record';

import { hidesInformation, recordIsClosed } from './fogMatchAdmission';
import { findBrokenEntry, matchRecordHeaderDigest } from './matchRecord';
import {
  asRows,
  keptMatchMeta,
  playOn,
  proveArrived,
  readRecordHeader,
} from './matchRecordAdoption';
import {
  fogRefused,
  hiddenInformation,
  openEntries,
  refused,
} from './matchRecordOpenness';
import { provenRecords, type IProvenRecord } from './matchRecordProven';

/** A match another device leads, as it arrived. */
export interface IAdoptedMatchRecord {
  readonly header: IMatchRecordHeader;
  readonly entries: readonly IMatchRecordEntry[];
  /** The key that must have signed every entry. */
  readonly expectedSigner: string;
  /** Where the record was taken from. */
  readonly keptFrom: string;
  /**
   * The device that leads the match says the battle is over, so nothing in
   * `entries` is hidden although the entry that ends it is still to come.
   */
  readonly finished?: boolean;
}

/** What of this device's record may leave it. */
interface IHandOut extends IMatchRecordStretch {
  readonly header: IMatchRecordHeader;
  readonly proven: IProvenRecord;
}

export class MatchRecordExchange {
  constructor(
    private readonly db: Database.Database,
    private readonly book: MatchRecordBook,
  ) {}

  /**
   * This device's entries from `from` on, for another device, up to the last
   * point where no choice is still sealed.
   */
  copy = (matchId: string, from = 0): MatchRecordCopy => {
    const own = this.handOut(matchId);
    return 'reason' in own
      ? own
      : {
          kind: 'copy',
          headerDigest: own.headerDigest,
          entries: own.entries.slice(from),
        };
  };

  /**
   * At most `DOOR_RECORD_PAGE` entries of `copy` from `from` on. A page ends
   * before an order whose reveal would only be in the next one, because the
   * receiver refuses a sealed order; a finished battle has none.
   */
  page = (matchId: string, from: number): DoorRecordAnswer => {
    from = Math.max(from, 0);
    const idle = this.nothingNew(matchId, from);
    if (idle) return idle;
    const own = this.handOut(matchId);
    if ('reason' in own) return own;
    const { header, headerDigest, entries, proven } = own;
    const finished = this.finished(matchId, proven);
    const limit = Math.min(from + DOOR_RECORD_PAGE, entries.length);
    const end =
      finished || limit === entries.length
        ? limit
        : openEntries(entries.slice(0, limit)).length;
    return {
      kind: 'copy',
      header,
      headerDigest,
      entries: entries.slice(from, end),
      more: end < entries.length,
      lastSequence: entries.length - 1,
      lastDigest: proven.openDigest,
      finished,
    };
  };

  /**
   * The answer when this process has already worked out that nothing follows
   * `from`, or null when the record has to be read.
   */
  private nothingNew(matchId: string, from: number): DoorRecordAnswer | null {
    const proven = provenRecords(this.db).get(matchId);
    if (proven?.open === undefined || from < proven.open) return null;
    const head = this.book.head(matchId);
    if (
      head?.lastSequence !== proven.sequence ||
      head.newest?.sequence !== proven.sequence ||
      head.newest.digest !== proven.digest ||
      matchRecordHeaderDigest(head.header) !== proven.headerDigest ||
      recordIsClosed(this.meta(matchId))
    )
      return null;
    return {
      kind: 'copy',
      header: head.header,
      headerDigest: proven.headerDigest,
      entries: [],
      more: false,
      lastSequence: proven.open - 1,
      lastDigest: proven.openDigest,
      finished: this.finished(matchId, proven),
    };
  }

  private finished(matchId: string, proven: IProvenRecord): boolean {
    return proven.ended === true && this.meta(matchId).status === 'completed';
  }

  private handOut(matchId: string): IHandOut | IMatchRecordRefusal {
    const own = this.ownRecord(matchId);
    if ('reason' in own) return own;
    const { entries, proven } = own;
    proven.ended ??= hasCommittedGameEnded(entries.map(({ event }) => event));
    if (hidesInformation(this.meta(matchId).config) && !proven.ended)
      return fogRefused();
    if (proven.open === undefined) {
      const open = openEntries(entries);
      const last = open.at(-1);
      const hidden = hiddenInformation(
        open,
        last && this.book.stateAt(matchId, last.sequence, last.digest),
        this.finished(matchId, proven),
      );
      if (hidden) return hidden;
      proven.open = open.length;
      proven.openDigest = last?.digest ?? null;
    }
    return { ...own, entries: entries.slice(0, proven.open) };
  }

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
      finished?: boolean,
    ) => MatchRecordCatchUp,
  ): MatchRecordCatchUp => {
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
        ? receive(
            matchId,
            { headerDigest, entries: input.entries },
            input.finished,
          )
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
    const { state, stateDiffersAt } = playOn(this.book, matchId, null, added);
    const hidden = hiddenInformation(added, state, input.finished);
    if (hidden) return hidden;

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
   * Adds entries another device sent, all or none. They must continue this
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
    finished = false,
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
    const { state, stateDiffersAt } = playOn(
      this.book,
      matchId,
      this.book.stateAt(matchId, newest.sequence, newest.digest),
      added,
    );
    const hidden = hiddenInformation(
      [...own.entries, ...added],
      state,
      finished,
    );
    if (hidden) return hidden;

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
  private ownRecord(matchId: string): IHandOut | IMatchRecordRefusal {
    const record = this.book.read(matchId);
    if (record === null)
      return refused(
        'not-held',
        null,
        'This device holds no signed record of the match.',
      );
    if (recordIsClosed(this.meta(matchId))) return fogRefused();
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
    const proven: IProvenRecord =
      stands && before.sequence === lastSequence
        ? before
        : {
            headerDigest,
            sequence: lastSequence,
            digest: entries.at(-1)?.digest ?? null,
          };
    known.set(matchId, proven);
    return { header, headerDigest, entries, proven };
  }
}
