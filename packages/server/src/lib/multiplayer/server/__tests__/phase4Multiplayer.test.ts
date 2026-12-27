/**
 * One 1v1 match, in process, from the lobby through a lost connection to a
 * concession: the outcome bus hears exactly one result.
 */

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { setImmediate as drainMicrotasks } from 'node:timers/promises';

import type { ICombatOutcomeReadyEvent } from '@/engine/combatOutcomeBus';
import type { IIntent } from '@/types/multiplayer/Protocol';

import {
  _resetCombatOutcomeBus,
  subscribeToCombatOutcome,
} from '@/engine/combatOutcomeBus';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  isolationAdaptedUnit,
  isolationGameUnit,
} from '@/lib/multiplayer/server/__tests__/matchIsolationFixtures';
import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GameSide,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { nowIso } from '@/types/multiplayer/Protocol';

import { recordingSocket, type IWireFrame } from './viewerHead.test-helpers';

// =============================================================================
// Host fixture
// =============================================================================

const HOST_PID = 'pid_capstone_host';
const OPP_PID = 'pid_capstone_opp';

/**
 * Build a `ServerMatchHost` for a 1v1 in `lobby` status with both seats
 * empty. The two mock clients then OccupySeat + SetReady through the
 * normal lobby intent path so the launch test exercises the full
 * state machine.
 */
async function makeLobbyHost(
  matchId: string,
): Promise<{ host: ServerMatchHost; store: InMemoryMatchStore }> {
  const store = new InMemoryMatchStore({ quiet: true });
  const now = new Date().toISOString();
  // Auto-occupy alpha-1 with the host so the lobby starts with one
  // seated player (matches the REST handler behavior).
  const seats = defaultSeats('1v1').map((s) =>
    s.slotId === 'alpha-1'
      ? {
          ...s,
          occupant: { playerId: HOST_PID, displayName: 'Host' },
          ready: false,
        }
      : s,
  );
  await store.createMatch({
    matchId,
    hostPlayerId: HOST_PID,
    playerIds: [HOST_PID],
    sideAssignments: [
      { playerId: HOST_PID, side: 'player' },
      { playerId: OPP_PID, side: 'opponent' },
    ],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '1v1',
    roomCode: 'ABC123',
    seats,
  });
  // Both sides must survive AdvancePhase so reconnect is tested before Concede.
  const player = isolationAdaptedUnit('capstone-player', GameSide.Player, {
    q: 0,
    r: -2,
  });
  const opponent = isolationAdaptedUnit(
    'capstone-opponent',
    GameSide.Opponent,
    { q: 0, r: 2 },
  );
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(7),
    grid: createMinimalGrid(4),
    playerUnits: [player],
    opponentUnits: [opponent],
    gameUnits: [
      isolationGameUnit(player.id, player.side),
      isolationGameUnit(opponent.id, opponent.side),
    ],
  });
  // Register player refs so OccupySeat resolves display names.
  host.registerPlayerRef({ playerId: HOST_PID, displayName: 'Host' });
  host.registerPlayerRef({ playerId: OPP_PID, displayName: 'Opp' });
  await host.whenOpeningSaved();
  return { host, store };
}

/**
 * Convenience: wrap an `IIntentPayload` into the full envelope shape
 * the host expects. Tests only care about `kind` + per-intent fields,
 * so we hide the boilerplate ts/matchId stamping here.
 */
function envelope(
  matchId: string,
  playerId: string,
  intent: IIntent['intent'],
): IIntent {
  return { kind: 'Intent', matchId, ts: nowIso(), playerId, intent };
}

// =============================================================================
// Test
// =============================================================================

describe('Phase 4 capstone — multiplayer end-to-end', () => {
  beforeEach(() => {
    _resetCombatOutcomeBus();
  });

  afterEach(() => {
    _resetCombatOutcomeBus();
  });

  it('runs the full launch -> intents -> drop+reconnect -> concede flow with the bus firing exactly once', async () => {
    // Subscribe to the bus FIRST so dedupe is provable: a single
    // counter across the whole test, asserted strictly == 1 at the end.
    let busFires = 0;
    const captured: ICombatOutcomeReadyEvent[] = [];
    const unsub = subscribeToCombatOutcome((evt) => {
      busFires += 1;
      captured.push(evt);
    });

    const { host, store } = await makeLobbyHost('match-capstone-1');
    const hostFrames: IWireFrame[] = [];
    const hostSock = recordingSocket(hostFrames);
    const oppSock = recordingSocket([]);
    host.attachSocket(hostSock, HOST_PID);
    host.attachSocket(oppSock, OPP_PID);

    // -- Stage 1: Launch path -------------------------------------------------
    // Opponent occupies bravo-1 and both players ready up.
    await host.handleIntent(
      envelope('match-capstone-1', OPP_PID, {
        kind: 'OccupySeat',
        slotId: 'bravo-1',
      }),
    );
    await host.handleIntent(
      envelope('match-capstone-1', HOST_PID, {
        kind: 'SetReady',
        slotId: 'alpha-1',
        ready: true,
      }),
    );
    await host.handleIntent(
      envelope('match-capstone-1', OPP_PID, {
        kind: 'SetReady',
        slotId: 'bravo-1',
        ready: true,
      }),
    );
    const launchOut = await host.handleIntent(
      envelope('match-capstone-1', HOST_PID, { kind: 'LaunchMatch' }),
    );

    // Assert the launch produced a LobbyUpdated with status='active'.
    expect(launchOut.find((m) => m.kind === 'LobbyUpdated')).toMatchObject({
      status: 'active',
    });
    const persistedMeta = await store.getMatchMeta('match-capstone-1');
    expect(persistedMeta.status).toBe('active');

    // -- Stage 2: Run a few engine intents -----------------------------------
    // AdvancePhase ticks the engine forward with both sides surviving.
    await host.handleIntent(
      envelope('match-capstone-1', HOST_PID, { kind: 'AdvancePhase' }),
    );

    // -- Stage 3: Drop opponent + reconnect with lastSeq ---------------------
    expect((await store.getMatchMeta('match-capstone-1')).status).toBe(
      'active',
    );
    expect(host.getSessionForTests().currentState.status).toBe(
      GameStatus.Active,
    );
    expect(busFires).toBe(0);
    const seqBeforeDrop = host.highestSeq();
    host.detachSocket(oppSock);
    // The pause follows a chain of async store reads; let all of it finish.
    await drainMicrotasks();
    expect(host.isPausedForReconnect()).toBe(true);
    // MatchPaused broadcast went to the surviving socket (host).
    const paused = hostFrames.find((s) => s.kind === 'MatchPaused');
    expect(paused).toBeDefined();

    // Reconnect: new socket, replay from lastSeq.
    const replayed: IWireFrame[] = [];
    const oppSock2 = recordingSocket(replayed);
    host.attachSocket(oppSock2, OPP_PID);
    await host.handleSessionJoin(
      oppSock2,
      OPP_PID,
      seqBeforeDrop,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    await Promise.resolve();
    // Replay envelopes go ONLY to the reconnecting socket.
    const replayKinds = replayed.map((s) => s.kind);
    expect(replayKinds).toContain('ReplayStart');
    expect(replayKinds).toContain('ReplayEnd');
    // MatchResumed broadcast on the host socket too.
    const resumed = hostFrames.find((s) => s.kind === 'MatchResumed');
    expect(resumed).toBeDefined();
    expect(host.isPausedForReconnect()).toBe(false);

    // -- Stage 4: Concede -> outcome bus fires --------------------------------
    // Concede ends the still-active match, lands GameEnded in the store, and
    // fires CombatOutcomeReady exactly once on the bus thanks to the
    // engine's `outcomePublished` guard + the host's
    // `hostOutcomePublished` mirror.
    await host.handleIntent(
      envelope('match-capstone-1', HOST_PID, {
        kind: 'Concede',
        side: 'player',
      }),
    );
    const persisted = await store.getEvents('match-capstone-1');
    expect(persisted.some((e) => e.type === GameEventType.GameEnded)).toBe(
      true,
    );

    // Bus assertion — strictly === 1, even though both engine + host
    // safety-net call sites could trip independently. The dedupe guard
    // (engine `outcomePublished` + host `hostOutcomePublished`) makes
    // this provable.
    //
    // Note: the outcome's `matchId` is the engine session UUID (built
    // by `createGameSession`), NOT the host's external `matchId`. The
    // campaign store keys off the engine UUID for outcome dedupe — see
    // Phase 3 round-trip wiring. Here we only assert the bus saw a
    // non-empty matchId, since the engine UUID isn't deterministic
    // across runs.
    expect(busFires).toBe(1);
    expect(captured[0].matchId.length).toBeGreaterThan(0);
    expect(captured[0].outcome.matchId.length).toBeGreaterThan(0);

    // Calling closeMatch should NOT re-publish (idempotency invariant).
    await host.closeMatch();
    expect(busFires).toBe(1);

    unsub();
  });
});
