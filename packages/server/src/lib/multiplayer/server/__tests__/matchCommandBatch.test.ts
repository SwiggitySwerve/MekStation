/**
 * Across a restart the store recognises a repeated command and refuses its id
 * reused for other work.
 */

import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  IMatchCommandBatch,
  IMatchCommandReceipt,
} from '@/lib/multiplayer/server/matchCommandBatchTypes';

import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import { DurableMatchStore } from '../DurableMatchStore';

function makeMeta(matchId: string): IMatchMeta {
  const now = new Date().toISOString();
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 20 },
  };
}

function makeEvent(matchId: string, sequence: number): IGameEvent {
  return {
    id: `evt-${sequence}`,
    gameId: matchId,
    sequence,
    timestamp: '3025-01-01T00:00:00.000Z',
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Initiative,
    payload: { fromPhase: GamePhase.End, toPhase: GamePhase.Initiative },
  } as IGameEvent;
}

const RESTART_MATCH_ID = 'match-command-restart';

function makeRestartBatch(): IMatchCommandBatch {
  return {
    commandId: 'cmd-restart',
    actorId: 'p1',
    expectedRevision: 0,
    events: [
      Object.assign(makeEvent(RESTART_MATCH_ID, 0), {
        // Both turn markers accept {}, so the type-identity test below
        // can change only the type while keeping both events readable.
        type: GameEventType.TurnStarted,
        payload: {},
      }),
    ],
  };
}

function makeTemporaryDatabase(): {
  readonly directory: string;
  readonly file: string;
} {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'mekstation-command-batch-'),
  );
  return { directory, file: path.join(directory, 'matches.db') };
}

async function commitAndClose(
  file: string,
  batch: IMatchCommandBatch,
): Promise<IMatchCommandReceipt> {
  const first = new DurableMatchStore({ path: file });
  try {
    await first.createMatch(makeMeta(RESTART_MATCH_ID));
    const result = await first.appendCommandBatch(RESTART_MATCH_ID, batch);
    if (result.kind !== 'committed') {
      throw new Error(`Expected committed batch, received ${result.kind}`);
    }
    return result.receipt;
  } finally {
    first.close();
  }
}

/** The receipt format used before payload integrity was added. */
function oldFormatFingerprint(batch: IMatchCommandBatch): string {
  return [
    batch.commandId,
    batch.actorId,
    String(batch.expectedRevision),
    ...batch.events.map(
      (event) => `${event.sequence}:${event.id}:${event.type}`,
    ),
  ].join('|');
}

describe('durable command identity after restart', () => {
  let directory: string;
  let file: string;
  let reopened: DurableMatchStore | undefined;
  beforeEach(() => {
    ({ directory, file } = makeTemporaryDatabase());
  });
  afterEach(() => {
    reopened?.close();
    reopened = undefined;
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('returns the prior receipt field-for-field for an identical retry', async () => {
    const batch = makeRestartBatch();
    const priorReceipt = await commitAndClose(file, batch);
    reopened = new DurableMatchStore({ path: file });
    const retry = await reopened.appendCommandBatch(RESTART_MATCH_ID, batch);

    expect(retry).toEqual({
      kind: 'duplicate-command',
      receipt: priorReceipt,
    });
  });

  it('refuses a restarted retry whose command id is reused by another actor', async () => {
    const batch = makeRestartBatch();
    await commitAndClose(file, batch);
    reopened = new DurableMatchStore({ path: file });
    const result = await reopened.appendCommandBatch(RESTART_MATCH_ID, {
      ...batch,
      actorId: 'p2',
    });

    expect(result).toEqual({
      kind: 'integrity-conflict',
      commandId: batch.commandId,
    });
  });

  it('refuses a restarted retry whose command id carries a different payload', async () => {
    const batch = makeRestartBatch();
    await commitAndClose(file, batch);
    reopened = new DurableMatchStore({ path: file });
    const result = await reopened.appendCommandBatch(RESTART_MATCH_ID, {
      ...batch,
      events: [
        Object.assign(makeEvent(RESTART_MATCH_ID, 0), {
          type: GameEventType.TurnStarted,
          payload: { _type: 'turn_started' },
        }),
      ],
    });

    expect(result).toEqual({
      kind: 'integrity-conflict',
      commandId: batch.commandId,
    });
  });

  it('recognises an old-format persisted receipt after the fingerprint upgrade', async () => {
    const batch = makeRestartBatch();
    await commitAndClose(file, batch);
    const legacy = new Database(file);
    try {
      legacy
        .prepare(
          `UPDATE mp_command_receipts
           SET fingerprint = ?
           WHERE match_id = ? AND command_id = ?`,
        )
        .run(oldFormatFingerprint(batch), RESTART_MATCH_ID, batch.commandId);
    } finally {
      legacy.close();
    }

    reopened = new DurableMatchStore({ path: file });
    const retry = await reopened.appendCommandBatch(RESTART_MATCH_ID, batch);

    expect(retry.kind).toBe('duplicate-command');
    if (retry.kind !== 'duplicate-command') return;
    expect(retry.receipt.fingerprint).toBe(oldFormatFingerprint(batch));
  });
});
