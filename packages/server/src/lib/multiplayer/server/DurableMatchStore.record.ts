/**
 * The signed chain over a stored match log.
 *
 * Each row of `mp_match_events` carries its own proof: the digest that chains
 * it to the row before, a digest of the state after it, and the signature of
 * the computer that wrote it. `seal` runs inside the transaction that wrote
 * the rows, so a crash leaves an event with its proof or no event at all.
 *
 * A match has a record only if `open` ran when it was created. A match from
 * before this, or an imported one, has no row in `mp_match_records` and is
 * never signed, whatever is added to it later. In a lobby the players can
 * still change, so nothing is signed until the match leaves it.
 */

import type Database from 'better-sqlite3';

import {
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  sign,
  type KeyObject,
} from 'node:crypto';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IIntactMatchPart,
  IMatchRecordEntry,
  IMatchRecordHeader,
  IMatchRecordState,
  MatchRecordCheck,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type {
  IGameEvent,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import { matchEventChainDigest } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { applyEvent } from '@/utils/gameplay/gameState';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import {
  cutMatchRecord,
  dropMatchRecord,
  ENTRY_PROOF_COLUMNS,
  migrateMatchRecords,
} from './DurableMatchStore.recordSchema';
import {
  describeMatchRecord,
  digestRecordedState,
  findBrokenEntry,
  isWholeRecordIntact,
  matchEntrySigningBytes,
  matchRecordHeaderDigest,
} from './matchRecord';

export {
  cutMatchRecord,
  dropMatchRecord,
  ENTRY_PROOF_COLUMNS,
  migrateMatchRecords,
};

/** How many battles `recheck` remembers: a digest and an id each, about 200 KB. */
const REMEMBERED_CHECKS = 1000;

interface IRecordRow {
  readonly header_json: string | null;
  readonly last_sequence: number;
  readonly kept_from: string | null;
}

interface IEntryRow {
  readonly sequence: number;
  readonly event_json: string;
  readonly digest: string | null;
  readonly state_digest: string | null;
  readonly signer: string | null;
  readonly signature: string | null;
}

export interface IStoredMatchRecord {
  readonly header: IMatchRecordHeader;
  readonly lastSequence: number;
  readonly entries: readonly IMatchRecordEntry[];
}

export interface IRecordHead {
  readonly header: IMatchRecordHeader;
  readonly lastSequence: number;
  readonly newest:
    | { readonly sequence: number; readonly digest: string | null }
    | undefined;
}

export interface IProvenEntryRow extends IMatchRecordEntry {
  /** What the row holds for `event`. */
  readonly eventJson: string;
}

interface IHeldState {
  /** Digest of the entry this state follows; it stands for the whole log. */
  readonly digest: string;
  readonly state: IGameState;
}

const parseEvent = (row: Pick<IEntryRow, 'event_json'>): IGameEvent =>
  JSON.parse(row.event_json) as IGameEvent;

const entryOf = (row: IEntryRow): IMatchRecordEntry => ({
  sequence: row.sequence,
  event: parseEvent(row),
  digest: row.digest,
  stateDigest: row.state_digest,
  signer: row.signer,
  signature: row.signature,
});

function recordOf(
  row: IRecordRow | undefined,
  entries: readonly IEntryRow[],
): IStoredMatchRecord | null {
  if (!row?.header_json) return null;
  return {
    header: JSON.parse(row.header_json) as IMatchRecordHeader,
    lastSequence: row.last_sequence,
    entries: entries.map(entryOf),
  };
}

/** The first entry that is missing, moved, changed or badly signed, or null. */
const damageIn = (
  record: IStoredMatchRecord,
): Extract<MatchRecordCheck, { kind: 'broken' }> | null =>
  findBrokenEntry(record.entries, {
    headerDigest: matchRecordHeaderDigest(record.header),
    after: null,
    lastSequence: record.lastSequence,
  });

function stateAfter(
  matchId: string,
  before: IGameState | null,
  event: IGameEvent,
): IGameState {
  return before === null
    ? hydrateGameSessionFromEvents(matchId, [event]).currentState
    : applyEvent(before, event);
}

export class MatchRecordBook {
  private readonly db: Database.Database;
  /** The newest state of each match written here, to add one event to. */
  private readonly held = new Map<string, IHeldState>();
  /** What `recheck` read of each match when it was last found intact. */
  private readonly intact = new Map<string, string>();
  /** The checks `checkAhead` is running, for others who ask meanwhile. */
  private readonly checking = new Map<string, Promise<void>>();
  private key: { readonly signer: string; readonly secret: KeyObject } | null =
    null;

  constructor(db: Database.Database) {
    this.db = db;
  }

  /** Starts a record. Runs in the transaction that creates the match. */
  open = (matchId: string): void => {
    this.db
      .prepare('INSERT INTO mp_match_records (match_id) VALUES (?)')
      .run(matchId);
    this.seal(matchId);
  };

  /**
   * Proves every entry the current transaction added, once the match has
   * left its lobby. Does nothing for a match without a record, or with one
   * another device leads.
   */
  seal = (matchId: string): void => {
    const record = this.recordRow(matchId);
    if (record === undefined || record.kept_from !== null) return;
    const match = this.db
      .prepare('SELECT status, meta_json FROM mp_matches WHERE match_id = ?')
      .get(matchId) as { status: string; meta_json: string };
    if (record.header_json === null && match.status === 'lobby') return;
    const header =
      record.header_json === null
        ? this.nameFirstEntry(matchId, JSON.parse(match.meta_json))
        : (JSON.parse(record.header_json) as IMatchRecordHeader);
    this.proveNewEntries(matchId, header, record.last_sequence);
    if (match.status === 'completed') this.held.delete(matchId);
  };

  private recordRow(matchId: string): IRecordRow | undefined {
    return this.db
      .prepare(
        'SELECT header_json, last_sequence, kept_from FROM mp_match_records WHERE match_id = ?',
      )
      .get(matchId) as IRecordRow | undefined;
  }

  /** Begins an empty record of a match another device leads; `add` fills it. */
  keep = (header: IMatchRecordHeader, keptFrom: string): void => {
    this.db
      .prepare(
        `INSERT INTO mp_match_records (match_id, header_json, kept_from)
         VALUES (?, ?, ?)`,
      )
      .run(header.matchId, JSON.stringify(header), keptFrom);
  };

  /** Where the record was taken from; null for one written here. */
  keptFrom = (matchId: string): string | null =>
    this.recordRow(matchId)?.kept_from ?? null;

  /** The public half of the key this computer signs with, made when missing. */
  publicKey = (): string => this.signingKey().signer;

  /** True for the key this computer signs with. */
  signsWith = (signer: string): boolean =>
    this.db
      .prepare('SELECT 1 FROM mp_device_signing_key WHERE public_key = ?')
      .get(signer) !== undefined;

  /** The first entry and the newest row, without reading the log. */
  head = (matchId: string): IRecordHead | null => {
    const record = this.recordRow(matchId);
    if (!record?.header_json) return null;
    return {
      header: JSON.parse(record.header_json) as IMatchRecordHeader,
      lastSequence: record.last_sequence,
      newest: this.db
        .prepare(
          `SELECT sequence, digest FROM mp_match_events
            WHERE match_id = ? ORDER BY sequence DESC LIMIT 1`,
        )
        .get(matchId) as Pick<IEntryRow, 'sequence' | 'digest'> | undefined,
    };
  };

  private nameFirstEntry(
    matchId: string,
    meta: IMatchMeta,
  ): IMatchRecordHeader {
    const header = describeMatchRecord(meta, new Date().toISOString());
    this.db
      .prepare('UPDATE mp_match_records SET header_json = ? WHERE match_id = ?')
      .run(JSON.stringify(header), matchId);
    return header;
  }

  private entries(matchId: string, fromSequence: number): IEntryRow[] {
    return this.db
      .prepare(
        `SELECT sequence, event_json, ${ENTRY_PROOF_COLUMNS}
           FROM mp_match_events
          WHERE match_id = ? AND sequence >= ? ORDER BY sequence`,
      )
      .all(matchId, fromSequence) as IEntryRow[];
  }

  private proveNewEntries(
    matchId: string,
    header: IMatchRecordHeader,
    lastSequence: number,
  ): void {
    const rows = this.entries(matchId, Math.max(lastSequence, 0));
    const last = lastSequence < 0 ? undefined : rows[0];
    const added = rows.filter((row) => row.sequence > lastSequence);
    if (added.length === 0) return;
    // Never sign over a hole: `check` names the entry that is missing.
    if (lastSequence >= 0 && (last?.sequence !== lastSequence || !last.digest))
      return;

    const { signer, secret } = this.signingKey();
    const headerDigest = matchRecordHeaderDigest(header);
    const prove = this.db.prepare(
      `UPDATE mp_match_events
          SET digest = ?, state_digest = ?, signer = ?, signature = ?
        WHERE match_id = ? AND sequence = ?`,
    );
    let previous = last?.digest ?? null;
    let sequence = lastSequence;
    let state = this.stateAt(matchId, sequence, previous);
    for (const row of added) {
      if (row.sequence !== sequence + 1) break;
      const event = parseEvent(row);
      const digest = matchEventChainDigest(previous, event);
      if (state !== undefined)
        state = this.tryStateAfter(matchId, state, event);
      const stateDigest = state ? digestRecordedState(state) : null;
      const signature = sign(
        null,
        matchEntrySigningBytes({
          headerDigest,
          sequence: row.sequence,
          digest,
          stateDigest,
        }),
        secret,
      ).toString('base64');
      prove.run(digest, stateDigest, signer, signature, matchId, row.sequence);
      previous = digest;
      sequence = row.sequence;
    }
    if (state && previous !== null) {
      this.held.set(matchId, { digest: previous, state });
    } else {
      this.held.delete(matchId);
    }
    this.db
      .prepare(
        'UPDATE mp_match_records SET last_sequence = ? WHERE match_id = ?',
      )
      .run(sequence, matchId);
  }

  /**
   * The state after `sequence`: null before the first entry, undefined when
   * the log cannot be played here. Folds the log only after a restart, a
   * rewind or a write by the other server module graph.
   */
  stateAt(
    matchId: string,
    sequence: number,
    digest: string | null,
  ): IGameState | null | undefined {
    if (digest === null) return null;
    const held = this.held.get(matchId);
    if (held?.digest === digest) return held.state;
    let state: IGameState | null | undefined = null;
    for (const row of this.entries(matchId, 0)) {
      if (row.sequence > sequence) break;
      state = this.tryStateAfter(matchId, state, parseEvent(row));
      if (state === undefined) break;
    }
    return state;
  }

  /** An event that cannot be played is still recorded, without a state. */
  tryStateAfter(
    matchId: string,
    before: IGameState | null,
    event: IGameEvent,
  ): IGameState | undefined {
    try {
      return stateAfter(matchId, before, event);
    } catch (error) {
      logger.warn(
        `[MatchRecord] match ${matchId}: no state after entry ${event.sequence}`,
        error,
      );
      return undefined;
    }
  }

  private signingKey(): {
    readonly signer: string;
    readonly secret: KeyObject;
  } {
    if (this.key) return this.key;
    const stored = this.db
      .prepare('SELECT public_key, private_key FROM mp_device_signing_key')
      .get() as { public_key: string; private_key: string } | undefined;
    if (stored) {
      this.key = {
        signer: stored.public_key,
        secret: createPrivateKey(stored.private_key),
      };
      return this.key;
    }
    const pair = generateKeyPairSync('ed25519');
    const signer = pair.publicKey
      .export({ format: 'der', type: 'spki' })
      .toString('base64');
    this.db
      .prepare(
        `INSERT INTO mp_device_signing_key
           (id, public_key, private_key, created_at) VALUES (1, ?, ?, ?)`,
      )
      .run(
        signer,
        pair.privateKey.export({ format: 'pem', type: 'pkcs8' }),
        new Date().toISOString(),
      );
    // Not kept yet: the transaction that made it may still roll back.
    return { signer, secret: pair.privateKey };
  }

  /** The digest stored with the newest entry, for the live game to compare. */
  lastState = (matchId: string): IMatchRecordState | null => {
    const row = this.db
      .prepare(
        `SELECT e.sequence, e.state_digest
           FROM mp_match_records r JOIN mp_match_events e
             ON e.match_id = r.match_id AND e.sequence = r.last_sequence
          WHERE r.match_id = ?`,
      )
      .get(matchId) as Pick<IEntryRow, 'sequence' | 'state_digest'> | undefined;
    return row?.state_digest
      ? { sequence: row.sequence, stateDigest: row.state_digest }
      : null;
  };

  /**
   * Reads the whole record and names the first entry that is missing, moved,
   * changed or not signed by the key it names. An intact record is also
   * played, to find the first entry this build understands differently.
   */
  check = (matchId: string): MatchRecordCheck => {
    const record = this.read(matchId);
    if (record === null) return { kind: 'unsigned' };
    return (
      damageIn(record) ?? {
        kind: 'intact',
        header: record.header,
        stateDiffersAt: this.firstOtherState(matchId, record.entries),
      }
    );
  };

  /**
   * What `check` finds wrong, or null; the battle is not played. A record
   * found intact is not checked again by this process while every value
   * `check` reads is the same; their digest is compared on each call. Damage
   * is never remembered.
   */
  recheck = (
    matchId: string,
  ): Extract<MatchRecordCheck, { kind: 'broken' }> | null => {
    const { row, entries, digest } = this.rowsWithDigest(matchId);
    if (this.intact.get(matchId) === digest) return null;
    const record = recordOf(row, entries);
    const damage = record && damageIn(record);
    if (damage) return damage;
    this.rememberIntact(matchId, digest);
    return null;
  };

  /**
   * Checks the record ahead of `recheck`, with the signatures on Node's
   * thread pool. It gives no verdict: it only remembers the digest of the
   * values it found intact, so `recheck` still judges a record that is
   * damaged or that changed while this ran. A record found intact before is
   * left to `recheck`, which only has to compare its digest.
   */
  checkAhead = (matchId: string): Promise<void> => {
    if (this.intact.has(matchId)) return Promise.resolve();
    const running = this.checking.get(matchId);
    if (running) return running;
    const check = this.checkInPool(matchId).finally(() =>
      this.checking.delete(matchId),
    );
    this.checking.set(matchId, check);
    return check;
  };

  private async checkInPool(matchId: string): Promise<void> {
    const { row, entries, digest } = this.rowsWithDigest(matchId);
    const record = recordOf(row, entries);
    if (record === null) return;
    const { header, lastSequence } = record;
    const headerDigest = matchRecordHeaderDigest(header);
    if (await isWholeRecordIntact(record.entries, headerDigest, lastSequence))
      this.rememberIntact(matchId, digest);
  }

  private rememberIntact(matchId: string, digest: string): void {
    if (this.intact.size >= REMEMBERED_CHECKS) this.intact.clear();
    this.intact.set(matchId, digest);
  }

  /** The rows `read` makes a record of, and a digest of all their values. */
  private rowsWithDigest(matchId: string): {
    readonly row: IRecordRow | undefined;
    readonly entries: readonly IEntryRow[];
    readonly digest: string;
  } {
    // One transaction, so both tables are read at the same moment.
    const [row, entries] = this.db.transaction(
      () => [this.recordRow(matchId), this.entries(matchId, 0)] as const,
    )();
    const digest = createHash('sha256')
      .update(JSON.stringify([row, entries]))
      .digest('base64');
    return { row, entries, digest };
  }

  /** What comes before the entry `check` names; null when nothing is wrong. */
  intactPart = (matchId: string): IIntactMatchPart | null => {
    const damage = this.check(matchId);
    const record = this.read(matchId);
    if (damage.kind !== 'broken' || !record) return null;
    const { sequence, message } = damage;
    return {
      header: record.header,
      sequence,
      message,
      events: record.entries
        .filter((entry) => entry.sequence < sequence)
        .map(({ event }) => event),
    };
  };

  /** The whole record as it is stored, or null for a match without one. */
  read = (matchId: string): IStoredMatchRecord | null => {
    const row = this.recordRow(matchId);
    return recordOf(row, row?.header_json ? this.entries(matchId, 0) : []);
  };

  /** Writes entries that already carry their proof behind the newest one. */
  add = (matchId: string, entries: readonly IProvenEntryRow[]): void => {
    const insert = this.db.prepare(
      `INSERT INTO mp_match_events
         (match_id, sequence, event_json, ${ENTRY_PROOF_COLUMNS})
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const entry of entries)
      insert.run(
        matchId,
        entry.sequence,
        entry.eventJson,
        entry.digest,
        entry.stateDigest,
        entry.signer,
        entry.signature,
      );
    this.db
      .prepare(
        `UPDATE mp_match_records SET last_sequence = last_sequence + ?
          WHERE match_id = ?`,
      )
      .run(entries.length, matchId);
  };

  private firstOtherState(
    matchId: string,
    entries: readonly IMatchRecordEntry[],
  ): number | null {
    const states: IGameState[] = [];
    for (const { event } of entries) {
      const state = this.tryStateAfter(
        matchId,
        states[states.length - 1] ?? null,
        event,
      );
      if (state === undefined) break;
      states.push(state);
    }
    const differs = (index: number): boolean => {
      const recorded = itemAt(entries, index).stateDigest;
      return (
        recorded !== null &&
        (states[index] === undefined ||
          digestRecordedState(states[index]) !== recorded)
      );
    };
    const last = entries.length - 1;
    if (last < 0) return null;
    if (!differs(last)) {
      const { digest } = itemAt(entries, last);
      if (digest !== null && states[last] !== undefined)
        this.held.set(matchId, { digest, state: states[last] });
      return null;
    }
    return entries.findIndex((_, index) => differs(index));
  }
}
