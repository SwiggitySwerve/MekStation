import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

/**
 * A seated player drops and rejoins a version-4 (alternating) hosted match
 * at the two points where the turn is held open waiting on one side: the
 * initiative winner's pending first-mover choice, and a movement phase in
 * which some units have locked and others have not yet moved.
 *
 * Each case drives a real `ServerMatchHost` through detach, reconnect
 * pause, `handleSessionJoin` and resume, then checks that the rejoined
 * seat sees exactly its own entitled history, nothing pending or unmoved
 * leaks, only the seat holding the decision can act, and the turn hands
 * off normally afterwards. Neighbouring suites cover sealed reveal on
 * replay with no drop (`sealedChoiceDelivery`), fog on reconnect
 * (`ServerMatchHost.v4FogMovementReveal`), seat authority with no drop
 * (`ServerMatchHostUnitOwnership`), and pause/resume with no turn
 * sequence (`reconnectionFlow`).
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import { makeMediumLaser } from '@/engine/__tests__/attackSessionFixtures';
import { ALL_AVAILABLE_WEAPONS } from '@/lib/multiplayer/gameIntentMap';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  type IGameEvent,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { ServerMatchHost } from '../ServerMatchHost';

import {
  activeUnit,
  coldJoin,
  createIntentSender,
  createSequencedHost,
  errorCodes,
  flushDrop,
  freshReplayIds,
  liveEvents,
  replayed,
  SEAT_OF,
  socket as recordedSocket,
  type IRecordedSocket,
  type IWireEvent,
} from './sequencedHost.test-helpers';

const MATCH_ID = 'v4-sequenced-rejoin';

type Hex = { readonly q: number; readonly r: number };

const UNIT_SIDE: Readonly<Record<string, GameSide>> = {
  'unit-A': GameSide.Player,
  'unit-A2': GameSide.Player,
  'unit-foe': GameSide.Opponent,
};
const DEPLOYED: Readonly<Record<string, Hex>> = {
  'unit-A': { q: 0, r: 0 },
  'unit-A2': { q: 2, r: 0 },
  'unit-foe': { q: 0, r: 3 },
};

/** `armored` gives full medium-mech locations, so melee damage publishes. */
const makeHost = (armored = false) =>
  createSequencedHost({
    matchId: MATCH_ID,
    createdAt: '2026-12-16T00:00:00.000Z',
    units: Object.entries(UNIT_SIDE).map(([id, side]) => ({
      id,
      side,
      position: DEPLOYED[id],
      weapons: [makeMediumLaser(`${id}-laser`)],
      armored,
    })),
  });

const submit = createIntentSender(MATCH_ID, 'rejoin');

/** Advance until the version-4 initiative winner owes the order choice. */
async function driveToPendingChoice(host: ServerMatchHost): Promise<GameSide> {
  for (let step = 0; step < 4; step += 1) {
    const winner = pendingInitiativeWinner(host.getSessionForTests());
    if (winner !== null) return winner;
    expect(
      errorCodes(await submit(host, 'pA', { kind: 'AdvancePhase' })),
    ).toEqual([]);
  }
  throw new Error('no pending initiative choice');
}

/**
 * Drop `playerId`'s socket, prove the hold, then cold-rejoin a fresh
 * socket (a new tab: no cursor, no last sequence) through the real
 * session-join path and prove the resume. Delivery-cursor tail resumes
 * are covered by `viewerCursorResume` and `replayResumeFromDeliveryCursor`.
 * Returns the frames the dropped socket had received live, and the new
 * socket.
 */
async function dropAndRejoin(
  host: ServerMatchHost,
  sockets: Map<string, IRecordedSocket>,
  playerId: string,
  whilePaused: () => Promise<void>,
): Promise<{
  readonly held: IWireEvent[];
  readonly rejoined: IRecordedSocket;
}> {
  const dropped = sockets.get(playerId)!;
  const held = liveEvents(dropped);
  expect(held.length).toBeGreaterThan(0);
  host.detachSocket(dropped);
  await flushDrop();
  expect(host.isPausedForReconnect()).toBe(true);
  expect(host.getPendingPeersForTests().map((peer) => peer.playerId)).toEqual([
    playerId,
  ]);
  await whilePaused();
  const before = dropped.sent.length;
  const rejoined = await coldJoin(host, MATCH_ID, playerId);
  expect(host.isPausedForReconnect()).toBe(false);
  expect(host.getPendingPeersForTests()).toEqual([]);
  sockets.set(playerId, rejoined);
  // The dead socket is never written to again.
  expect(dropped.sent.length).toBe(before);
  return { held, rejoined };
}

/**
 * The rejoin replay must equal a fresh replay for the same seat (nothing
 * missing, nothing extra, nothing twice) and still contain every frame
 * the seat had received live before the drop (nothing retracted).
 */
async function expectRecoveredView(
  host: ServerMatchHost,
  playerId: string,
  held: readonly IWireEvent[],
  rejoined: IRecordedSocket,
): Promise<IWireEvent[]> {
  const view = replayed(rejoined);
  const ids = view.map((event) => event.id);
  expect(ids).toEqual(await freshReplayIds(host, playerId));
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(expect.arrayContaining(held.map((event) => event.id)));
  return view;
}

function unitOf(event: IWireEvent | IGameEvent): string | undefined {
  return (event.payload as { readonly unitId?: string } | undefined)?.unitId;
}

async function moveUnit(
  host: ServerMatchHost,
  playerId: string,
  unitId: string,
): Promise<readonly IServerMessage[]> {
  const position =
    host.getSessionForTests().currentState.units[unitId]?.position;
  if (position === undefined) throw new Error(`${unitId} has no position`);
  const forward = UNIT_SIDE[unitId] === GameSide.Player ? -1 : 1;
  return submit(host, playerId, {
    kind: 'Move',
    unitId,
    to: { q: position.q, r: position.r + forward },
    facing: forward < 0 ? Facing.North : Facing.South,
    movementType: 'walk',
  });
}

describe('version-4 rejoin during a held turn', () => {
  beforeEach(() => {
    submit.reset();
  });

  it.each(['winner', 'loser'] as const)(
    'the initiative %s drops during the pending first-mover choice and the choice resumes with the winner only',
    async (who) => {
      const { host, sockets } = await makeHost();
      const winner = await driveToPendingChoice(host);
      const loser =
        winner === GameSide.Player ? GameSide.Opponent : GameSide.Player;
      const dropper = SEAT_OF[who === 'winner' ? winner : loser];
      const stayer = dropper === 'pA' ? 'pB' : 'pA';
      // The winner hands the first move to the loser, so the handoff below
      // crosses sides rather than following the default.
      const choice = { kind: 'AdvancePhase', firstMover: loser } as const;

      const { held, rejoined } = await dropAndRejoin(
        host,
        sockets,
        dropper,
        async () => {
          const held = host.getSessionForTests().events.length;
          expect(
            errorCodes(await submit(host, SEAT_OF[winner], choice)),
          ).toEqual(['MATCH_PAUSED']);
          expect(host.getSessionForTests().events).toHaveLength(held);
        },
      );

      // Recovery: still waiting on the same winner, no order recorded,
      // and the rejoined seat replays exactly what a fresh replay would
      // give it - no pending choice, nothing extra.
      const session = host.getSessionForTests();
      expect(session.currentState.phase).toBe(GamePhase.Initiative);
      expect(pendingInitiativeWinner(session)).toBe(winner);
      expect(session.currentState.firstMover).toBeUndefined();
      const view = await expectRecoveredView(host, dropper, held, rejoined);
      expect(
        view.some((event) => event.type === GameEventType.InitiativeRolled),
      ).toBe(true);
      expect(
        view.some((event) => event.type === GameEventType.InitiativeOrderSet),
      ).toBe(false);

      // Authority survives the rejoin: the loser still cannot choose.
      const beforeLoser = session.events.length;
      expect(
        errorCodes(await submit(host, SEAT_OF[loser], choice)).length,
      ).toBeGreaterThan(0);
      expect(host.getSessionForTests().events).toHaveLength(beforeLoser);

      // The winner's choice lands once for both live seats.
      expect(errorCodes(await submit(host, SEAT_OF[winner], choice))).toEqual(
        [],
      );
      expect(host.getSessionForTests().currentState.firstMover).toBe(loser);
      for (const playerId of [stayer, dropper]) {
        expect(
          liveEvents(sockets.get(playerId)!).filter(
            (event) => event.type === GameEventType.InitiativeOrderSet,
          ),
        ).toHaveLength(1);
      }

      // Handoff: the loser's unit is active and only the loser moves it.
      for (let step = 0; step < 2; step += 1) {
        if (host.getSessionForTests().currentState.phase === GamePhase.Movement)
          break;
        await submit(host, 'pA', { kind: 'AdvancePhase' });
      }
      expect(host.getSessionForTests().currentState.phase).toBe(
        GamePhase.Movement,
      );
      const first = activeUnit(host);
      expect(UNIT_SIDE[first]).toBe(loser);
      const beforeSteal = host.getSessionForTests().events.length;
      expect(
        errorCodes(await moveUnit(host, SEAT_OF[winner], first)).length,
      ).toBeGreaterThan(0);
      expect(host.getSessionForTests().events).toHaveLength(beforeSteal);
      expect(errorCodes(await moveUnit(host, SEAT_OF[loser], first))).toEqual(
        [],
      );
      expect(
        host.getSessionForTests().currentState.units[first]?.lockState,
      ).toBe(LockState.Locked);
    },
  );

  it('the seat owing the next move drops mid-movement and play hands off after rejoin without leaking unmoved units', async () => {
    const { host, sockets } = await makeHost();
    const winner = await driveToPendingChoice(host);
    expect(
      errorCodes(
        await submit(host, SEAT_OF[winner], {
          kind: 'AdvancePhase',
          firstMover: GameSide.Player,
        }),
      ),
    ).toEqual([]);
    for (let step = 0; step < 2; step += 1) {
      if (host.getSessionForTests().currentState.phase === GamePhase.Movement)
        break;
      await submit(host, 'pA', { kind: 'AdvancePhase' });
    }
    expect(host.getSessionForTests().currentState.phase).toBe(
      GamePhase.Movement,
    );

    // Partially submitted movement: one Player unit moved and locked.
    const firstUnit = activeUnit(host);
    expect(UNIT_SIDE[firstUnit]).toBe(GameSide.Player);
    expect(errorCodes(await moveUnit(host, 'pA', firstUnit))).toEqual([]);
    const firstMove = host
      .getSessionForTests()
      .events.findLast(
        (event) =>
          event.type === GameEventType.MovementDeclared &&
          unitOf(event) === firstUnit,
      )!;
    const next = activeUnit(host);
    expect(next).not.toBe(firstUnit);
    const nextSeat = SEAT_OF[UNIT_SIDE[next]];
    const otherSeat = nextSeat === 'pA' ? 'pB' : 'pA';
    const otherUnit = Object.keys(UNIT_SIDE).find(
      (unitId) => unitId !== firstUnit && unitId !== next,
    )!;

    const { held, rejoined } = await dropAndRejoin(
      host,
      sockets,
      nextSeat,
      async () => {
        const count = host.getSessionForTests().events.length;
        expect(errorCodes(await moveUnit(host, otherSeat, otherUnit))).toEqual([
          'MATCH_PAUSED',
        ]);
        expect(host.getSessionForTests().events).toHaveLength(count);
      },
    );

    // Recovery: the locked move is held once, nothing exists for the
    // two units still to move, and the view matches a fresh replay.
    const rejoinEvents = await expectRecoveredView(
      host,
      nextSeat,
      held,
      rejoined,
    );
    expect(
      rejoinEvents.filter((event) => event.id === firstMove.id),
    ).toHaveLength(1);
    const movementTypes = new Set<string>([
      GameEventType.MovementDeclared,
      GameEventType.MovementLocked,
    ]);
    for (const unitId of [next, otherUnit]) {
      expect(
        rejoinEvents.filter(
          (event) =>
            movementTypes.has(event.type ?? '') && unitOf(event) === unitId,
        ),
      ).toEqual([]);
    }
    expect(activeUnit(host)).toBe(next);
    expect(host.getSessionForTests().currentState.units[next]?.lockState).toBe(
      LockState.Pending,
    );

    // Authority: neither the other seat nor an out-of-turn unit can act.
    const beforeSteal = host.getSessionForTests().events.length;
    expect(
      errorCodes(await moveUnit(host, otherSeat, next)).length,
    ).toBeGreaterThan(0);
    expect(
      errorCodes(await moveUnit(host, otherSeat, otherUnit)).length,
    ).toBeGreaterThan(0);
    expect(host.getSessionForTests().events).toHaveLength(beforeSteal);

    // Handoff: the rejoined seat moves, the other seat sees it once at
    // the lock, and the turn passes on to the remaining unit.
    const otherSocket = sockets.get(otherSeat)!;
    expect(errorCodes(await moveUnit(host, nextSeat, next))).toEqual([]);
    const nextMove = host
      .getSessionForTests()
      .events.findLast(
        (event) =>
          event.type === GameEventType.MovementDeclared &&
          unitOf(event) === next,
      )!;
    expect(
      liveEvents(otherSocket).filter((event) => event.id === nextMove.id),
    ).toHaveLength(1);
    expect(
      liveEvents(rejoined).filter((event) => event.id === nextMove.id),
    ).toHaveLength(1);
    expect(activeUnit(host)).toBe(otherUnit);
    expect(
      errorCodes(
        await moveUnit(host, SEAT_OF[UNIT_SIDE[otherUnit]], otherUnit),
      ),
    ).toEqual([]);
    for (let step = 0; step < 2; step += 1) {
      if (host.getSessionForTests().currentState.phase !== GamePhase.Movement)
        break;
      await submit(host, 'pA', { kind: 'AdvancePhase' });
    }
    expect(host.getSessionForTests().currentState.phase).toBe(
      GamePhase.WeaponAttack,
    );
    // Every seat got each locked move once across the whole sequence.
    for (const target of [otherSocket, rejoined]) {
      const seen = [...replayed(target), ...liveEvents(target)].filter(
        (event) => event.type === GameEventType.MovementDeclared,
      );
      expect(new Set(seen.map((event) => event.id)).size).toBe(seen.length);
    }

    // Shooting after the rejoin: only the active unit's seat can order
    // fire, the order locks that unit without resolving any damage, and
    // the order stays sealed from the other seat, live and on a fresh
    // replay, while the weapon phase is open. The phase close is not
    // driven here: these minimal units carry no armor, so the damage it
    // resolves is not publishable.
    const DAMAGE_TYPES = new Set<string>([
      GameEventType.AttackResolved,
      GameEventType.DamageApplied,
    ]);
    const shooter = activeUnit(host);
    const shooterSeat = SEAT_OF[UNIT_SIDE[shooter]];
    const watcherSeat = shooterSeat === 'pA' ? 'pB' : 'pA';
    const target = Object.keys(UNIT_SIDE).find(
      (unitId) => UNIT_SIDE[unitId] !== UNIT_SIDE[shooter],
    )!;
    const fire: IIntent['intent'] = {
      kind: 'Attack',
      attackerId: shooter,
      targetId: target,
      weaponIds: [ALL_AVAILABLE_WEAPONS],
    };
    const beforeFireSteal = host.getSessionForTests().events.length;
    expect(
      errorCodes(await submit(host, watcherSeat, fire)).length,
    ).toBeGreaterThan(0);
    expect(host.getSessionForTests().events).toHaveLength(beforeFireSteal);

    expect(errorCodes(await submit(host, shooterSeat, fire))).toEqual([]);
    const fired = host.getSessionForTests();
    const order = fired.events.findLast(
      (event) =>
        event.type === GameEventType.AttackDeclared &&
        (event.payload as { readonly attackerId?: string }).attackerId ===
          shooter,
    )!;
    expect(order).toBeDefined();
    expect(fired.currentState.units[shooter]?.lockState).toBe(LockState.Locked);
    expect(
      fired.events.filter((event) => DAMAGE_TYPES.has(event.type)),
    ).toEqual([]);
    const watcherSocket = sockets.get(watcherSeat)!;
    expect(
      liveEvents(watcherSocket).filter((event) => event.id === order.id),
    ).toEqual([]);
    expect(
      liveEvents(sockets.get(shooterSeat)!).filter(
        (event) => event.id === order.id,
      ),
    ).toHaveLength(1);
    expect(await freshReplayIds(host, watcherSeat)).not.toContain(order.id);
    expect(await freshReplayIds(host, shooterSeat)).toContain(order.id);
  });
});

/**
 * Early physical window (version-battle-turn-sequence): the bootstrap
 * deploys unit-A at (-2,5), unit-A2 at (-1,5) and unit-foe at (-2,-4).
 * unit-foe walks south to (-2,0), unit-A runs into contact at (-2,1) and
 * charges before shooting, and unit-A2 walks one hex and stays out of
 * contact. unit-foe has no Street Fighter ability, so the early window
 * holds unit-A alone and the ordinary window holds unit-foe alone.
 */
const MELEE_PLAN: Readonly<
  Record<string, { readonly to: Hex; readonly type: 'run' | 'walk' }>
> = {
  'unit-A': { to: { q: -2, r: 1 }, type: 'run' },
  'unit-A2': { to: { q: -1, r: 4 }, type: 'walk' },
  'unit-foe': { to: { q: -2, r: 0 }, type: 'walk' },
};

function physical(
  attackerId: string,
  targetId: string,
  attackType: 'charge' | 'punch',
): IIntent['intent'] {
  return {
    kind: 'Physical',
    attackerId,
    targetId,
    attackType,
    ...(attackType === 'punch' ? { limb: 'rightArm' } : {}),
  } as IIntent['intent'];
}

function declaredBy(event: IWireEvent | IGameEvent): string | undefined {
  return (event.payload as { readonly attackerId?: string } | undefined)
    ?.attackerId;
}

/** One event frame a socket received, with its viewer delivery stamp. */
interface IStampedFrame {
  readonly id?: string;
  readonly type?: string;
  readonly delivery?: number;
  /** A live `Event` frame; false for a frame inside a `ReplayChunk`. */
  readonly live: boolean;
}

function stampedFrames(target: IRecordedSocket): IStampedFrame[] {
  return target.sent.flatMap((message): IStampedFrame[] => {
    const frame = message as {
      kind?: string;
      event?: IWireEvent;
      deliverySequence?: number;
      events?: IWireEvent[];
      deliverySequences?: number[];
    };
    if (frame.kind === 'Event' && frame.event)
      return [
        {
          id: frame.event.id,
          type: frame.event.type,
          delivery: frame.deliverySequence,
          live: true,
        },
      ];
    if (frame.kind === 'ReplayChunk' && Array.isArray(frame.events))
      return frame.events.map((event, index) => ({
        id: event.id,
        type: event.type,
        delivery: frame.deliverySequences?.[index],
        live: false,
      }));
    return [];
  });
}

/** The last viewer delivery number this socket holds: its resume cursor. */
function lastDeliveryCursor(target: IRecordedSocket): number {
  const stamps = stampedFrames(target).flatMap((frame) =>
    typeof frame.delivery === 'number' ? [frame.delivery] : [],
  );
  expect(stamps.length).toBeGreaterThan(0);
  return Math.max(...stamps);
}

/**
 * Drop `playerId`'s socket, prove the hold, then resume a new socket on
 * the dropped socket's own last delivery cursor through the real
 * session-join path (a reload that kept its cursor), and prove the
 * resume. The replay must carry only what the seat lacked: nothing it
 * held, every stamp past the cursor, and together with the held frames
 * everything a fresh replay would give it, each once.
 */
async function dropAndResumeFromCursor(
  host: ServerMatchHost,
  sockets: Map<string, IRecordedSocket>,
  playerId: string,
  whilePaused: () => Promise<void>,
): Promise<{
  readonly dropped: IRecordedSocket;
  readonly cursor: number;
  readonly resumed: IRecordedSocket;
}> {
  const dropped = sockets.get(playerId)!;
  const held = stampedFrames(dropped);
  const cursor = lastDeliveryCursor(dropped);
  host.detachSocket(dropped);
  await flushDrop();
  expect(host.isPausedForReconnect()).toBe(true);
  expect(host.getPendingPeersForTests().map((peer) => peer.playerId)).toEqual([
    playerId,
  ]);
  await whilePaused();
  const before = dropped.sent.length;
  const resumed = recordedSocket();
  host.attachSocket(resumed, playerId);
  await host.handleSessionJoin(
    resumed,
    playerId,
    undefined,
    MATCH_ID,
    cursor,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  await flushDrop();
  expect(host.isPausedForReconnect()).toBe(false);
  expect(host.getPendingPeersForTests()).toEqual([]);
  sockets.set(playerId, resumed);
  expect(dropped.sent.length).toBe(before);

  const heldIds = held.flatMap((frame) => (frame.id ? [frame.id] : []));
  const replay = stampedFrames(resumed).filter((frame) => !frame.live);
  for (const frame of replay) {
    expect(heldIds).not.toContain(frame.id);
    if (frame.delivery !== undefined)
      expect(frame.delivery).toBeGreaterThan(cursor);
  }
  const replayIds = replay.flatMap((frame) => (frame.id ? [frame.id] : []));
  const recovered = [...heldIds, ...replayIds];
  expect(new Set(recovered).size).toBe(recovered.length);
  expect(recovered).toEqual(
    expect.arrayContaining(await freshReplayIds(host, playerId)),
  );
  return { dropped, cursor, resumed };
}

/**
 * The ordinary-window reconnect resumes on a viewer delivery cursor, and
 * the late punch's resolution is delivered live once per viewer.
 * @spec openspec/specs/gm-authority-redaction/spec.md
 * @spec openspec/specs/multiplayer-server/spec.md
 */
describe('version-4 rejoin between the early and ordinary physical windows', () => {
  beforeEach(() => {
    submit.reset();
  });

  it.each(['attacker', 'defender'] as const)(
    'the %s seat drops after an early charge and the ordinary window runs without a second melee for the charger',
    async (who) => {
      const { host, sockets } = await makeHost(true);
      // The scripted burst outpaces a human seat; the per-connection limiter
      // has its own suite (IntentRateLimiter), so each intent starts fresh.
      const act = (playerId: string, action: IIntent['intent']) => {
        host.releaseConnection(`conn-${playerId}`);
        return submit(host, playerId, action);
      };
      const winner = await driveToPendingChoice(host);
      expect(
        errorCodes(
          await act(SEAT_OF[winner], {
            kind: 'AdvancePhase',
            firstMover: GameSide.Player,
          }),
        ),
      ).toEqual([]);
      for (let step = 0; step < 2; step += 1) {
        if (host.getSessionForTests().currentState.phase === GamePhase.Movement)
          break;
        await act('pA', { kind: 'AdvancePhase' });
      }
      for (
        let id = getActivePhaseUnitId(host.getSessionForTests()), guard = 0;
        id;
        id = getActivePhaseUnitId(host.getSessionForTests()), guard += 1
      ) {
        if (guard > 3) throw new Error(`${id} stays active`);
        const { to, type } = MELEE_PLAN[id];
        expect(
          errorCodes(
            await act(SEAT_OF[UNIT_SIDE[id]], {
              kind: 'Move',
              unitId: id,
              to,
              facing:
                UNIT_SIDE[id] === GameSide.Player ? Facing.North : Facing.South,
              movementType: type,
            }),
          ),
        ).toEqual([]);
      }

      // Movement closes into the early window, which holds the charger only.
      expect(errorCodes(await act('pA', { kind: 'AdvancePhase' }))).toEqual([]);
      let state = host.getSessionForTests().currentState;
      expect(state.phase).toBe(GamePhase.PhysicalAttack);
      expect(isEarlyPhysical(state)).toBe(true);
      expect(activeUnit(host)).toBe('unit-A');
      const beforeIllegal = host.getSessionForTests().events.length;
      expect(
        errorCodes(await act('pB', physical('unit-A', 'unit-foe', 'charge')))
          .length,
      ).toBeGreaterThan(0);
      expect(
        errorCodes(await act('pA', physical('unit-A', 'unit-foe', 'punch')))
          .length,
      ).toBeGreaterThan(0);
      expect(host.getSessionForTests().events).toHaveLength(beforeIllegal);

      expect(
        errorCodes(await act('pA', physical('unit-A', 'unit-foe', 'charge'))),
      ).toEqual([]);
      const charge = host
        .getSessionForTests()
        .events.findLast(
          (event) =>
            event.type === GameEventType.PhysicalAttackDeclared &&
            declaredBy(event) === 'unit-A',
        )!;
      expect(charge).toBeDefined();
      expect(getActivePhaseUnitId(host.getSessionForTests())).toBeNull();

      const dropper = who === 'attacker' ? 'pA' : 'pB';
      const stayer = dropper === 'pA' ? 'pB' : 'pA';
      const earlyDropped = sockets.get(dropper)!;
      const { held, rejoined } = await dropAndRejoin(
        host,
        sockets,
        dropper,
        async () => {
          const count = host.getSessionForTests().events.length;
          expect(
            errorCodes(await act(stayer, { kind: 'AdvancePhase' })),
          ).toEqual(['MATCH_PAUSED']);
          expect(host.getSessionForTests().events).toHaveLength(count);
        },
      );

      // Recovery: still the unresolved early window, and the rejoined seat
      // sees exactly a fresh replay's view, the charge at most once.
      state = host.getSessionForTests().currentState;
      expect(state.phase).toBe(GamePhase.PhysicalAttack);
      expect(isEarlyPhysical(state)).toBe(true);
      const view = await expectRecoveredView(host, dropper, held, rejoined);
      expect(
        view.filter((event) => event.id === charge.id).length,
      ).toBeLessThanOrEqual(1);
      expect(
        host
          .getSessionForTests()
          .events.filter(
            (e) => e.type === GameEventType.PhysicalAttackResolved,
          ),
      ).toEqual([]);

      // A fresh duplicate of the charge after the rejoin is refused from
      // the charger's own seat and records nothing.
      const beforeDuplicate = host.getSessionForTests().events.length;
      expect(
        errorCodes(await act('pA', physical('unit-A', 'unit-foe', 'charge')))
          .length,
      ).toBeGreaterThan(0);
      expect(host.getSessionForTests().events).toHaveLength(beforeDuplicate);

      // The early window resolves once, into the weapon phase, and both
      // live seats hold the charge and its resolution exactly once.
      expect(errorCodes(await act('pA', { kind: 'AdvancePhase' }))).toEqual([]);
      expect(host.getSessionForTests().currentState.phase).toBe(
        GamePhase.WeaponAttack,
      );
      const resolved = host
        .getSessionForTests()
        .events.filter((e) => e.type === GameEventType.PhysicalAttackResolved);
      expect(resolved).toHaveLength(1);
      for (const playerId of ['pA', 'pB']) {
        const seen = [
          ...replayed(sockets.get(playerId)!),
          ...liveEvents(sockets.get(playerId)!),
        ].map((event) => event.id);
        for (const id of [charge.id, resolved[0].id]) {
          expect(seen.filter((seenId) => seenId === id)).toHaveLength(1);
        }
      }
      // The charge's damage, once: nothing later in this test may add to it
      // until the ordinary window's own resolution.
      const damageIds = () =>
        host
          .getSessionForTests()
          .events.filter((e) => e.type === GameEventType.DamageApplied)
          .map((e) => e.id);
      const chargeDamage = damageIds();
      expect(new Set(chargeDamage).size).toBe(chargeDamage.length);

      // Everyone holds fire, then the ordinary window opens.
      for (
        let id = getActivePhaseUnitId(host.getSessionForTests()), guard = 0;
        id;
        id = getActivePhaseUnitId(host.getSessionForTests()), guard += 1
      ) {
        if (guard > 3) throw new Error(`${id} stays active`);
        expect(
          errorCodes(
            await act(SEAT_OF[UNIT_SIDE[id]], {
              kind: 'Pass',
              unitId: id,
            }),
          ),
        ).toEqual([]);
      }
      expect(errorCodes(await act('pA', { kind: 'AdvancePhase' }))).toEqual([]);
      state = host.getSessionForTests().currentState;
      expect(state.phase).toBe(GamePhase.PhysicalAttack);
      expect(isEarlyPhysical(state)).toBe(false);

      // The other seat now drops inside the ordinary window and resumes on
      // its own last delivery cursor; the window holds while it is away.
      const {
        dropped: windowDropped,
        cursor: windowCursor,
        resumed,
      } = await dropAndResumeFromCursor(host, sockets, stayer, async () => {
        const count = host.getSessionForTests().events.length;
        expect(
          errorCodes(await act(dropper, { kind: 'AdvancePhase' })),
        ).toEqual(['MATCH_PAUSED']);
        expect(host.getSessionForTests().events).toHaveLength(count);
      });
      state = host.getSessionForTests().currentState;
      expect(state.phase).toBe(GamePhase.PhysicalAttack);
      expect(isEarlyPhysical(state)).toBe(false);

      // After this rejoin too, a fresh duplicate charge is refused and no
      // damage has been added since the early window resolved.
      const beforeLateDuplicate = host.getSessionForTests().events.length;
      expect(
        errorCodes(await act('pA', physical('unit-A', 'unit-foe', 'charge')))
          .length,
      ).toBeGreaterThan(0);
      expect(host.getSessionForTests().events).toHaveLength(
        beforeLateDuplicate,
      );
      expect(damageIds()).toEqual(chargeDamage);

      // The charger has spent its melee: the ordinary window opens on
      // unit-foe, the only unit in contact that has not yet attacked, and
      // only its seat can act; the charger cannot declare again.
      expect(activeUnit(host)).toBe('unit-foe');
      const beforeSecond = host.getSessionForTests().events.length;
      expect(
        errorCodes(await act('pA', physical('unit-A', 'unit-foe', 'punch')))
          .length,
      ).toBeGreaterThan(0);
      expect(
        errorCodes(await act('pA', physical('unit-foe', 'unit-A', 'punch')))
          .length,
      ).toBeGreaterThan(0);
      expect(
        errorCodes(await act('pA', { kind: 'Pass', unitId: 'unit-foe' }))
          .length,
      ).toBeGreaterThan(0);
      expect(host.getSessionForTests().events).toHaveLength(beforeSecond);

      expect(
        errorCodes(await act('pB', physical('unit-foe', 'unit-A', 'punch'))),
      ).toEqual([]);
      if (getActivePhaseUnitId(host.getSessionForTests()) === 'unit-foe') {
        expect(
          errorCodes(await act('pB', { kind: 'Pass', unitId: 'unit-foe' })),
        ).toEqual([]);
      }
      expect(getActivePhaseUnitId(host.getSessionForTests())).toBeNull();

      const chargerDeclarations = host
        .getSessionForTests()
        .events.filter(
          (event) =>
            event.turn === state.turn &&
            event.type === GameEventType.PhysicalAttackDeclared &&
            declaredBy(event) === 'unit-A',
        );
      expect(chargerDeclarations.map((event) => event.id)).toEqual([charge.id]);

      // The ordinary window closes: the punch resolves once, the charge
      // does not resolve again, and the charge's damage is untouched.
      const beforeLate = host.getSessionForTests().events.length;
      expect(damageIds()).toEqual(chargeDamage);
      expect(errorCodes(await act('pA', { kind: 'AdvancePhase' }))).toEqual([]);
      const closed = host.getSessionForTests();
      expect(closed.currentState.phase).not.toBe(GamePhase.PhysicalAttack);
      const lateResolved = closed.events
        .slice(beforeLate)
        .filter((e) => e.type === GameEventType.PhysicalAttackResolved);
      expect(lateResolved.map((e) => declaredBy(e))).toEqual(['unit-foe']);
      const punch = lateResolved[0];
      const allDamage = damageIds();
      expect(allDamage.slice(0, chargeDamage.length)).toEqual(chargeDamage);
      expect(new Set(allDamage).size).toBe(allDamage.length);

      // Each viewer's current socket (one cold-rejoined, one resumed on its
      // cursor) receives the punch's resolution once, as a live frame under
      // a delivery number past everything it replayed; no replayed frame is
      // the resolution, and neither dead socket receives it.
      for (const playerId of ['pA', 'pB']) {
        const frames = stampedFrames(sockets.get(playerId)!);
        const live = frames.filter(
          (frame) => frame.live && frame.id === punch.id,
        );
        expect(live).toHaveLength(1);
        expect(
          frames.filter((frame) => !frame.live && frame.id === punch.id),
        ).toEqual([]);
        const stamp = live[0].delivery;
        expect(typeof stamp).toBe('number');
        for (const frame of frames.filter((f) => !f.live)) {
          if (frame.delivery !== undefined)
            expect(stamp).toBeGreaterThan(frame.delivery);
        }
      }
      expect(sockets.get(stayer)).toBe(resumed);
      expect(sockets.get(dropper)).toBe(rejoined);
      const resumedStamp = stampedFrames(resumed).find(
        (frame) => frame.live && frame.id === punch.id,
      )!.delivery!;
      expect(resumedStamp).toBeGreaterThan(windowCursor);
      for (const dead of [earlyDropped, windowDropped]) {
        expect(liveEvents(dead).map((event) => event.id)).not.toContain(
          punch.id,
        );
      }
    },
  );
});
