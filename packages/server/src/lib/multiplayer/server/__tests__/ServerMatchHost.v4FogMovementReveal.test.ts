/**
 * A real version-4 (alternating) host with fog of war on, driven by real
 * intents. An enemy's committed route reaches a side that saw the whole of
 * it, and never one that did not: not at the lock, not when the phase closes,
 * and not on reconnect or replay.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IFogFramePayload, IFogView } from '@/types/gameplay/FogView';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { applyViewChanges } from '@/lib/battle-session/fogView/viewPatch';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  type IGameCreatedPayload,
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
import { quotingHead } from './viewerHead.test-helpers';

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

/** What a device is sent: the frames, live or replayed, in order. */
function frames(
  target: IRecordedSocket,
): Array<{ readonly delivery?: number; readonly frame: IFogFramePayload }> {
  return target.sent.flatMap((message) => {
    const sent = message as unknown as {
      readonly event?: { readonly payload: IFogFramePayload };
      readonly deliverySequence?: number;
      readonly events?: ReadonlyArray<{ readonly payload: IFogFramePayload }>;
      readonly deliverySequences?: readonly number[];
    };
    if (message.kind === 'Event')
      return [{ delivery: sent.deliverySequence, frame: sent.event!.payload }];
    if (message.kind !== 'ReplayChunk') return [];
    return sent.events!.map((event, index) => ({
      delivery: sent.deliverySequences?.[index],
      frame: event.payload,
    }));
  });
}

/** The events the frames show. */
function shown(target: IRecordedSocket): IGameEvent[] {
  return frames(target).flatMap(
    ({ frame }) => frame.events as readonly IGameEvent[],
  );
}

/** What the device holds after its frames. */
function viewOf(target: IRecordedSocket): IFogView {
  return frames(target).reduce<unknown>(
    (view, { frame }) => applyViewChanges(view, frame.changes),
    {},
  ) as IFogView;
}

const unitOf = (event: IGameEvent): string =>
  (event.payload as { readonly unitId: string }).unitId;

/** The units whose committed route the device was told. */
function routesOf(target: IRecordedSocket): string[] {
  return shown(target)
    .filter((event) => event.type === GameEventType.MovementDeclared)
    .map(unitOf)
    .sort();
}

type Step = Readonly<Record<string, readonly [number, Facing]>>;

/** One-hex step along r and the facing that leads with it. */
const STEP: Step = {
  'unit-one': [1, Facing.South],
  'unit-two': [1, Facing.South],
  'unit-far': [-1, Facing.North],
};

/** Every unit closes, so each one stays in sight for the whole of its move. */
const CLOSING: Step = {
  'unit-one': [-1, Facing.North],
  'unit-two': [1, Facing.South],
  'unit-far': [1, Facing.South],
};

const OWNER: Readonly<Record<string, string>> = {
  'unit-one': 'player-one',
  'unit-two': 'player-two',
  'unit-far': 'player-two',
};

/**
 * Deployment is fixed: player units on row +5, opponents on row -5, so
 * every pair starts exactly ten hexes apart, at the sensor baseline.
 * Each move steps one hex along r. With STEP, unit-one and unit-far
 * withdraw out of contact and unit-two advances and regains contact with
 * unit-one. The seeded opening moves unit-one, unit-two, unit-far.
 */
async function makeHost(
  scenario: 'reveal' | 'withdraw' = 'reveal',
  minefields?: IGameCreatedPayload['minefields'],
) {
  // In the duel, both units withdraw beyond contact. The mover has enough
  // MP to reach the other unit on turn two, even after turning around.
  const duel = scenario === 'withdraw';
  const radius = duel ? 14 : 12;
  const mover = adaptedUnit('unit-one', GameSide.Player, { q: 0, r: 0 });
  const legs = { left_leg: 20, right_leg: 20 };
  const playerUnits = [
    duel
      ? { ...mover, walkMP: 16, runMP: 24, armor: legs, structure: legs }
      : mover,
  ];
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
    minefields,
    hidden: { fogOfWar: true },
  });
  await Promise.resolve();
  await Promise.resolve();
  const playerOne = socket();
  const playerTwo = socket();
  const watcher = socket();
  await join(host, playerOne, 'player-one');
  await join(host, playerTwo, 'player-two');
  await join(host, watcher, 'watcher');
  return { host, store, playerOne, playerTwo, watcher };
}

/** What each player's device was sent, so its orders name what it saw. */
const devices = new Map<string, IRecordedSocket>();

async function join(
  host: ServerMatchHost,
  target: IRecordedSocket,
  playerId: string,
): Promise<void> {
  devices.set(playerId, target);
  await host.admitSocket(target, playerId, `connection-${playerId}`);
  await host.handleSessionJoin(
    target,
    playerId,
    undefined,
    MATCH_ID,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
}

async function intent(
  host: ServerMatchHost,
  playerId: string,
  intentId: string,
  action: IIntent['intent'],
): Promise<readonly IServerMessage[]> {
  return host.handleIntent(
    quotingHead(
      {
        kind: 'Intent',
        matchId: MATCH_ID,
        ts: nowIso(),
        playerId,
        intentId,
        intent: action,
      },
      devices.get(playerId)!.sent,
    ),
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
async function moveActive(
  host: ServerMatchHost,
  steps: Step = STEP,
): Promise<IGameEvent> {
  const live = host.getSessionForTests();
  const unitId = getActivePhaseUnitId(live);
  if (unitId === null || unitId === undefined) throw new Error('no mover');
  const position = live.currentState.units[unitId]?.position;
  if (position === undefined) throw new Error(`${unitId} has no position`);
  const [dr, facing] = steps[unitId] ?? [0, Facing.North];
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

/** A fresh join and a plain replay, each on its own socket. */
async function rejoin(
  host: ServerMatchHost,
  playerId: string,
): Promise<readonly IRecordedSocket[]> {
  const joined = socket();
  await join(host, joined, playerId);
  const replayed = socket();
  await host.sendReplay(replayed, 0, playerId);
  host.detachSocket(joined);
  return [joined, replayed];
}

describe('version-4 fog-on movement reveal through a real host', () => {
  it.each([
    // The routes told to [player one, player two, watcher]. unit-one withdrew
    // out of sight, so only its owner reads its route. unit-two ended in
    // sight but did not start there, and unit-far withdrew.
    [
      'a unit leaves or enters sight',
      STEP,
      [['unit-one'], ['unit-far', 'unit-two'], []],
    ],
    [
      'every unit stays in sight',
      CLOSING,
      [
        ['unit-far', 'unit-one', 'unit-two'],
        ['unit-far', 'unit-one', 'unit-two'],
        ['unit-far', 'unit-one', 'unit-two'],
      ],
    ],
  ])(
    'tells only the routes seen whole, live or on reconnect, when %s',
    async (_name, steps, expected) => {
      const { host, playerOne, playerTwo, watcher } = await makeHost();
      const members = [
        ['player-one', playerOne],
        ['player-two', playerTwo],
        ['watcher', watcher],
      ] as const;
      // Reconnect and replay serve exactly what live delivered, also while
      // movement is still open.
      const sameAfterReconnect = async (): Promise<void> => {
        for (const [playerId, target] of members) {
          for (const again of await rejoin(host, playerId)) {
            expect(shown(again)).toEqual(shown(target));
            expect(viewOf(again)).toEqual(viewOf(target));
          }
        }
      };
      await driveToMovement(host);
      expect(host.getSessionForTests().currentState.sequencedTurns).toBe(true);

      const moved: string[] = [];
      for (let step = 0; step < 3; step += 1) {
        expect(host.getSessionForTests().currentState.phase).toBe(
          GamePhase.Movement,
        );
        moved.push(unitOf(await moveActive(host, steps)));
        // Each route arrives at its own unit's lock, not at the phase close.
        members.forEach(([, target], index) => {
          expect(routesOf(target)).toEqual(
            expected[index]!.filter((id) => moved.includes(id)).sort(),
          );
        });
        await sameAfterReconnect();
      }
      expect([...moved].sort()).toEqual(['unit-far', 'unit-one', 'unit-two']);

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
      // The phase close neither repeats a route nor releases a hidden one.
      members.forEach(([, target], index) => {
        expect(routesOf(target)).toEqual(expected[index]);
        const delivery = frames(target).map((sent) => sent.delivery);
        expect(delivery).toEqual(
          delivery.map((_value, at) => (delivery[0] ?? 0) + at),
        );
      });
      await sameAfterReconnect();

      // Where player one has unit-far: its new hex only if it saw it go.
      const far = host.getSessionForTests().currentState.units['unit-far']!;
      const marked = (
        viewOf(playerOne).state.units as Record<string, typeof far>
      )['unit-far']?.position;
      if (expected[0]!.includes('unit-far'))
        expect(marked).toEqual(far.position);
      else expect(marked).not.toEqual(far.position);
    },
  );

  it('tells only the sender that an order was carried out', async () => {
    const { host, playerOne, playerTwo, watcher } = await makeHost();
    expect(host.getSessionForTests().config.fogOfWar).toBe(true);
    await driveToMovement(host);
    await moveActive(host);
    const confirmed = (target: IRecordedSocket) =>
      target.sent.flatMap((message) =>
        message.kind === 'IntentAck' ? [message.intentId] : [],
      );
    expect(confirmed(playerOne)).toContain('move-unit-one');
    for (const other of [playerTwo, watcher])
      expect(JSON.stringify(other.sent)).not.toContain('move-unit-one');
  });

  it('refuses a move onto a hidden enemy without revealing its identity or state', async () => {
    const { host, playerOne } = await makeHost('withdraw');
    const mover = 'unit-one';
    const hidden = 'unit-far';
    await driveToMovement(host);
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(mover);
    await moveActive(host);
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(hidden);
    await moveActive(host);
    await driveToMovement(host, 2);
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBe(mover);

    const before = host.getSessionForTests();
    const from = before.currentState.units[mover]!.position;
    const hiddenAt = before.currentState.units[hidden]!.position;
    // Precondition: the enemy is beyond the sensor baseline and player one
    // was never told its withdrawal, so it is hidden from player one.
    expect(hexDistance(from, hiddenAt)).toBeGreaterThan(10);
    expect(routesOf(playerOne)).not.toContain(hidden);
    expect(viewOf(playerOne).state.fogView).toMatchObject({
      contacts: { [hidden]: { seen: false } },
    });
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

  it('tells the other side only the field when a unit it cannot see walks over a mine and goes on', async () => {
    const { host, playerOne, playerTwo } = await makeHost('withdraw', {
      '-2,8': {
        type: 'conventional',
        density: 30,
        damagePerLeg: 1,
        hidden: true,
      },
    });
    const mover = 'unit-one';
    await driveToMovement(host);
    await moveActive(host);
    await moveActive(host);
    await driveToMovement(host, 2);
    const { units } = host.getSessionForTests().currentState;
    expect(units[mover]!.position).toEqual({ q: -2, r: 6 });
    // Hidden before it moves, and it only goes further away.
    expect(
      hexDistance(units[mover]!.position, units['unit-far']!.position),
    ).toBeGreaterThan(10);

    const walk = async (id: string, r: number) => {
      const told = frames(playerTwo).length;
      const view = viewOf(playerTwo);
      const reply = await intent(host, 'player-one', id, {
        kind: 'Move',
        unitId: mover,
        to: { q: -2, r },
        facing: Facing.South,
        movementType: 'walk',
      });
      expect(errors(reply)).toEqual([]);
      return { view, sent: frames(playerTwo).slice(told) };
    };

    const first = await walk('over-the-mine', 9);
    expect(shown(playerOne).map(({ type }) => type)).toContain(
      GameEventType.MovementInterrupted,
    );
    expect(
      host.getSessionForTests().currentState.units[mover]!.movingOnAfterFall,
    ).toMatchObject({ mine: true });
    expect(
      first.sent.flatMap(({ frame }) => frame.events as IGameEvent[]),
    ).toEqual([
      expect.objectContaining({ type: GameEventType.MinefieldChanged }),
    ]);
    const { state: before, ...restBefore } = first.view;
    const { state: after, ...restAfter } = viewOf(playerTwo);
    expect(restAfter).toEqual(restBefore);
    expect(after).toEqual({ ...before, minefields: after.minefields });
    expect(after.minefields).toHaveProperty(['-2,8']);

    const second = await walk('and-on', 11);
    expect(
      host.getSessionForTests().currentState.units[mover]!.position,
    ).toEqual({ q: -2, r: 11 });
    expect(
      second.sent.flatMap(({ frame }) => frame.events as IGameEvent[]),
    ).toEqual([]);
    // Whose turn it is now is no secret.
    const { fogView, ...rest } = viewOf(playerTwo).state;
    const { fogView: earlier, ...restEarlier } = second.view.state;
    expect(rest).toEqual(restEarlier);
    expect(fogView).toEqual({
      ...(earlier as object),
      activeSide: GameSide.Opponent,
      activeUnitId: 'unit-far',
    });

    const told = JSON.stringify([...first.sent, ...second.sent]);
    expect(told).not.toContain(mover);
    for (const again of await rejoin(host, 'player-two')) {
      expect(shown(again)).toEqual(shown(playerTwo));
      expect(viewOf(again)).toEqual(viewOf(playerTwo));
    }
  });
});
