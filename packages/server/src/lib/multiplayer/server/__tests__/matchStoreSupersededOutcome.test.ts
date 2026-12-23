/**
 * A rewind that cuts the terminal command must take its combat result with
 * it, run against BOTH match stores.
 *
 * The reproduction: the terminal command committed its events and its
 * combat result in one transaction, a GM rewind then superseded the tail
 * including the terminal event, and the result stayed live in
 * mp_combat_outcome_outbox. The replacement branch could then never record
 * its own result (the one-result guard refused it), and post-verify or
 * restart publication would notify a result no live event supports.
 *
 * The durable store archives the cut result in
 * mp_combat_outcome_outbox_superseded, with every original field plus
 * superseded_at and superseded_from_sequence, inside the supersede
 * transaction. Coordinated outcome correction is a separate operation and
 * is covered by the correction saga suites. Every match here is active and
 * no campaign has a receipt for the result.
 *
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchCommandBatch } from '@/lib/multiplayer/server/matchCommandBatchTypes';

import {
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  COMPLETED_MATCH_RETENTION_MS,
  DurableMatchStore,
} from '../DurableMatchStore';
import {
  EVENTS_SUPERSEDED_TABLE,
  matchStoreNeedsSupersessionMigrate,
  migrateMatchStoreSupersession,
} from '../DurableMatchStore.supersede';
import { InMemoryMatchStore } from '../InMemoryMatchStore';

const AT = '2026-12-18T12:00:00.000Z';
const REWOUND_AT = '2026-12-18T12:05:00.000Z';
const LATER_AT = '2026-12-18T12:10:00.000Z';
const MATCH_ID = 'superseded-outcome-1';
const OUTCOME_TABLE = 'mp_combat_outcome_outbox';
const OUTCOME_ARCHIVE_TABLE = 'mp_combat_outcome_outbox_superseded';
/** First sequence of the terminal command. */
const CUT = 2;
/** One past the terminal command's last event. */
const HEAD = 4;

function meta(): IMatchMeta {
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5 },
  };
}

function phaseEvent(sequence: number, id = `evt-${sequence}`): IGameEvent {
  return {
    id,
    gameId: MATCH_ID,
    sequence,
    type: GameEventType.PhaseChanged,
    timestamp: AT,
    turn: 1,
    phase: GamePhase.Movement,
    payload: { fromPhase: GamePhase.Initiative, toPhase: GamePhase.Movement },
  } as unknown as IGameEvent;
}

function endedEvent(sequence: number, id = `evt-${sequence}`): IGameEvent {
  return {
    id,
    gameId: MATCH_ID,
    sequence,
    type: GameEventType.GameEnded,
    timestamp: AT,
    turn: 1,
    phase: GamePhase.End,
    payload: { winner: 'player', reason: 'destruction' },
  } as unknown as IGameEvent;
}

function outcome(capturedAt: string): ICombatOutcome {
  return {
    version: 1,
    matchId: MATCH_ID,
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {} as ICombatOutcome['report'],
    unitDeltas: [],
    capturedAt,
  };
}

const PREFIX: IMatchCommandBatch = {
  commandId: 'cmd-prefix',
  actorId: 'p1',
  expectedRevision: 0,
  events: [phaseEvent(0), phaseEvent(1)],
};

/** The terminal command the rewind cuts: a final move and the game end. */
const TERMINAL: IMatchCommandBatch = {
  commandId: 'cmd-terminal',
  actorId: 'p1',
  expectedRevision: CUT,
  events: [phaseEvent(2), endedEvent(3)],
  combatOutcome: {
    outcomeId: 'outcome-original',
    outcomeVersion: 1,
    outcome: outcome(AT),
  },
};

/** A different ending written on the replacement branch. */
const REPLACEMENT_TERMINAL: IMatchCommandBatch = {
  commandId: 'cmd-terminal-replacement',
  actorId: 'p2',
  expectedRevision: CUT,
  events: [endedEvent(2, 'evt-2-replacement-end')],
  combatOutcome: {
    outcomeId: 'outcome-replacement',
    outcomeVersion: 1,
    outcome: outcome(LATER_AT),
  },
};

type Store = DurableMatchStore | InMemoryMatchStore;

describe.each([
  ['InMemoryMatchStore', (): Store => new InMemoryMatchStore({ quiet: true })],
  [
    'DurableMatchStore',
    (): Store => new DurableMatchStore({ path: ':memory:' }),
  ],
] as const)('%s superseded combat result', (_name, build) => {
  let store: Store;

  beforeEach(async () => {
    store = build();
    await store.createMatch(meta());
    expect((await store.appendCommandBatch(MATCH_ID, PREFIX)).kind).toBe(
      'committed',
    );
    expect((await store.appendCommandBatch(MATCH_ID, TERMINAL)).kind).toBe(
      'committed',
    );
  });

  afterEach(() => {
    if (store instanceof DurableMatchStore) store.close();
  });

  async function liveSequences(): Promise<number[]> {
    return (await store.getEvents(MATCH_ID)).map((row) => row.sequence);
  }

  it('records the terminal result beside the terminal command', async () => {
    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
      matchId: MATCH_ID,
      outcomeId: 'outcome-original',
      outcomeVersion: 1,
      publishedAt: null,
    });
  });

  it('removes the live result when the cut includes the terminal event', async () => {
    await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);

    expect(await liveSequences()).toEqual([0, 1]);
    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();
  });

  it('removes a result whose notification was already attempted', async () => {
    await store.markCombatOutcomePublished(MATCH_ID, 'outcome-original');
    expect((await store.getCombatOutcomeOutbox(MATCH_ID))?.publishedAt).toEqual(
      expect.any(String),
    );

    await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);

    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();
  });

  it('removes the result when the cut lands on the terminal event itself', async () => {
    await store.supersedeFrom(MATCH_ID, CUT + 1, REWOUND_AT);

    expect(await liveSequences()).toEqual([0, 1, 2]);
    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();
  });

  it('keeps the result for an empty tail and stays a no-op when repeated', async () => {
    await store.supersedeFrom(MATCH_ID, HEAD, REWOUND_AT);
    await store.supersedeFrom(MATCH_ID, HEAD, LATER_AT);

    expect(await liveSequences()).toEqual([0, 1, 2, 3]);
    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
      outcomeId: 'outcome-original',
      publishedAt: null,
    });
  });

  it('keeps the result when the cut only removes events after the terminal command', async () => {
    expect(
      (
        await store.appendCommandBatch(MATCH_ID, {
          commandId: 'cmd-after-terminal',
          actorId: 'p1',
          expectedRevision: HEAD,
          events: [phaseEvent(HEAD)],
        })
      ).kind,
    ).toBe('committed');

    await store.supersedeFrom(MATCH_ID, HEAD, REWOUND_AT);

    expect(await liveSequences()).toEqual([0, 1, 2, 3]);
    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
      outcomeId: 'outcome-original',
    });
  });

  it('is a no-op when the same cut runs again after the result was removed', async () => {
    await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);
    await store.supersedeFrom(MATCH_ID, CUT, LATER_AT);

    expect(await liveSequences()).toEqual([0, 1]);
    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();
  });

  it('accepts a fresh terminal result on the replacement branch', async () => {
    await store.markCombatOutcomePublished(MATCH_ID, 'outcome-original');
    await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);

    const replacement = await store.appendCommandBatch(
      MATCH_ID,
      REPLACEMENT_TERMINAL,
    );

    expect(replacement.kind).toBe('committed');
    expect(await liveSequences()).toEqual([0, 1, 2]);
    const live = await store.getCombatOutcomeOutbox(MATCH_ID);
    expect(live).toMatchObject({
      matchId: MATCH_ID,
      outcomeId: 'outcome-replacement',
      outcomeVersion: 1,
      publishedAt: null,
    });
    expect(live?.outcome.capturedAt).toBe(LATER_AT);
  });

  it('still refuses a second result on the replacement branch', async () => {
    await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);
    await store.appendCommandBatch(MATCH_ID, REPLACEMENT_TERMINAL);

    await expect(
      store.appendCommandBatch(MATCH_ID, {
        commandId: 'cmd-terminal-second',
        actorId: 'p1',
        expectedRevision: CUT + 1,
        events: [endedEvent(CUT + 1, 'evt-3-second-end')],
        combatOutcome: {
          outcomeId: 'outcome-second',
          outcomeVersion: 1,
          outcome: outcome(LATER_AT),
        },
      }),
    ).rejects.toThrow('combat-outcome already exists');
    expect(await liveSequences()).toEqual([0, 1, 2]);
    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
      outcomeId: 'outcome-replacement',
    });
  });

  it('never replaces a retained result after a cut that kept the terminal command', async () => {
    await store.supersedeFrom(MATCH_ID, HEAD, REWOUND_AT);

    await expect(
      store.appendCommandBatch(MATCH_ID, {
        commandId: 'cmd-terminal-again',
        actorId: 'p2',
        expectedRevision: HEAD,
        events: [endedEvent(HEAD, 'evt-4-second-end')],
        combatOutcome: {
          outcomeId: 'outcome-intruder',
          outcomeVersion: 1,
          outcome: outcome(LATER_AT),
        },
      }),
    ).rejects.toThrow('combat-outcome already exists');
    expect(await liveSequences()).toEqual([0, 1, 2, 3]);
    expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
      outcomeId: 'outcome-original',
      outcome: { capturedAt: AT },
    });
  });
});

interface IArchivedOutcomeRow {
  readonly match_id: string;
  readonly outcome_id: string;
  readonly outcome_version: number;
  readonly outcome_json: string;
  readonly created_at: string;
  readonly published_at: string | null;
  readonly superseded_at: string;
  readonly superseded_from_sequence: number;
}

describe('DurableMatchStore superseded combat result archive', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'superseded-outcome-'));
    dbPath = path.join(dir, 'matches.db');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function withRaw<T>(read: (raw: Database.Database) => T): T {
    const raw = new Database(dbPath);
    try {
      return read(raw);
    } finally {
      raw.close();
    }
  }

  function archivedRows(): IArchivedOutcomeRow[] {
    return withRaw(
      (raw) =>
        raw
          .prepare(
            `SELECT * FROM ${OUTCOME_ARCHIVE_TABLE}
              WHERE match_id = ? ORDER BY rowid ASC`,
          )
          .all(MATCH_ID) as IArchivedOutcomeRow[],
    );
  }

  function liveOutcomeCount(): number {
    return withRaw(
      (raw) =>
        (
          raw
            .prepare(
              `SELECT COUNT(*) AS n FROM ${OUTCOME_TABLE} WHERE match_id = ?`,
            )
            .get(MATCH_ID) as { n: number }
        ).n,
    );
  }

  function tableExists(table: string): boolean {
    return withRaw(
      (raw) =>
        raw
          .prepare(
            `SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`,
          )
          .get(table) !== undefined,
    );
  }

  async function seedTerminalMatch(): Promise<{
    readonly createdAt: string;
    readonly publishedAt: string;
  }> {
    const store = new DurableMatchStore({ path: dbPath });
    try {
      await store.createMatch(meta());
      await store.appendCommandBatch(MATCH_ID, PREFIX);
      await store.appendCommandBatch(MATCH_ID, TERMINAL);
      await store.markCombatOutcomePublished(MATCH_ID, 'outcome-original');
      const live = await store.getCombatOutcomeOutbox(MATCH_ID);
      expect(live?.publishedAt).toEqual(expect.any(String));
      return { createdAt: live!.createdAt, publishedAt: live!.publishedAt! };
    } finally {
      store.close();
    }
  }

  it('prunes the archived result with its expired match even without cascades', async () => {
    await seedTerminalMatch();
    const store = new DurableMatchStore({ path: dbPath });
    try {
      await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);
      expect(archivedRows()).toHaveLength(1);
      await store.closeMatch(MATCH_ID);
      const closed = await store.getMatchMeta(MATCH_ID);
      store.getDatabase().pragma('foreign_keys = OFF');
      const expires =
        Date.parse(closed.updatedAt) + COMPLETED_MATCH_RETENTION_MS;
      expect(store.pruneExpiredMatches(expires)).toBe(0);
      expect(archivedRows()).toHaveLength(1);
      expect(store.pruneExpiredMatches(expires + 1)).toBe(1);
      expect(archivedRows()).toEqual([]);
    } finally {
      store.close();
    }
  });

  it('archives every original field with the cut stamp and survives a reopen', async () => {
    const seeded = await seedTerminalMatch();

    const rewinder = new DurableMatchStore({ path: dbPath });
    try {
      await rewinder.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);
    } finally {
      rewinder.close();
    }

    expect(liveOutcomeCount()).toBe(0);
    const rows = archivedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      match_id: MATCH_ID,
      outcome_id: 'outcome-original',
      outcome_version: 1,
      outcome_json: JSON.stringify(outcome(AT)),
      created_at: seeded.createdAt,
      published_at: seeded.publishedAt,
      superseded_at: REWOUND_AT,
      superseded_from_sequence: CUT,
    });
    expect(JSON.parse(rows[0].outcome_json)).toEqual(outcome(AT));

    const reopened = new DurableMatchStore({ path: dbPath });
    try {
      expect(await reopened.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();
      expect(
        (await reopened.getEvents(MATCH_ID)).map((row) => row.sequence),
      ).toEqual([0, 1]);
    } finally {
      reopened.close();
    }
  });

  it('archives the result only once across repeated and earlier cuts', async () => {
    await seedTerminalMatch();

    const store = new DurableMatchStore({ path: dbPath });
    try {
      await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);
      await store.supersedeFrom(MATCH_ID, CUT, LATER_AT);
      await store.supersedeFrom(MATCH_ID, 0, LATER_AT);
    } finally {
      store.close();
    }

    const rows = archivedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      superseded_at: REWOUND_AT,
      superseded_from_sequence: CUT,
    });
  });

  it('archives nothing for an empty tail or a cut after the terminal command', async () => {
    await seedTerminalMatch();

    const store = new DurableMatchStore({ path: dbPath });
    try {
      await store.supersedeFrom(MATCH_ID, HEAD, REWOUND_AT);
      await store.appendCommandBatch(MATCH_ID, {
        commandId: 'cmd-after-terminal',
        actorId: 'p1',
        expectedRevision: HEAD,
        events: [phaseEvent(HEAD)],
      });
      await store.supersedeFrom(MATCH_ID, HEAD, LATER_AT);
      expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
        outcomeId: 'outcome-original',
      });
    } finally {
      store.close();
    }

    expect(liveOutcomeCount()).toBe(1);
    expect(archivedRows()).toEqual([]);
  });

  it('keeps the archived original beside a fresh replacement result', async () => {
    await seedTerminalMatch();

    const store = new DurableMatchStore({ path: dbPath });
    try {
      await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);
      expect(
        (await store.appendCommandBatch(MATCH_ID, REPLACEMENT_TERMINAL)).kind,
      ).toBe('committed');
    } finally {
      store.close();
    }

    expect(archivedRows().map((row) => row.outcome_id)).toEqual([
      'outcome-original',
    ]);
    const reopened = new DurableMatchStore({ path: dbPath });
    try {
      expect(await reopened.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
        outcomeId: 'outcome-replacement',
        publishedAt: null,
      });
    } finally {
      reopened.close();
    }
  });

  it.each([OUTCOME_TABLE, 'mp_command_receipts'])(
    'rolls the whole cut back on a failed delete from %s',
    async (table) => {
      const seeded = await seedTerminalMatch();
      withRaw((raw) =>
        raw.exec(`
        CREATE TRIGGER forbid_outcome_delete
        BEFORE DELETE ON ${table}
        BEGIN
          SELECT RAISE(ABORT, 'forced outcome archive failure');
        END;
      `),
      );

      const store = new DurableMatchStore({ path: dbPath });
      try {
        await expect(
          store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT),
        ).rejects.toMatchObject({ message: 'forced outcome archive failure' });
        expect(
          (await store.getEvents(MATCH_ID)).map((row) => row.sequence),
        ).toEqual([0, 1, 2, 3]);
        expect(
          await store.getCommandReceipt(MATCH_ID, TERMINAL.commandId),
        ).not.toBeNull();
        expect(
          await store.hasSupersededCommand(MATCH_ID, TERMINAL.commandId),
        ).toBe(false);
        expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
          outcomeId: 'outcome-original',
          createdAt: seeded.createdAt,
          publishedAt: seeded.publishedAt,
        });
      } finally {
        store.close();
      }

      expect(archivedRows()).toEqual([]);
      expect(
        withRaw(
          (raw) =>
            (
              raw
                .prepare(
                  `SELECT COUNT(*) AS n FROM ${EVENTS_SUPERSEDED_TABLE} WHERE match_id = ?`,
                )
                .get(MATCH_ID) as { n: number }
            ).n,
        ),
      ).toBe(0);
    },
  );

  it('the supersession migration adds the archive table to an installed file', () => {
    new DurableMatchStore({ path: dbPath }).close();
    withRaw((raw) => {
      raw.exec(`DROP TABLE ${OUTCOME_ARCHIVE_TABLE}`);
      expect(matchStoreNeedsSupersessionMigrate(raw)).toBe(true);
      migrateMatchStoreSupersession(raw);
      expect(matchStoreNeedsSupersessionMigrate(raw)).toBe(false);
      migrateMatchStoreSupersession(raw);
    });
    expect(tableExists(OUTCOME_ARCHIVE_TABLE)).toBe(true);
  });

  it('opening an installed file without the archive table creates it and archives the next cut', async () => {
    const seeded = await seedTerminalMatch();
    withRaw((raw) => raw.exec(`DROP TABLE ${OUTCOME_ARCHIVE_TABLE}`));
    expect(tableExists(OUTCOME_ARCHIVE_TABLE)).toBe(false);

    const store = new DurableMatchStore({ path: dbPath });
    try {
      expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toMatchObject({
        outcomeId: 'outcome-original',
        publishedAt: seeded.publishedAt,
      });
      await store.supersedeFrom(MATCH_ID, CUT, REWOUND_AT);
      expect(await store.getCombatOutcomeOutbox(MATCH_ID)).toBeNull();
    } finally {
      store.close();
    }

    expect(archivedRows()).toEqual([
      expect.objectContaining({
        outcome_id: 'outcome-original',
        published_at: seeded.publishedAt,
        superseded_from_sequence: CUT,
      }),
    ]);
    // A second open must not try to create or alter the table again.
    expect(() => new DurableMatchStore({ path: dbPath }).close()).not.toThrow();
  });
});
