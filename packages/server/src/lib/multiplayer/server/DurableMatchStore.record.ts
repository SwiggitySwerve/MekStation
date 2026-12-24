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
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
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
import { logger } from '@/utils/logger';

import {
  describeMatchRecord,
  digestRecordedState,
  matchEntrySigningBytes,
  matchRecordHeaderDigest,
} from './matchRecord';

/** The proof columns, on the live and on the superseded event table. */
export const ENTRY_PROOF_COLUMNS = 'digest, state_digest, signer, signature';

/**
 * The signing key stays with this computer: Export Data removes it from the
 * copy and an import keeps the one that was here (`dataExport.ts`).
 */
const MATCH_RECORD_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS mp_match_records (
    match_id       TEXT PRIMARY KEY,
    header_json    TEXT,
    last_sequence  INTEGER NOT NULL DEFAULT -1,
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS mp_device_signing_key (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    public_key   TEXT NOT NULL,
    private_key  TEXT NOT NULL,
    created_at   TEXT NOT NULL
  );
`;

/** Adds the proof columns and tables. Existing rows stay without a proof. */
export function migrateMatchRecords(
  db: Database.Database,
  eventTables: readonly string[],
): void {
  db.transaction(() => {
    db.exec(MATCH_RECORD_SCHEMA_SQL);
    for (const table of eventTables) {
      const present = new Set(
        (db.pragma(`table_info(${table})`) as { name: string }[]).map(
          ({ name }) => name,
        ),
      );
      for (const column of ENTRY_PROOF_COLUMNS.split(', ')) {
        if (!present.has(column))
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
      }
    }
  })();
}

/** An imported log was not written here, so its match loses its record. */
export function dropMatchRecord(db: Database.Database, matchId: string): void {
  db.prepare('DELETE FROM mp_match_records WHERE match_id = ?').run(matchId);
}

/** The record ends before the first row a rewind moved aside. */
export function cutMatchRecord(
  db: Database.Database,
  matchId: string,
  fromSequence: number,
): void {
  db.prepare(
    `UPDATE mp_match_records SET last_sequence = MIN(last_sequence, ?)
      WHERE match_id = ?`,
  ).run(fromSequence - 1, matchId);
}

interface IRecordRow {
  readonly header_json: string | null;
  readonly last_sequence: number;
}

interface IEntryRow {
  readonly sequence: number;
  readonly event_json: string;
  readonly digest: string | null;
  readonly state_digest: string | null;
  readonly signer: string | null;
  readonly signature: string | null;
}

interface IHeldState {
  /** Digest of the entry this state follows; it stands for the whole log. */
  readonly digest: string;
  readonly state: IGameState;
}

const parseEvent = (row: Pick<IEntryRow, 'event_json'>): IGameEvent =>
  JSON.parse(row.event_json) as IGameEvent;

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
   * left its lobby. Does nothing for a match without a record.
   */
  seal = (matchId: string): void => {
    const record = this.recordRow(matchId);
    if (record === undefined) return;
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
        'SELECT header_json, last_sequence FROM mp_match_records WHERE match_id = ?',
      )
      .get(matchId) as IRecordRow | undefined;
  }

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
  private stateAt(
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
  private tryStateAfter(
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
    const record = this.recordRow(matchId);
    if (!record?.header_json) return { kind: 'unsigned' };
    const header = JSON.parse(record.header_json) as IMatchRecordHeader;
    const rows = this.entries(matchId, 0);
    const events = rows.map(parseEvent);
    const broken = (
      problem: Extract<MatchRecordCheck, { kind: 'broken' }>['problem'],
      sequence: number,
      detail: string,
    ): MatchRecordCheck => ({
      kind: 'broken',
      problem,
      sequence,
      message: `Entry ${sequence} ${detail}.`,
    });

    let previous: string | null = null;
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if (row.sequence !== index) return broken('missing', index, 'is missing');
      if (events[index].sequence !== index)
        return broken(
          'moved',
          index,
          `holds what was written as entry ${events[index].sequence}`,
        );
      if (index > record.last_sequence || row.digest === null)
        return broken('changed', index, 'was added outside the game');
      const digest = matchEventChainDigest(previous, events[index]);
      if (digest !== row.digest)
        return broken('changed', index, 'was changed after it was written');
      previous = digest;
    }
    if (rows.length <= record.last_sequence)
      return broken('missing', rows.length, 'is missing');

    const headerDigest = matchRecordHeaderDigest(header);
    // The last signature of a signer covers all entries before it, so the
    // others are read only to name the first one that does not fit.
    const lastOfSigner = rows.filter(
      (row, index) => rows[index + 1]?.signer !== row.signer,
    );
    if (!lastOfSigner.every((row) => signatureFits(row, headerDigest))) {
      const { sequence } = rows.find(
        (row) => !signatureFits(row, headerDigest),
      )!;
      return broken('signature', sequence, 'does not fit its signature');
    }
    return {
      kind: 'intact',
      header,
      stateDiffersAt: this.firstOtherState(matchId, rows, events),
    };
  };

  private firstOtherState(
    matchId: string,
    rows: readonly IEntryRow[],
    events: readonly IGameEvent[],
  ): number | null {
    const states: IGameState[] = [];
    for (const event of events) {
      const state = this.tryStateAfter(
        matchId,
        states[states.length - 1] ?? null,
        event,
      );
      if (state === undefined) break;
      states.push(state);
    }
    const differs = (index: number): boolean => {
      const recorded = rows[index].state_digest;
      return (
        recorded !== null &&
        (states[index] === undefined ||
          digestRecordedState(states[index]) !== recorded)
      );
    };
    const last = rows.length - 1;
    if (last < 0) return null;
    if (!differs(last)) {
      const digest = rows[last].digest;
      if (digest !== null && states[last] !== undefined)
        this.held.set(matchId, { digest, state: states[last] });
      return null;
    }
    return rows.findIndex((_, index) => differs(index));
  }
}

function signatureFits(row: IEntryRow, headerDigest: string): boolean {
  if (!row.signer || !row.signature || !row.digest) return false;
  try {
    return verify(
      null,
      matchEntrySigningBytes({
        headerDigest,
        sequence: row.sequence,
        digest: row.digest,
        stateDigest: row.state_digest,
      }),
      createPublicKey({
        key: Buffer.from(row.signer, 'base64'),
        format: 'der',
        type: 'spki',
      }),
      Buffer.from(row.signature, 'base64'),
    );
  } catch {
    // A signer or signature that is not even one.
    return false;
  }
}
