/**
 * Passing a signed match record between devices: what this one may hand out,
 * and how it catches up from what another one sent. No network code; the
 * caller brings the entries.
 */

import type Database from 'better-sqlite3';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IMatchRecordRefusal,
  IMatchRecordStretch,
  MatchRecordCatchUp,
  MatchRecordCopy,
} from '@/lib/multiplayer/server/matchRecordTypes';

import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';

import type {
  IProvenEntryRow,
  MatchRecordBook,
} from './DurableMatchStore.record';

import { noPerViewerRevealProjection } from './fogMatchAdmission';
import {
  digestRecordedState,
  findBrokenEntry,
  matchRecordHeaderDigest,
} from './matchRecord';
import {
  fogRefused,
  hiddenInformation,
  openEntries,
  refused,
} from './matchRecordOpenness';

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
    const own = this.ownRecord(matchId);
    if ('reason' in own) return own;
    const entries = openEntries(own.entries);
    const last = entries.at(-1);
    const hidden = hiddenInformation(
      entries,
      last && this.book.stateAt(matchId, last.sequence, last.digest),
    );
    return (
      hidden ?? {
        kind: 'copy',
        headerDigest: own.headerDigest,
        entries: entries.slice(from),
      }
    );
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

    // What is checked is what the row will hold, not the object that came in.
    const added: IProvenEntryRow[] = [];
    for (const entry of stretch.entries) {
      if (entry.sequence <= newest.sequence) continue;
      try {
        const eventJson = serializeEvent(entry.event, 'match-broadcast');
        added.push({ ...entry, eventJson, event: JSON.parse(eventJson) });
      } catch {
        return refused(
          'changed',
          entry.sequence,
          `Entry ${entry.sequence} holds an event this build cannot read.`,
        );
      }
    }
    const broken = findBrokenEntry(added, {
      headerDigest: own.headerDigest,
      after: { sequence: newest.sequence, digest: newest.digest },
      lastSequence: newest.sequence + added.length,
    });
    if (broken) return refused(broken.problem, broken.sequence, broken.message);
    const foreign = added.find(({ signer }) => signer !== newest.signer);
    if (foreign)
      return refused(
        'foreign-key',
        foreign.sequence,
        `Entry ${foreign.sequence} is signed by another device than the one that leads this record.`,
      );

    let state = this.book.stateAt(matchId, newest.sequence, newest.digest);
    let stateDiffersAt: number | null = null;
    for (const { event, sequence, stateDigest } of added) {
      if (state !== undefined)
        state = this.book.tryStateAfter(matchId, state, event);
      if (
        stateDigest !== null &&
        (state === undefined || digestRecordedState(state) !== stateDigest)
      )
        stateDiffersAt ??= sequence;
    }
    const hidden = hiddenInformation([...own.entries, ...added], state);
    if (hidden) return hidden;

    this.book.add(matchId, added);
    return { kind: 'accepted', added: added.length, stateDiffersAt };
  };

  /** This device's whole record, checked, unless the match hides anything. */
  private ownRecord(
    matchId: string,
  ): IMatchRecordStretch | IMatchRecordRefusal {
    const record = this.book.read(matchId);
    if (record === null)
      return refused(
        'not-held',
        null,
        'This device holds no signed record of the match.',
      );
    const { meta_json } = this.db
      .prepare('SELECT meta_json FROM mp_matches WHERE match_id = ?')
      .get(matchId) as { meta_json: string };
    if (
      noPerViewerRevealProjection((JSON.parse(meta_json) as IMatchMeta).config)
    )
      return fogRefused();
    const { entries, lastSequence } = record;
    const headerDigest = matchRecordHeaderDigest(record.header);
    const broken = findBrokenEntry(entries, {
      headerDigest,
      after: null,
      lastSequence,
    });
    return broken
      ? refused('own-copy', broken.sequence, broken.message)
      : { headerDigest, entries };
  }
}
