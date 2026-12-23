/**
 * A real version-4 (alternating) host with fog of war on, driven through
 * the initiative roll, the first-mover choice, movement, each unit's lock
 * and the movement phase close. A committed move is delivered to an
 * opponent who can currently see the moving unit, and never to one who
 * cannot: not at the lock, not when the phase closes, and not on
 * reconnect or replay.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/specs/fog-of-war/spec.md
 * @spec openspec/specs/multiplayer-server/spec.md
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { nowIso } from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

// B14 seam: this suite pins the existing per-viewer fog filter beneath the
// B14 refusal. Production has no per-viewer reveal projection and refuses.
jest.mock('@/lib/multiplayer/server/fogMatchAdmission', () => ({
  ...jest.requireActual<
    typeof import('@/lib/multiplayer/server/fogMatchAdmission')
  >('@/lib/multiplayer/server/fogMatchAdmission'),
  noPerViewerRevealProjection: () => false,
  matchLacksRevealProjection: async () => false,
}));

const MATCH_ID = 'v4-fog-movement-reveal';

interface IRecordedSocket extends IMatchSocket {
  readonly sent: IServerMessage[];
}

function socket(): IRecordedSocket {
  const sent: IServerMessage[] = [];
  return {
    send(data: string) {
      sent.push(JSON.parse(data) as IServerMessage);
    },
    close() {},
    readyState: 1,
    sent,
  } as IRecordedSocket;
}

function adaptedUnit(
  id: string,
  side: GameSide,
  position: { readonly q: number; readonly r: number },
): IAdaptedUnit {
  return {
    id,
    side,
    position,
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  } as IAdaptedUnit;
}

function gameUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  } as IGameUnit;
}

type WireEvent = {
  readonly id?: string;
  readonly type?: string;
  readonly payload?: unknown;
};

function eventFrames(target: IRecordedSocket): Array<{
  readonly deliverySequence?: number;
  readonly event?: WireEvent;
}> {
  return target.sent.flatMap((message) =>
    message.kind === 'Event'
      ? [
          message as unknown as {
            readonly deliverySequence?: number;
            readonly event?: WireEvent;
          },
        ]
      : [],
  );
}

function replayedEvents(target: IRecordedSocket): WireEvent[] {
  return (
    target.sent as Array<{
      readonly kind?: string;
      readonly events?: WireEvent[];
    }>
  ).flatMap((message) =>
    message.kind === 'ReplayChunk' && Array.isArray(message.events)
      ? message.events
      : [],
  );
}

function liveCount(target: IRecordedSocket, id: string): number {
  return eventFrames(target).filter((frame) => frame.event?.id === id).length;
}

function declaredIds(events: readonly WireEvent[]): string[] {
  return events
    .filter((event) => event.type === GameEventType.MovementDeclared)
    .map((event) => event.id ?? '')
    .sort();
}

/** One-hex step along r and the facing that leads with it. */
const STEP: Readonly<Record<string, readonly [number, Facing]>> = {
  'unit-one': [1, Facing.South],
  'unit-two': [1, Facing.South],
  'unit-far': [-1, Facing.North],
};

const OWNER: Readonly<Record<string, string>> = {
  'unit-one': 'player-one',
  'unit-two': 'player-two',
  'unit-far': 'player-two',
};

/**
 * Deployment is fixed: player units on row +5, opponents on row -5, so
 * every pair starts exactly ten hexes apart, at the sensor baseline.
 * Each move steps one hex along r (see STEP): unit-one and unit-far
 * withdraw out of contact; unit-two advances and regains contact with
 * unit-one. The seeded opening moves unit-one, unit-two, unit-far.
 */
async function makeHost(scenario: 'reveal' | 'withdraw' = 'reveal') {
  // In the duel, both units withdraw beyond contact. The mover has enough
  // MP to reach the other unit on turn two, even after turning around.
  const duel = scenario === 'withdraw';
  const radius = duel ? 14 : 12;
  const mover = adaptedUnit('unit-one', GameSide.Player, { q: 0, r: 0 });
  const playerUnits = [duel ? { ...mover, walkMP: 16, runMP: 24 } : mover];
  const opponentUnits = (duel ? ['unit-far'] : ['unit-two', 'unit-far']).map(
    (id) => adaptedUnit(id, GameSide.Opponent, { q: 0, r: 0 }),
  );
  const store = new InMemoryMatchStore({ quiet: true });
  const now = '2026-12-16T00:00:00.000Z';
  await store.createMatch({
    matchId: MATCH_ID,
    hostPlayerId: 'player-one',
    playerIds: ['player-one', 'player-two'],
    sideAssignments: [
      { playerId: 'player-one', side: GameSide.Player },
      { playerId: 'player-two', side: GameSide.Opponent },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: radius, turnLimit: 5, fogOfWar: true },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      if (seat.slotId === 'alpha-1')
        return {
          ...seat,
          occupant: { playerId: 'player-one', displayName: 'Player one' },
        };
      if (seat.slotId === 'bravo-1')
        return {
          ...seat,
          occupant: { playerId: 'player-two', displayName: 'Player two' },
        };
      return seat;
    }),
  });
  const meta = await store.getMatchMeta(MATCH_ID);
  await store.updateMatchMeta(MATCH_ID, {
    seats: addSpectatorSeat(meta.seats ?? [], {
      playerId: 'watcher',
      displayName: 'Watcher',
    }),
  });
  const host = ServerMatchHost.create(MATCH_ID, store, {
    mapRadius: radius,
    turnLimit: 5,
    random: new SeededRandom(11),
    grid: createMinimalGrid(radius),
    playerUnits,
    opponentUnits,
    gameUnits: [...playerUnits, ...opponentUnits].map(({ id, side }) =>
      gameUnit(id, side),
    ),
    diceSeed: 11,
    sequencedTurns: true,
  });
  await Promise.resolve();
  await Promise.resolve();
  const playerOne = socket();
  const playerTwo = socket();
  const watcher = socket();
  host.attachSocket(playerOne, 'player-one');
  host.attachSocket(playerTwo, 'player-two');
  host.attachSocket(watcher, 'watcher');
  return { host, store, playerOne, playerTwo, watcher };
}

async function intent(
  host: ServerMatchHost,
  playerId: string,
  intentId: string,
  action: IIntent['intent'],
): Promise<readonly IServerMessage[]> {
  return host.handleIntent(
    {
      kind: 'Intent',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId,
      intentId,
      intent: action,
    },
    `connection-${playerId}`,
    playerId,
  );
}

function errors(messages: readonly IServerMessage[]) {
  return messages.filter((message) => message.kind === 'Error');
}

/** Reach the chosen movement window, passing intervening attacks. */
async function driveToMovement(host: ServerMatchHost, turn = 1): Promise<void> {
  for (let step = 0; step < 20; step += 1) {
    const live = host.getSessionForTests();
    if (
      live.currentState.phase === GamePhase.Movement &&
      live.currentState.turn === turn
    )
      return;
    const active = getActivePhaseUnitId(live);
    if (live.currentState.phase !== GamePhase.Movement && active) {
      const passed = await intent(
        host,
        OWNER[active]!,
        `pass-${turn}-${step}`,
        {
          kind: 'Pass',
          unitId: active,
        },
      );
      expect(errors(passed)).toEqual([]);
      continue;
    }
    const winner = pendingInitiativeWinner(live);
    const actor = winner === GameSide.Opponent ? 'player-two' : 'player-one';
    const messages = await intent(
      host,
      actor,
      `open-${turn}-${step}`,
      winner === null
        ? { kind: 'AdvancePhase' }
        : { kind: 'AdvancePhase', firstMover: GameSide.Player },
    );
    expect(errors(messages)).toEqual([]);
  }
  throw new Error(
    `version-4 fog match never reached movement: phase=${host.getSessionForTests().currentState.phase}`,
  );
}

/** Move the active unit one hex and return its committed declaration. */
async function moveActive(host: ServerMatchHost): Promise<IGameEvent> {
  const live = host.getSessionForTests();
  const unitId = getActivePhaseUnitId(live);
  if (unitId === null || unitId === undefined) throw new Error('no mover');
  const position = live.currentState.units[unitId]?.position;
  if (position === undefined) throw new Error(`${unitId} has no position`);
  const [dr, facing] = STEP[unitId] ?? [0, Facing.North];
  const messages = await intent(host, OWNER[unitId] ?? '', `move-${unitId}`, {
    kind: 'Move',
    unitId,
    to: { q: position.q, r: position.r + dr },
    facing,
    movementType: 'walk',
  });
  expect(errors(messages)).toEqual([]);
  const session = host.getSessionForTests();
  const move = session.events.findLast(
    (event) =>
      event.type === GameEventType.MovementDeclared &&
      (event.payload as { readonly unitId?: string }).unitId === unitId,
  );
  if (move === undefined) throw new Error(`no declaration for ${unitId}`);
  expect(
    session.events.some(
      (event) =>
        event.type === GameEventType.MovementLocked &&
        event.sequence > move.sequence &&
        (event.payload as { readonly unitId?: string }).unitId === unitId,
    ),
  ).toBe(true);
  return move;
}

async function rejoin(
  host: ServerMatchHost,
  playerId: string,
): Promise<{ readonly joined: WireEvent[]; readonly replay: WireEvent[] }> {
  const joinSocket = socket();
  host.attachSocket(joinSocket, playerId);
  await host.handleSessionJoin(
    joinSocket,
    playerId,
    undefined,
    MATCH_ID,
    0,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  const replaySocket = socket();
  await host.sendReplay(replaySocket, 0, playerId);
  host.detachSocket?.(joinSocket);
  return {
    joined: replayedEvents(joinSocket),
    replay: replayedEvents(replaySocket),
  };
}

describe('version-4 fog-on movement reveal through a real host', () => {
  it('reveals a visible committed route at its lock and never releases a hidden one, live or on reconnect', async () => {
    const { host, playerOne, playerTwo, watcher } = await makeHost();
    await driveToMovement(host);
    expect(host.getSessionForTests().currentState.sequencedTurns).toBe(true);

    const moves = new Map<string, IGameEvent>();
    // Delivered to player one / the watcher at each unit's own lock,
    // while movement is still open.
    const atLock = new Map<string, readonly [number, number, number]>();
    for (let step = 0; step < 3; step += 1) {
      expect(host.getSessionForTests().currentState.phase).toBe(
        GamePhase.Movement,
      );
      const move = await moveActive(host);
      const unitId = (move.payload as { readonly unitId: string }).unitId;
      moves.set(unitId, move);
      atLock.set(unitId, [
        liveCount(playerOne, move.id),
        liveCount(playerTwo, move.id),
        liveCount(watcher, move.id),
      ]);
    }
    expect([...moves.keys()].sort()).toEqual([
      'unit-far',
      'unit-one',
      'unit-two',
    ]);
    // [player one, player two, watcher]. unit-one withdrew out of contact
    // before its lock; unit-two advanced into contact; unit-far withdrew.
    expect(atLock.get('unit-one')).toEqual([1, 0, 0]);
    expect(atLock.get('unit-two')).toEqual([1, 1, 0]);
    expect(atLock.get('unit-far')).toEqual([0, 1, 0]);

    for (let step = 0; step < 3; step += 1) {
      if (host.getSessionForTests().currentState.phase !== GamePhase.Movement)
        break;
      await intent(host, 'player-one', `close-${step}`, {
        kind: 'AdvancePhase',
      });
    }
    expect(host.getSessionForTests().currentState.phase).not.toBe(
      GamePhase.Movement,
    );

    const far = moves.get('unit-far')!.id;
    const two = moves.get('unit-two')!.id;
    const one = moves.get('unit-one')!.id;
    // Phase close neither duplicates a lock reveal nor leaks a hidden route.
    // unit-two regained contact with unit-one, so player two now reads its
    // committed route; nobody but its owner reads unit-far's.
    expect([
      liveCount(playerOne, two),
      liveCount(playerOne, one),
      liveCount(playerOne, far),
    ]).toEqual([1, 1, 0]);
    expect([
      liveCount(playerTwo, two),
      liveCount(playerTwo, one),
      liveCount(playerTwo, far),
    ]).toEqual([1, 1, 1]);
    expect([
      liveCount(watcher, two),
      liveCount(watcher, one),
      liveCount(watcher, far),
    ]).toEqual([0, 0, 0]);
    // No hidden lock or route payload rides any other frame either.
    expect(JSON.stringify(eventFrames(playerOne))).not.toContain('unit-far');

    for (const target of [playerOne, playerTwo, watcher]) {
      const delivery = eventFrames(target).map(
        (frame) => frame.deliverySequence,
      );
      expect(delivery).toEqual(
        delivery.map((_value, index) => (delivery[0] ?? 0) + index),
      );
    }

    // Reconnect and replay serve exactly what live delivered.
    for (const [playerId, target] of [
      ['player-one', playerOne],
      ['player-two', playerTwo],
      ['watcher', watcher],
    ] as const) {
      const live = declaredIds(
        eventFrames(target).flatMap((frame) =>
          frame.event ? [frame.event] : [],
        ),
      );
      const { joined, replay } = await rejoin(host, playerId);
      expect(declaredIds(joined)).toEqual(live);
      expect(declaredIds(replay)).toEqual(live);
    }
  });

  it('keeps a hidden route sealed on reconnect while movement is still open', async () => {
    // Player one never reads unit-far's route. Player two never reads
    // unit-one's while movement is open: unit-one was out of contact at
    // its lock, and contact regained afterwards does not release it early
    // on reconnect when live delivery did not.
    const { host } = await makeHost();
    await driveToMovement(host);
    const moves: IGameEvent[] = [];
    while (
      host.getSessionForTests().currentState.phase === GamePhase.Movement &&
      getActivePhaseUnitId(host.getSessionForTests())
    ) {
      moves.push(await moveActive(host));
      const unitIds = moves.map(
        (move) => (move.payload as { readonly unitId: string }).unitId,
      );
      const one = await rejoin(host, 'player-one');
      const two = await rejoin(host, 'player-two');
      for (const events of [one.joined, one.replay]) {
        const ids = declaredIds(events);
        moves.forEach((move, index) => {
          expect(ids.includes(move.id)).toBe(unitIds[index] !== 'unit-far');
        });
      }
      for (const events of [two.joined, two.replay]) {
        const ids = declaredIds(events);
        moves.forEach((move, index) => {
          expect(ids.includes(move.id)).toBe(unitIds[index] !== 'unit-one');
        });
      }
      if (moves.length === 3) break;
    }
    expect(moves).toHaveLength(3);
  });

  it('refuses a move onto a hidden enemy without revealing its identity or state', async () => {
    const { host, playerOne } = await makeHost('withdraw');
    const mover = 'unit-one';
    const hidden = 'unit-far';
    await driveToMovement(host);
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(mover);
    await moveActive(host);
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(hidden);
    const hiddenRoute = await moveActive(host);
    await driveToMovement(host, 2);
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(mover);

    const before = host.getSessionForTests();
    const from = before.currentState.units[mover]!.position;
    const hiddenAt = before.currentState.units[hidden]!.position;
    // Precondition: the enemy is beyond the sensor baseline and player one
    // was never sent its withdrawal route, so it is hidden from player one.
    expect(hexDistance(from, hiddenAt)).toBeGreaterThan(10);
    expect(JSON.stringify(playerOne.sent)).not.toContain(hiddenRoute.id);
    const eventCount = before.events.length;
    const frameCount = playerOne.sent.length;

    const reply = await intent(host, 'player-one', 'move-onto-hidden', {
      kind: 'Move',
      unitId: mover,
      to: { q: hiddenAt.q, r: hiddenAt.r },
      facing: Facing.North,
      movementType: 'run',
    });

    const after = host.getSessionForTests();
    const appended = after.events.slice(eventCount);
    // Refused: nothing declared or locked, mover did not move.
    expect(
      appended.filter(
        (e) =>
          e.type === GameEventType.MovementDeclared ||
          e.type === GameEventType.MovementLocked,
      ),
    ).toEqual([]);
    expect(after.currentState.units[mover]!.position).toEqual(from);
    expect(after.currentState.units[hidden]!.position).toEqual(hiddenAt);
    const refusalSurface = [
      ...errors(reply),
      ...appended.filter((e) => e.type === GameEventType.MovementInvalid),
    ];
    expect(refusalSurface.length).toBeGreaterThan(0);

    // Nothing player one received for the refusal names the hidden enemy,
    // its pilot, or carries per-unit private state.
    const delivered = JSON.stringify([
      ...reply,
      ...playerOne.sent.slice(frameCount),
    ]);
    expect(delivered).not.toContain(hidden);
    expect(delivered).not.toContain(`${hidden}-pilot`);
    for (const key of ['"armor"', '"structure"', '"heat"', '"ammo"']) {
      expect(delivered).not.toContain(key);
    }
  });
});
