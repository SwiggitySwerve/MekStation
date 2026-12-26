/**
 * ServerMatchHost — Wave 3a roll-arbitration integration test.
 *
 * Asserts the host:
 *   - Stamps captured d6 rolls onto the InitiativeRolled event when the
 *     player advances out of the Initiative phase.
 *   - Produces deterministic outputs given a fixed `diceSeed` (the
 *     `?seed=N` debug path).
 *   - Rejects intents whose payload smuggles dice fields with an
 *     `INVALID_INTENT` error with fixed, diagnostic-free wording.
 */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  type IGameUnit,
  type IInitiativeRolledPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { nowIso, type IIntent } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { quotingHead } from './viewerHead.test-helpers';

interface IRecordedSend {
  payload: string;
  parsed: { kind: string; matchId: string };
}

function makeMockSocket(): IMatchSocket & { sent: IRecordedSend[] } {
  const sent: IRecordedSend[] = [];
  return {
    send(data: string) {
      sent.push({
        payload: data,
        parsed: JSON.parse(data) as { kind: string; matchId: string },
      });
    },
    close() {},
    get readyState() {
      return 1;
    },
    sent,
  } as IMatchSocket & { sent: IRecordedSend[] };
}

async function bootHost(diceSeed?: number): Promise<{
  host: ServerMatchHost;
  store: InMemoryMatchStore;
}> {
  const store = new InMemoryMatchStore({ quiet: true });
  const matchId = `match-roll-${Math.random().toString(36).slice(2, 8)}`;
  const now = nowIso();
  await store.createMatch({
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1'],
    sideAssignments: [{ playerId: 'p1', side: 'player' }],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
  });
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [] as readonly IGameUnit[],
    diceSeed,
  });
  await Promise.resolve();
  await Promise.resolve();
  return { host, store };
}

afterEach(() => jest.restoreAllMocks());

describe('ServerMatchHost — Wave 3a roll arbitration', () => {
  it('stamps captured rolls onto InitiativeRolled when AdvancePhase fires from Initiative', async () => {
    const { host, store } = await bootHost();

    // Initial events are GameCreated + GameStarted (no rolls). The first
    // AdvancePhase from the Setup phase moves to Initiative; the second
    // call (Initiative → Movement) is what consumes dice via
    // rollInitiative.
    const advance = (): IIntent => ({
      kind: 'Intent',
      matchId: host.matchId,
      ts: nowIso(),
      playerId: 'p1',
      intent: { kind: 'AdvancePhase' },
    });

    // First AdvancePhase: Setup → Initiative (no dice).
    await host.handleIntent(advance());
    // Second AdvancePhase: Initiative → Movement (rollInitiative fires).
    await host.handleIntent(advance());

    const events = await store.getEvents(host.matchId);
    const initEvt = events.find(
      (e) => e.type === GameEventType.InitiativeRolled,
    );
    expect(initEvt).toBeDefined();
    if (!initEvt) return;
    const payload = initEvt.payload as IInitiativeRolledPayload;
    // Two 2d6 rolls = 4 individual d6 per attempt; a tie rolls all four again
    // (TurnOrdered.java:512-547).
    expect(payload.rolls).toBeDefined();
    expect((payload.rolls ?? []).length).toBeGreaterThanOrEqual(4);
    expect((payload.rolls ?? []).length % 4).toBe(0);
    if (payload.rolls) {
      for (const die of payload.rolls) {
        expect(die).toBeGreaterThanOrEqual(1);
        expect(die).toBeLessThanOrEqual(6);
      }
      // The last attempt decides: every earlier one is a tie, and the last
      // four dice reconstruct payload.playerRoll and payload.opponentRoll
      // (player's two dice first).
      const attempts = payload.rolls.length / 4;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        const [a, b, c, d] = payload.rolls.slice(attempt * 4, attempt * 4 + 4);
        if (attempt < attempts - 1) {
          expect(a + b).toBe(c + d);
        } else {
          expect([a + b, c + d]).toEqual([
            payload.playerRoll,
            payload.opponentRoll,
          ]);
          expect(a + b).not.toBe(c + d);
        }
      }
    }
  });

  it('produces deterministic InitiativeRolled output for the same diceSeed', async () => {
    const seed = 0xabcdef;
    const a = await bootHost(seed);
    const b = await bootHost(seed);

    const advance = (matchId: string): IIntent => ({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'p1',
      intent: { kind: 'AdvancePhase' },
    });

    await a.host.handleIntent(advance(a.host.matchId));
    await a.host.handleIntent(advance(a.host.matchId));
    await b.host.handleIntent(advance(b.host.matchId));
    await b.host.handleIntent(advance(b.host.matchId));

    const eventsA = await a.store.getEvents(a.host.matchId);
    const eventsB = await b.store.getEvents(b.host.matchId);
    const initA = eventsA.find((e) => e.type === GameEventType.InitiativeRolled)
      ?.payload as IInitiativeRolledPayload | undefined;
    const initB = eventsB.find((e) => e.type === GameEventType.InitiativeRolled)
      ?.payload as IInitiativeRolledPayload | undefined;
    expect(initA).toBeDefined();
    expect(initB).toBeDefined();
    expect(initA?.rolls).toEqual(initB?.rolls);
    expect(initA?.playerRoll).toBe(initB?.playerRoll);
    expect(initA?.opponentRoll).toBe(initB?.opponentRoll);
  });

  it('rejects an intent whose payload carries a forbidden dice field', async () => {
    const { host, store } = await bootHost();
    const socket = makeMockSocket();
    const otherSocket = makeMockSocket();
    expect(await host.admitSocket(socket, 'p1', 'conn-sender')).not.toBeNull();
    expect(
      await host.admitSocket(otherSocket, 'p1', 'conn-other'),
    ).not.toBeNull();
    // The sender joined as a client does, so its order quotes what it saw.
    await host.handleSessionJoin(
      socket,
      'p1',
      undefined,
      host.matchId,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    const seen = socket.sent.map((frame) => frame.parsed);
    socket.sent.length = 0;
    otherSocket.sent.length = 0;
    const eventsBefore = await store.getEvents(host.matchId);
    const refused = jest.spyOn(logger, 'warn').mockImplementation(() => {});

    // Hand-craft a malformed intent that bypasses the wire schema.
    // intentHasForbiddenDiceField runs server-side as defense in depth.
    const malformed = {
      kind: 'Intent',
      matchId: host.matchId,
      ts: nowIso(),
      playerId: 'p1',
      intentId: 'forged-dice',
      intent: {
        kind: 'AdvancePhase',
        rolls: [6, 6, 6, 6],
      },
    } as unknown as IIntent;

    const broadcasts = await host.handleIntent(
      quotingHead(malformed, seen),
      'conn-sender',
      'p1',
    );
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0].kind).toBe('Error');
    if (broadcasts[0].kind === 'Error') {
      expect(broadcasts[0].code).toBe('INVALID_INTENT');
      expect(broadcasts[0].reason).toBe('That order is not possible now.');
    }
    expect(socket.sent.map((frame) => frame.parsed)).toEqual(broadcasts);
    expect(otherSocket.sent).toEqual([]);
    expect(await store.getEvents(host.matchId)).toEqual(eventsBefore);
    expect(refused).toHaveBeenCalledWith(
      '[multiplayer] intent refused',
      expect.objectContaining({
        matchId: host.matchId,
        code: 'INVALID_INTENT',
        diagnostic: 'client-rolls-forbidden',
      }),
    );
  });

  it('does NOT stamp rolls onto deterministic intents (e.g., Concede)', async () => {
    const { host, store } = await bootHost();
    await host.handleIntent({
      kind: 'Intent',
      matchId: host.matchId,
      ts: nowIso(),
      playerId: 'p1',
      intent: { kind: 'Concede', side: 'player' },
    });
    const events = await store.getEvents(host.matchId);
    const ended = events.find((e) => e.type === GameEventType.GameEnded);
    expect(ended).toBeDefined();
    // GameEnded carries no `rolls` field — it's a deterministic event.
    expect(
      (ended?.payload as Record<string, unknown> | undefined)?.rolls,
    ).toBeUndefined();
  });
});
