/**
 * Two copies of one match record: comparing them, and catching up from the
 * other one. The match is played through the real host into a database file;
 * the device that was away is a copy of that file from earlier in the match.
 */

import Database from 'better-sqlite3';
import {
  createPublicKey,
  generateKeyPairSync,
  sign,
  type KeyObject,
} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  IMatchRecordEntry,
  IMatchRecordStretch,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type {
  IGameCreatedPayload,
  IGameEvent,
  IMinefieldChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';

import { matchEventChainDigest } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents/movementDeclared';
import { createMinefieldChangedEvent } from '@/utils/gameplay/gameEvents/status';
import { createPhaseChangedEvent } from '@/utils/gameplay/gameEvents/turnPhase';
import { logger } from '@/utils/logger';

import type { ServerMatchHost } from '../ServerMatchHost';

import { DurableMatchStore } from '../DurableMatchStore';
import { compareMatchRecords, matchEntrySigningBytes } from '../matchRecord';
import { hiddenInformation } from '../matchRecordOpenness';
import { recoverActiveMatches } from '../MatchRecovery';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import {
  startRewindableDuel,
  WARM_RECONNECT_MATCH_ID as MATCH,
} from './warmReconnectMatch.test-helpers';

function copyOf(store: DurableMatchStore, from = 0): IMatchRecordStretch {
  const copy = store.copyMatchRecord(MATCH, from);
  if (copy.kind !== 'copy') throw new Error(copy.message);
  return copy;
}

const rowsOf = (store: DurableMatchStore): unknown[] =>
  store
    .getDatabase()
    .prepare(
      'SELECT * FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
    )
    .all(MATCH);

/** Signs `entries` again as one chain after `after`, with any device's key. */
function signedChain(
  headerDigest: string,
  after: IMatchRecordEntry,
  entries: readonly IMatchRecordEntry[],
  secret: KeyObject,
): IMatchRecordEntry[] {
  const signer = createPublicKey(secret)
    .export({ format: 'der', type: 'spki' })
    .toString('base64');
  let previous = after.digest;
  return entries.map((entry) => {
    const digest = matchEventChainDigest(previous, entry.event);
    previous = digest;
    const signature = sign(
      null,
      matchEntrySigningBytes({ ...entry, headerDigest, digest }),
      secret,
    ).toString('base64');
    return { ...entry, digest, signer, signature };
  });
}

/** Each device holds its own event journal beside its match file. */
const journalOf = (file: string): string => `${file}.journal`;

function useJournal(file: string): void {
  resetSQLiteService();
  getSQLiteService({ path: journalOf(file) }).initialize();
}

describe('passing a match record between two devices', () => {
  let root: string;
  let earlyFile: string;
  let fullFile: string;
  /** The device that leads the match, and the one that was away. */
  let leader: DurableMatchStore;
  let away: DurableMatchStore;
  let held: number;

  const openCopy = (file: string): DurableMatchStore => {
    const own = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'm.db');
    fs.copyFileSync(file, own);
    fs.copyFileSync(journalOf(file), journalOf(own));
    return new DurableMatchStore({ path: own });
  };
  const playOn = async (
    store: DurableMatchStore,
    play: (host: ServerMatchHost) => Promise<void>,
  ) => {
    useJournal(store.getDatabase().name);
    await play((await recoverActiveMatches(store)).hosts.get(MATCH)!);
  };
  const turns = createHostedTurnDriver(MATCH);

  beforeAll(async () => {
    jest.spyOn(logger, 'warn').mockImplementation(() => {});
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'match-exchange-'));
    earlyFile = path.join(root, 'early.db');
    fullFile = path.join(root, 'full.db');
    useJournal(earlyFile);
    const store = new DurableMatchStore({ path: earlyFile });
    await startRewindableDuel(store, true);
    // The device that was away has everything up to the closed phase.
    await turns.step(
      (await recoverActiveMatches(store)).hosts.get(MATCH)!,
      'play',
    );
    store.close();
    resetSQLiteService();
    fs.copyFileSync(earlyFile, fullFile);
    fs.copyFileSync(journalOf(earlyFile), journalOf(fullFile));
    const further = new DurableMatchStore({ path: fullFile });
    await playOn(further, async (host) => {
      await turns.driveTo(host, 'further', GamePhase.Initiative, 2);
      await turns.driveTo(host, 'further', GamePhase.Movement, 2);
    });
    further.close();
    resetSQLiteService();
  });

  beforeEach(() => {
    jest.spyOn(logger, 'warn').mockImplementation(() => {});
    jest.spyOn(logger, 'error').mockImplementation(() => {});
    leader = openCopy(fullFile);
    away = openCopy(earlyFile);
    held = rowsOf(away).length;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    leader.close();
    away.close();
    resetSQLiteService();
  });

  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  /** The away device takes none of `entries` and stays as it was. */
  const refuses = (
    entries: readonly IMatchRecordEntry[],
    expected: Record<string, unknown>,
  ) => {
    const before = rowsOf(away);
    const { headerDigest } = copyOf(away);
    expect(
      away.receiveMatchRecord(MATCH, { headerDigest, entries }),
    ).toMatchObject({ kind: 'refused', ...expected });
    expect(rowsOf(away)).toEqual(before);
    expect(away.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
  };

  it('catches up to the same record and can play on from it', async () => {
    expect(rowsOf(leader).length).toBeGreaterThan(held + 5);
    const comparison = compareMatchRecords(copyOf(away), copyOf(leader));
    expect(comparison).toEqual({ kind: 'behind', from: held });
    expect(compareMatchRecords(copyOf(leader), copyOf(away))).toEqual({
      kind: 'ahead',
      from: held,
    });

    expect(away.receiveMatchRecord(MATCH, copyOf(leader, held))).toEqual({
      kind: 'accepted',
      added: rowsOf(leader).length - held,
      stateDiffersAt: null,
    });

    expect(rowsOf(away)).toEqual(rowsOf(leader));
    expect(compareMatchRecords(copyOf(away), copyOf(leader))).toEqual({
      kind: 'same',
    });
    expect(away.checkMatchRecord(MATCH)).toMatchObject({
      kind: 'intact',
      stateDiffersAt: null,
    });
    await playOn(away, (host) => turns.step(host, 'after'));
    expect(away.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
  });

  it('takes entries it already has once, and nothing the second time', () => {
    const whole = copyOf(leader);
    expect(away.receiveMatchRecord(MATCH, whole)).toMatchObject({
      kind: 'accepted',
      added: whole.entries.length - held,
    });
    expect(away.receiveMatchRecord(MATCH, whole)).toMatchObject({
      kind: 'accepted',
      added: 0,
    });
    expect(rowsOf(away)).toEqual(rowsOf(leader));
  });

  it('names the entry from which two devices went on differently', async () => {
    await playOn(away, (host) => turns.step(host, 'other'));
    const before = rowsOf(away);
    expect(before.length).toBeGreaterThan(held);

    expect(compareMatchRecords(copyOf(away), copyOf(leader))).toEqual({
      kind: 'split',
      at: held,
    });
    expect(away.receiveMatchRecord(MATCH, copyOf(leader))).toMatchObject({
      kind: 'refused',
      reason: 'split',
      sequence: held,
    });
    expect(rowsOf(away)).toEqual(before);
  });

  it('refuses a changed event, state digest or signature', () => {
    const sent = copyOf(leader, held).entries;
    const at = 2;
    const change = (part: Partial<IMatchRecordEntry>) =>
      sent.map((entry, index) =>
        index === at ? { ...entry, ...part } : entry,
      );
    const { event } = sent[at];
    const sequence = held + at;

    refuses(change({ event: { ...event, turn: event.turn + 1 } }), {
      reason: 'changed',
      sequence,
    });
    refuses(change({ event: { ...event, payload: null } as never }), {
      reason: 'changed',
      sequence,
    });
    refuses(change({ stateDigest: 'another state' }), {
      reason: 'signature',
      sequence,
    });
    refuses(change({ signature: null }), { reason: 'signature', sequence });
  });

  it('refuses entries that are missing or out of order', () => {
    const sent = copyOf(leader, held).entries;

    refuses(sent.slice(1), { reason: 'missing', sequence: held });
    refuses(
      sent.filter((_, index) => index !== 2),
      { reason: 'missing', sequence: held + 2 },
    );
    refuses([sent[0], sent[2], sent[1], ...sent.slice(3)], {
      reason: 'moved',
      sequence: held + 1,
    });
  });

  it('refuses entries another device signed, though their chain is whole', () => {
    const { headerDigest, entries } = copyOf(leader);
    refuses(
      signedChain(
        headerDigest,
        entries[held - 1],
        entries.slice(held),
        generateKeyPairSync('ed25519').privateKey,
      ),
      { reason: 'foreign-key', sequence: held },
    );
  });

  it('refuses entries of a match with another first entry', () => {
    expect(
      away.receiveMatchRecord(MATCH, {
        ...copyOf(leader, held),
        headerDigest: 'another',
      }),
    ).toMatchObject({ kind: 'refused', reason: 'other-record' });
    expect(
      compareMatchRecords(copyOf(away), {
        ...copyOf(leader),
        headerDigest: 'another',
      }),
    ).toEqual({ kind: 'other-record' });
    expect(away.copyMatchRecord('unknown')).toMatchObject({
      kind: 'refused',
      reason: 'not-held',
    });
  });

  it('neither passes on nor extends a damaged copy', () => {
    const sent = copyOf(leader, held);
    away
      .getDatabase()
      .prepare('DELETE FROM mp_match_events WHERE sequence = 3')
      .run();
    const damaged = { kind: 'refused', reason: 'own-copy', sequence: 3 };
    expect(away.copyMatchRecord(MATCH)).toMatchObject(damaged);
    expect(away.receiveMatchRecord(MATCH, sent)).toMatchObject(damaged);
  });

  it('adds nothing when a write fails in the middle', () => {
    const before = rowsOf(away);
    const sent = copyOf(leader, held);
    away.getDatabase().exec(
      `CREATE TEMP TRIGGER stop BEFORE INSERT ON mp_match_events
         WHEN NEW.sequence = ${held + 3}
         BEGIN SELECT RAISE(ABORT, 'disk full'); END`,
    );
    expect(() => away.receiveMatchRecord(MATCH, sent)).toThrow('disk full');
    expect(rowsOf(away)).toEqual(before);

    away.getDatabase().exec('DROP TRIGGER stop');
    expect(away.receiveMatchRecord(MATCH, sent)).toMatchObject({
      kind: 'accepted',
    });
    expect(rowsOf(away)).toEqual(rowsOf(leader));
  });

  it('has the old record when the computer stops in the middle', () => {
    const before = rowsOf(away);
    const file = away.getDatabase().name;
    const cuts: string[] = [];
    // What a power cut leaves: the files on disk as each entry is written.
    away.getDatabase().function('cut_power', () => {
      const cut = path.join(root, `cut-${cuts.length}.db`);
      for (const suffix of ['', '-wal'])
        fs.copyFileSync(file + suffix, cut + suffix);
      cuts.push(cut);
      return null;
    });
    away.getDatabase().exec(
      `CREATE TEMP TRIGGER power AFTER INSERT ON mp_match_events
         BEGIN SELECT cut_power(); END`,
    );
    const sent = copyOf(leader, held);
    away.receiveMatchRecord(MATCH, sent);

    expect(cuts).toHaveLength(sent.entries.length);
    const cut = new DurableMatchStore({ path: cuts[3] });
    try {
      expect(rowsOf(cut)).toEqual(before);
      expect(cut.receiveMatchRecord(MATCH, sent)).toMatchObject({
        kind: 'accepted',
      });
      expect(rowsOf(cut)).toEqual(rowsOf(leader));
    } finally {
      cut.close();
    }
  });

  describe('hidden information', () => {
    const hidden = { kind: 'refused', reason: 'hidden-information' };

    const atlas = 'player-1-atlas-as7-d';
    const next = () => rowsOf(leader).length;
    /** What a device without this rule would send: every row it holds. */
    const everyEntry = (): IMatchRecordEntry[] =>
      (rowsOf(leader) as Record<string, string>[]).map((row) => ({
        sequence: Number(row.sequence),
        event: JSON.parse(row.event_json),
        digest: row.digest,
        stateDigest: row.state_digest,
        signer: row.signer,
        signature: row.signature,
      }));
    const mines = (payload: Partial<IMinefieldChangedPayload>) =>
      leader.appendEvent(
        MATCH,
        createMinefieldChangedEvent(MATCH, next(), 2, GamePhase.Movement, {
          operation: 'set',
          hex: { q: 0, r: 0 },
          reason: 'scenario_setup',
          ...payload,
        }),
      );

    it('keeps the record of a match with fog of war where it is', () => {
      const sent = copyOf(leader, held);
      const before = rowsOf(away);
      for (const store of [leader, away])
        store
          .getDatabase()
          .prepare(
            `UPDATE mp_matches
                SET meta_json = json_set(meta_json, '$.config.fogOfWar', json('true'))`,
          )
          .run();

      const refusal = leader.copyMatchRecord(MATCH);
      expect(refusal).toMatchObject(hidden);
      expect(refusal).toHaveProperty(
        'message',
        expect.stringContaining('fog of war'),
      );
      expect(away.receiveMatchRecord(MATCH, sent)).toMatchObject(hidden);
      expect(rowsOf(away)).toEqual(before);
    });

    it('reads the fog rule from the signed opening too', () => {
      const [opening, ...rest] = copyOf(leader).entries;
      const { event } = opening;
      const payload = event.payload as IGameCreatedPayload;
      const fogged = {
        ...opening,
        event: {
          ...event,
          payload: {
            ...payload,
            config: { ...payload.config, fogOfWar: true },
          },
        },
      };
      const refusal = hiddenInformation([fogged, ...rest], undefined);
      expect(refusal).toMatchObject(hidden);
      expect(refusal?.message).toContain('fog of war');
    });

    it('stops before an order that has not been shown and sends it once it is', async () => {
      const at = next();
      await leader.appendEvent(
        MATCH,
        createMovementDeclaredEvent({
          gameId: MATCH,
          sequence: at,
          turn: 2,
          unitId: atlas,
          from: { q: 0, r: 0 },
          to: { q: 0, r: 0 },
          facing: Facing.North,
          movementType: MovementType.Stationary,
          mpUsed: 0,
          heatGenerated: 0,
        }),
      );

      expect(copyOf(leader).entries).toHaveLength(at);
      refuses(everyEntry(), { ...hidden, sequence: at });

      await leader.appendEvent(
        MATCH,
        createPhaseChangedEvent(
          MATCH,
          at + 1,
          2,
          GamePhase.Movement,
          GamePhase.WeaponAttack,
        ),
      );
      expect(copyOf(leader).entries).toHaveLength(at + 2);
      expect(away.receiveMatchRecord(MATCH, copyOf(leader))).toMatchObject({
        kind: 'accepted',
      });
      expect(rowsOf(away)).toEqual(rowsOf(leader));
    });

    it.each<[string, GameEventType, object]>([
      [
        'artillery that is still in the air',
        GameEventType.HexAttackDeclared,
        {
          attackerId: atlas,
          hex: { q: 3, r: 0 },
          targetKind: 'artillery',
          range: 20,
          weaponAttacks: [
            {
              weaponId: 'arrow-iv',
              weaponName: 'Arrow IV',
              damage: 20,
              heat: 10,
              landsTurn: 4,
            },
          ],
        },
      ],
      [
        'demolition charges',
        GameEventType.UnitOrderGiven,
        { unitId: atlas, order: 'lay-charges' },
      ],
    ])(
      'passes on an order for %s once the battle is over, and not before',
      async (_, type, payload) => {
        const at = next();
        await leader.appendEvent(MATCH, {
          ...createEventBase(MATCH, at, type, 2, GamePhase.WeaponAttack, atlas),
          payload,
        } as IGameEvent);
        await leader.appendEvent(
          MATCH,
          createPhaseChangedEvent(
            MATCH,
            at + 1,
            2,
            GamePhase.WeaponAttack,
            GamePhase.PhysicalAttack,
          ),
        );
        // Its phase is closed, and it is still nobody's but its side's.
        expect(copyOf(leader).entries).toHaveLength(at);
        refuses(everyEntry(), { ...hidden, sequence: at });

        await leader.appendEvent(
          MATCH,
          createGameEndedEvent(
            MATCH,
            at + 2,
            2,
            GamePhase.PhysicalAttack,
            GameSide.Player,
            'concede',
          ),
        );
        expect(copyOf(leader).entries).toHaveLength(at + 3);
        expect(away.receiveMatchRecord(MATCH, copyOf(leader))).toMatchObject({
          kind: 'accepted',
        });
        expect(rowsOf(away)).toEqual(rowsOf(leader));
      },
    );

    it('keeps hidden minefields back until they are shown', async () => {
      await mines({ minefield: { damagePerLeg: 6, hidden: true } });
      expect(leader.copyMatchRecord(MATCH)).toMatchObject(hidden);
      refuses(everyEntry(), hidden);

      await mines({ operation: 'reveal' });
      expect(away.receiveMatchRecord(MATCH, copyOf(leader))).toMatchObject({
        kind: 'accepted',
      });
    });
  });
});
