import type { IServerMessage } from '@/types/multiplayer/Protocol';

/**
 * A seated player drops and cold-rejoins a legacy (pre-version-4,
 * unsequenced) hosted battle in the middle of movement. The legacy opening
 * (one automatic initiative roll, no winner's order choice) and the move
 * already committed must survive the rejoin unchanged, the version-4-only
 * `Pass` must still be refused, and the legacy freedom to move units in
 * any order must still hold afterwards.
 *
 * Legacy movement is sealed from the other seat until the phase closes
 * (`sealedChoiceDelivery`), so the rejoined seat's history must not carry
 * the committed move until finalization, then carry it once. The
 * version-4 counterpart is `ServerMatchHost.sequencedRejoin`.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-server/spec.md
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import { makeMediumLaser } from '@/engine/__tests__/attackSessionFixtures';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';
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
  otherSeat,
  replayed,
  SEAT_OF,
  type IWireEvent,
} from './sequencedHost.test-helpers';

const MATCH_ID = 'legacy-turn-rejoin';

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

const makeLegacyHost = () =>
  createSequencedHost({
    matchId: MATCH_ID,
    createdAt: '2026-12-17T00:00:00.000Z',
    sequencedTurns: false,
    units: Object.entries(UNIT_SIDE).map(([id, side]) => ({
      id,
      side,
      position: DEPLOYED[id],
      weapons: [makeMediumLaser(`${id}-laser`)],
      armored: false,
    })),
  });

const submit = createIntentSender(MATCH_ID, 'legacy-rejoin', true);

function unitOf(event: IWireEvent | IGameEvent): string | undefined {
  return (event.payload as { readonly unitId?: string } | undefined)?.unitId;
}

const ownerOf = (unitId: string) => SEAT_OF[UNIT_SIDE[unitId]];

const positionOf = (host: ServerMatchHost, unitId: string) =>
  host.getSessionForTests().currentState.units[unitId]?.position;

/** Walk one hex toward the enemy from wherever the host deployed the unit. */
async function moveUnit(
  host: ServerMatchHost,
  playerId: string,
  unitId: string,
): Promise<readonly IServerMessage[]> {
  const position = positionOf(host, unitId);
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

function movementDeclaredFor(
  host: ServerMatchHost,
  unitId: string,
): IGameEvent {
  const event = host
    .getSessionForTests()
    .events.findLast(
      (e) => e.type === GameEventType.MovementDeclared && unitOf(e) === unitId,
    );
  if (event === undefined) throw new Error(`no move recorded for ${unitId}`);
  return event;
}

describe('legacy (unsequenced) hosted battle rejoin during movement', () => {
  beforeEach(() => {
    submit.reset();
  });

  it('keeps the legacy opening and committed move across a cold rejoin, refuses Pass, and still accepts an out-of-order move', async () => {
    const { host, sockets } = await makeLegacyHost();
    expect(host.getSessionForTests().currentState.sequencedTurns ?? false).toBe(
      false,
    );

    // Legacy opening: advancing rolls initiative and opens movement with
    // no pending winner's choice along the way.
    for (let step = 0; step < 4; step += 1) {
      if (host.getSessionForTests().currentState.phase === GamePhase.Movement)
        break;
      expect(pendingInitiativeWinner(host.getSessionForTests())).toBeNull();
      expect(
        errorCodes(await submit(host, 'pA', { kind: 'AdvancePhase' })),
      ).toEqual([]);
    }
    const opened = host.getSessionForTests();
    expect(opened.currentState.phase).toBe(GamePhase.Movement);
    expect(pendingInitiativeWinner(opened)).toBeNull();
    const roll = opened.events.find(
      (event) => event.type === GameEventType.InitiativeRolled,
    );
    expect([GameSide.Player, GameSide.Opponent]).toContain(
      opened.currentState.firstMover,
    );
    expect(roll?.payload).toMatchObject({
      movesFirst: opened.currentState.firstMover,
    });
    // The older roll records the order immediately in the same command.
    const order = opened.events[opened.events.indexOf(roll!) + 1];
    expect(order).toMatchObject({
      type: GameEventType.InitiativeOrderSet,
      payload: { firstMover: opened.currentState.firstMover },
    });

    // The first eligible unit's seat moves it.
    const first = activeUnit(host);
    const moverSeat = ownerOf(first);
    const dropperSeat = otherSeat(moverSeat);
    const from = positionOf(host, first);
    expect(errorCodes(await moveUnit(host, moverSeat, first))).toEqual([]);
    expect(positionOf(host, first)).not.toEqual(from);
    const firstMove = movementDeclaredFor(host, first);
    const movedTo = positionOf(host, first);

    // The other seat drops; the match holds and admits nothing meanwhile.
    const dropped = sockets.get(dropperSeat)!;
    const held = liveEvents(dropped);
    expect(held.map((event) => event.id)).toContain(roll!.id);
    expect(held.map((event) => event.id)).not.toContain(firstMove.id);
    host.detachSocket(dropped);
    await flushDrop();
    expect(host.isPausedForReconnect()).toBe(true);
    const pausedCount = host.getSessionForTests().events.length;
    expect(
      errorCodes(await submit(host, moverSeat, { kind: 'AdvancePhase' })),
    ).toEqual(['MATCH_PAUSED']);
    expect(host.getSessionForTests().events).toHaveLength(pausedCount);

    const beforeDead = dropped.sent.length;
    const rejoined = await coldJoin(host, MATCH_ID, dropperSeat);
    sockets.set(dropperSeat, rejoined);
    expect(host.isPausedForReconnect()).toBe(false);
    expect(host.getPendingPeersForTests()).toEqual([]);
    expect(dropped.sent.length).toBe(beforeDead);

    // Delivered history: the rejoin replay is exactly a fresh replay for
    // the seat, retains the roll and its automatic order together,
    // and keeps the sealed move private.
    const view = replayed(rejoined);
    const ids = view.map((event) => event.id);
    expect(ids).toEqual(await freshReplayIds(host, dropperSeat));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(held.map((event) => event.id)));
    expect(ids).toContain(roll!.id);
    expect(ids.indexOf(order.id)).toBe(ids.indexOf(roll!.id) + 1);
    expect(ids).not.toContain(firstMove.id);
    expect(await freshReplayIds(host, moverSeat)).toContain(firstMove.id);

    // Authority: still a legacy movement phase with the move applied.
    const recovered = host.getSessionForTests();
    expect(recovered.currentState.sequencedTurns ?? false).toBe(false);
    expect(recovered.currentState.phase).toBe(GamePhase.Movement);
    expect(recovered.currentState.firstMover).toBe(
      opened.currentState.firstMover,
    );
    expect(positionOf(host, first)).toEqual(movedTo);

    // Version-4-only Pass is refused for the rejoined seat's own unit and
    // records nothing.
    const remaining = Object.keys(UNIT_SIDE).filter((id) => id !== first);
    const ownRemaining = remaining.find((id) => ownerOf(id) === dropperSeat)!;
    const beforePass = host.getSessionForTests().events.length;
    const pass = { kind: 'Pass', unitId: ownRemaining } as const;
    expect(
      errorCodes(await submit(host, dropperSeat, pass)).length,
    ).toBeGreaterThan(0);
    expect(host.getSessionForTests().events).toHaveLength(beforePass);

    // Legacy order freedom: the unit the activation order lists LAST moves
    // before the one it lists next, which version 4 would refuse.
    const next = activeUnit(host);
    expect(remaining).toContain(next);
    const last = remaining.find((id) => id !== next)!;
    expect(errorCodes(await moveUnit(host, ownerOf(last), last))).toEqual([]);
    movementDeclaredFor(host, last);
    expect(errorCodes(await moveUnit(host, ownerOf(next), next))).toEqual([]);
    movementDeclaredFor(host, next);

    // Movement closes into the weapon phase, and the rejoined seat now
    // receives the first move exactly once, live.
    expect(
      errorCodes(await submit(host, moverSeat, { kind: 'AdvancePhase' })),
    ).toEqual([]);
    expect(host.getSessionForTests().currentState.phase).toBe(
      GamePhase.WeaponAttack,
    );
    const seen = [...replayed(rejoined), ...liveEvents(rejoined)].map(
      (event) => event.id,
    );
    expect(seen.filter((id) => id === firstMove.id)).toHaveLength(1);
    expect(liveEvents(dropped).map((event) => event.id)).not.toContain(
      firstMove.id,
    );
  });
});
