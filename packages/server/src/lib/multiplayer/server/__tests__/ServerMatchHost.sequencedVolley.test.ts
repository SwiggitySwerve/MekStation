/**
 * Networked counterpart of `InteractiveSession.sequencedVolley`: scenario
 * "Both sides declare lethal shots" through a real version-4 (alternating)
 * `ServerMatchHost`. Two armored shooters, each owned by its own seat,
 * declare mutually lethal fire through `handleIntent` in their own
 * activations. Each order stays sealed from the other seat (live, on a
 * fresh replay, and across a mid-volley drop and rejoin) until the final
 * firing order locks. The phase close resolves both shots, destroys both units and
 * ends the match once as a draw; every seat receives each shot, each
 * destruction and the end exactly once; and a fresh rejoin after the end
 * replays the same entitled history.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { SeededDiceRoller } from '@/lib/multiplayer/server/RollCapture';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  type IGameEndedPayload,
} from '@/types/gameplay';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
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
  SEATS,
} from './sequencedHost.test-helpers';

const MATCH_ID = 'v4-sequenced-volley';
const UNIT_SIDE: Readonly<Record<string, GameSide>> = {
  'unit-A': GameSide.Player,
  'unit-foe': GameSide.Opponent,
};
const seatOfUnit = (unitId: string) => SEAT_OF[UNIT_SIDE[unitId]];
const otherUnit = (unitId: string) =>
  Object.keys(UNIT_SIDE).find((id) => id !== unitId)!;
const weaponId = (unitId: string) => `${unitId}-lethal`;

/**
 * The pure volley's lethal shot (20 damage clears the 9 armor + 3
 * structure head), energy so no ammo bin is involved, with a short band
 * wide enough to cover the deployment gap after a one-hex walk.
 */
function lethalWeapon(unitId: string): IWeapon {
  return {
    id: weaponId(unitId),
    name: 'Lethal Laser',
    damage: 20,
    heat: 7,
    minRange: 0,
    shortRange: 14,
    mediumRange: 16,
    longRange: 18,
    ammoPerTon: -1,
    destroyed: false,
  };
}

const makeHost = () =>
  createSequencedHost({
    matchId: MATCH_ID,
    createdAt: '2026-12-17T00:00:00.000Z',
    units: Object.entries(UNIT_SIDE).map(([id, side]) => ({
      id,
      side,
      position: { q: 0, r: side === GameSide.Player ? 0 : 3 },
      weapons: [lethalWeapon(id)],
      armored: true,
    })),
  });

/** Every intent releases its connection's rate limiter first. */
const act = createIntentSender(MATCH_ID, 'volley', true);

function fire(attackerId: string): IIntent['intent'] {
  return {
    kind: 'Attack',
    attackerId,
    targetId: otherUnit(attackerId),
    weaponIds: [weaponId(attackerId)],
  };
}

/** Initiative, first-mover choice, one-hex walks, then the weapon phase. */
async function driveToWeaponPhase(host: ServerMatchHost): Promise<void> {
  let winner: GameSide | null = null;
  for (let step = 0; step < 4 && winner === null; step += 1) {
    winner = pendingInitiativeWinner(host.getSessionForTests());
    if (winner === null)
      expect(
        errorCodes(await act(host, 'pA', { kind: 'AdvancePhase' })),
      ).toEqual([]);
  }
  if (winner === null) throw new Error('no pending initiative choice');
  expect(
    errorCodes(
      await act(host, SEAT_OF[winner], {
        kind: 'AdvancePhase',
        firstMover: GameSide.Player,
      }),
    ),
  ).toEqual([]);
  for (let step = 0; step < 2; step += 1) {
    if (host.getSessionForTests().currentState.phase === GamePhase.Movement)
      break;
    await act(host, 'pA', { kind: 'AdvancePhase' });
  }
  expect(host.getSessionForTests().currentState.phase).toBe(GamePhase.Movement);
  for (
    let id = getActivePhaseUnitId(host.getSessionForTests()), guard = 0;
    id;
    id = getActivePhaseUnitId(host.getSessionForTests()), guard += 1
  ) {
    if (guard > 2) throw new Error(`${id} stays active`);
    const at = host.getSessionForTests().currentState.units[id]!.position;
    const forward = UNIT_SIDE[id] === GameSide.Player ? -1 : 1;
    expect(
      errorCodes(
        await act(host, seatOfUnit(id), {
          kind: 'Move',
          unitId: id,
          to: { q: at.q, r: at.r + forward },
          facing: forward < 0 ? Facing.North : Facing.South,
          movementType: 'walk',
        }),
      ),
    ).toEqual([]);
  }
  for (let step = 0; step < 2; step += 1) {
    if (host.getSessionForTests().currentState.phase === GamePhase.WeaponAttack)
      break;
    expect(errorCodes(await act(host, 'pA', { kind: 'AdvancePhase' }))).toEqual(
      [],
    );
  }
  expect(host.getSessionForTests().currentState.phase).toBe(
    GamePhase.WeaponAttack,
  );
}

const RESOLUTION_TYPES = new Set<string>([
  GameEventType.AttackResolved,
  GameEventType.DamageApplied,
  GameEventType.UnitDestroyed,
  GameEventType.GameEnded,
]);

describe('version-4 hosted mutual lethal volley', () => {
  beforeEach(() => {
    act.reset();
  });
  afterEach(() => jest.restoreAllMocks());

  it('reveals orders at the last lock, then delivers both shots, both kills and one draw exactly once at close', async () => {
    const { host, sockets } = await makeHost();
    await driveToWeaponPhase(host);

    // Every die from here on is a 6: both shots hit and both strike the
    // head, as in the pure volley. No die may roll before the close.
    const d6 = jest.spyOn(SeededDiceRoller.prototype, 'd6').mockReturnValue(6);
    const events = () => host.getSessionForTests().events;
    const expectNothingResolved = () => {
      expect(d6).not.toHaveBeenCalled();
      expect(events().filter((e) => RESOLUTION_TYPES.has(e.type))).toEqual([]);
      expect(host.getSessionForTests().currentState.status).toBe(
        GameStatus.Active,
      );
      for (const playerId of SEATS)
        expect(
          liveEvents(sockets.get(playerId)!).filter((e) =>
            RESOLUTION_TYPES.has(e.type ?? ''),
          ),
        ).toEqual([]);
    };

    const first = activeUnit(host);
    const second = otherUnit(first);
    const firstSeat = seatOfUnit(first);
    const secondSeat = seatOfUnit(second);
    expect(secondSeat).toBe(otherSeat(firstSeat));

    // Authority: out of activation, and across seats, fire is refused.
    const beforeSteal = events().length;
    expect(
      errorCodes(await act(host, secondSeat, fire(second))).length,
    ).toBeGreaterThan(0);
    expect(
      errorCodes(await act(host, secondSeat, fire(first))).length,
    ).toBeGreaterThan(0);
    expect(events()).toHaveLength(beforeSteal);

    // First order: locked, sealed from the other seat, nothing resolved.
    expect(errorCodes(await act(host, firstSeat, fire(first)))).toEqual([]);
    const firstOrder = events().findLast(
      (e) => e.type === GameEventType.AttackDeclared,
    )!;
    expect(
      (firstOrder.payload as { readonly attackerId?: string }).attackerId,
    ).toBe(first);
    expect(host.getSessionForTests().currentState.units[first]?.lockState).toBe(
      LockState.Locked,
    );
    expect(activeUnit(host)).toBe(second);
    expectNothingResolved();
    expect(liveEvents(sockets.get(secondSeat)!).map((e) => e.id)).not.toContain(
      firstOrder.id,
    );
    expect(await freshReplayIds(host, secondSeat)).not.toContain(firstOrder.id);
    expect(await freshReplayIds(host, firstSeat)).toContain(firstOrder.id);

    // The second seat drops and rejoins with the first order still sealed:
    // its play is paused, and the rejoin view equals a fresh replay that
    // still omits the first order.
    const dropped = sockets.get(secondSeat)!;
    host.detachSocket(dropped);
    await flushDrop();
    expect(host.isPausedForReconnect()).toBe(true);
    const held = events().length;
    expect(errorCodes(await act(host, secondSeat, fire(second)))).toEqual([
      'MATCH_PAUSED',
    ]);
    expect(events()).toHaveLength(held);
    const sentBefore = dropped.sent.length;
    const rejoined = await coldJoin(host, MATCH_ID, secondSeat);
    expect(host.isPausedForReconnect()).toBe(false);
    expect(dropped.sent.length).toBe(sentBefore);
    sockets.set(secondSeat, rejoined);
    const midIds = replayed(rejoined).map((e) => e.id);
    expect(midIds).toEqual(await freshReplayIds(host, secondSeat));
    expect(midIds).not.toContain(firstOrder.id);
    expect(activeUnit(host)).toBe(second);

    // The last lock publishes both orders. Neither shot has resolved.
    expect(events().some((e) => e.type === GameEventType.AttacksRevealed)).toBe(
      false,
    );
    expect(errorCodes(await act(host, secondSeat, fire(second)))).toEqual([]);
    const secondOrder = events().findLast(
      (e) => e.type === GameEventType.AttackDeclared,
    )!;
    expect(
      (secondOrder.payload as { readonly attackerId?: string }).attackerId,
    ).toBe(second);
    expect(getActivePhaseUnitId(host.getSessionForTests())).toBeNull();
    expectNothingResolved();
    const reveal = events().filter(
      (e) => e.type === GameEventType.AttacksRevealed,
    );
    expect(reveal).toHaveLength(1);
    expect(reveal[0].sequence).toBeGreaterThan(secondOrder.sequence);
    for (const seat of SEATS) {
      const live = liveEvents(sockets.get(seat)!).map((e) => e.id);
      const replay = await freshReplayIds(host, seat);
      for (const id of [firstOrder.id, secondOrder.id, reveal[0].id]) {
        expect(live.filter((other) => other === id)).toHaveLength(1);
        expect(replay.filter((other) => other === id)).toHaveLength(1);
      }
    }

    // The close resolves both shots at once and ends the match as a draw.
    expect(errorCodes(await act(host, 'pA', { kind: 'AdvancePhase' }))).toEqual(
      [],
    );
    expect(d6).toHaveBeenCalled();
    const session = host.getSessionForTests();
    const resolved = session.events.filter(
      (e) => e.type === GameEventType.AttackResolved,
    );
    expect(resolved.map((e) => e.payload)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          attackerId: first,
          targetId: second,
          hit: true,
        }),
        expect.objectContaining({
          attackerId: second,
          targetId: first,
          hit: true,
        }),
      ]),
    );
    expect(resolved).toHaveLength(2);
    const destroyed = session.events.filter(
      (e) => e.type === GameEventType.UnitDestroyed,
    );
    expect(
      destroyed
        .map((e) => (e.payload as { readonly unitId?: string }).unitId)
        .sort(),
    ).toEqual(Object.keys(UNIT_SIDE).sort());
    expect(session.currentState.units[first]?.destroyed).toBe(true);
    expect(session.currentState.units[second]?.destroyed).toBe(true);
    expect(session.currentState.status).toBe(GameStatus.Completed);
    const ended = session.events.filter(
      (e) => e.type === GameEventType.GameEnded,
    );
    expect(ended).toHaveLength(1);
    expect(ended[0].payload as IGameEndedPayload).toEqual(
      expect.objectContaining({ winner: 'draw', reason: 'destruction' }),
    );

    // Every seat holds both orders, both shots, both kills and the end
    // exactly once across everything it was sent.
    const mustSeeOnce = [
      firstOrder.id,
      secondOrder.id,
      ...resolved.map((e) => e.id),
      ...destroyed.map((e) => e.id),
      ended[0].id,
    ];
    for (const playerId of SEATS) {
      const target = sockets.get(playerId)!;
      const seen = [...replayed(target), ...liveEvents(target)].map(
        (e) => e.id,
      );
      for (const id of mustSeeOnce)
        expect({
          playerId,
          id,
          count: seen.filter((s) => s === id).length,
        }).toEqual({ playerId, id, count: 1 });
    }

    // A further close attempt neither re-resolves nor re-ends.
    await act(host, 'pA', { kind: 'AdvancePhase' });
    expect(
      host
        .getSessionForTests()
        .events.filter((e) => e.type === GameEventType.GameEnded),
    ).toHaveLength(1);

    // A fresh tab for each seat after the end replays exactly a fresh
    // replay: every shot, kill and the draw once, nothing duplicated.
    for (const playerId of SEATS) {
      const fresh = await coldJoin(host, MATCH_ID, playerId);
      const ids = replayed(fresh).map((e) => e.id);
      expect(ids).toEqual(await freshReplayIds(host, playerId));
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of mustSeeOnce)
        expect(ids.filter((s) => s === id)).toHaveLength(1);
    }
  });
});
