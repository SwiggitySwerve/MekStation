/**
 * A replayed intent never runs twice, also across a restart, so
 * `ServerMatchHost.recover` must rebuild the replay window from the stored
 * log. A journaled host acknowledges an exact resend; the older host, without
 * a journal, refuses it as a duplicate.
 */

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';

import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { rebuildSessionFromEvents } from '../MatchRecovery';
import { ServerMatchHost } from '../ServerMatchHost';
import { digestLockRoster } from './commandDigestLock.test-helpers';
import { quotingHead } from './viewerHead.test-helpers';

const MATCH_ID = 'match-intent-replay';

async function makeStore(journaled: boolean): Promise<IMatchStore> {
  // Only a durable store keeps a journal that a restart can read.
  const store = journaled
    ? new DurableMatchStore({ path: ':memory:' })
    : new InMemoryMatchStore({ quiet: true });
  const now = '2026-06-30T12:00:00.000Z';
  await store.createMatch({
    matchId: MATCH_ID,
    hostPlayerId: 'host-player',
    playerIds: ['host-player'],
    sideAssignments: [{ playerId: 'host-player', side: 'player' }],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
  });
  return store;
}

async function makeHost(store: IMatchStore): Promise<ServerMatchHost> {
  const host = ServerMatchHost.create(MATCH_ID, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    // A unit on each side: with none the first advance ends the game.
    gameUnits: digestLockRoster(),
  });
  await host.whenOpeningSaved();
  return host;
}

function intent(intentId: string): IIntent {
  return {
    kind: 'Intent',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId: 'host-player',
    intentId,
    intent: { kind: 'AdvancePhase' },
  } as unknown as IIntent;
}

function duplicateRefusals(
  messages: readonly IServerMessage[],
): readonly IServerMessage[] {
  return messages.filter(
    (message) =>
      message.kind === 'Error' && message.code === 'DUPLICATE_INTENT',
  );
}

/**
 * Rebuilds the host the way a server restart does: the stored log through
 * the server's recovery owner, then the host on its own dice.
 */
async function restart(store: IMatchStore): Promise<ServerMatchHost> {
  const events = await store.getEvents(MATCH_ID, 0);
  const session = await rebuildSessionFromEvents(MATCH_ID, events);
  return await ServerMatchHost.recover(MATCH_ID, store, session);
}

/**
 * The same order sent again by a client that joined this host: what the call
 * returned, and what its own socket was sent for it.
 */
async function resend(host: ServerMatchHost) {
  const frames: IServerMessage[] = [];
  const socket = {
    send: (data: string) => {
      frames.push(JSON.parse(data) as IServerMessage);
    },
    close: () => {},
    readyState: 1,
  };
  await host.admitSocket(socket, 'host-player', 'resend');
  await host.handleSessionJoin(
    socket,
    'host-player',
    undefined,
    MATCH_ID,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  const mark = frames.length;
  const returned = await host.handleIntent(
    quotingHead(intent('intent-1'), frames),
    'resend',
    'host-player',
  );
  return { returned, sent: frames.slice(mark) };
}

/** How the host answers an exact resend: an error, or an acknowledgement. */
function expectResendSettled(
  { returned, sent }: Awaited<ReturnType<typeof resend>>,
  journaled: boolean,
): void {
  expect(duplicateRefusals(returned)).toHaveLength(journaled ? 0 : 1);
  if (journaled)
    expect(sent).toEqual([
      expect.objectContaining({ kind: 'IntentAck', intentId: 'intent-1' }),
    ]);
}

describe.each([
  ['journaled host', true],
  ['host without a journal', false],
])('intent replay window, %s', (_label, journaled) => {
  beforeEach(() => {
    _setCombatJournalAuthorityModeForTests(journaled ? 'enabled' : 'off');
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });
  afterEach(() => {
    _setCombatJournalAuthorityModeForTests(null);
    resetSQLiteService();
  });

  it('refuses a replayed intent id and appends no event', async () => {
    const store = await makeStore(journaled);
    const host = await makeHost(store);

    await host.handleIntent(intent('intent-1'));
    const afterFirst = (await store.getEvents(MATCH_ID, 0)).length;

    const replayed = await resend(host);

    expectResendSettled(replayed, journaled);
    expect((await store.getEvents(MATCH_ID, 0)).length).toBe(afterFirst);
  });

  it('keeps refusing it after a restart', async () => {
    const store = await makeStore(journaled);
    const first = await makeHost(store);
    await first.handleIntent(intent('intent-1'));
    const beforeRestart = (await store.getEvents(MATCH_ID, 0)).length;

    const recovered = await restart(store);
    const replayed = await resend(recovered);

    expectResendSettled(replayed, journaled);
    expect((await store.getEvents(MATCH_ID, 0)).length).toBe(beforeRestart);
  });

  it('still accepts a fresh intent id after a restart', async () => {
    // The control for the case above.
    const store = await makeStore(journaled);
    const first = await makeHost(store);
    await first.handleIntent(intent('intent-1'));
    const beforeRestart = (await store.getEvents(MATCH_ID, 0)).length;

    const recovered = await restart(store);
    const accepted = await recovered.handleIntent(intent('intent-2'));

    expect(duplicateRefusals(accepted)).toHaveLength(0);
    expect((await store.getEvents(MATCH_ID, 0)).length).toBeGreaterThan(
      beforeRestart,
    );
  });
});
