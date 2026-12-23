import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  MovementType as Move,
  type IGameSession,
  type IGameUnit,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 *
 * Live InteractiveSession commands across both physical windows with an
 * asymmetric roster: the early window holds only the charger and an
 * opposing Street Fighter, the charger gets no melee after shooting, the
 * Street Fighter's early pass keeps its later slot, and a walker joins only
 * the regular window. Ownership alternates from the chosen first mover.
 */
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

import { InteractiveSession } from '../InteractiveSession';

// p1 runs into contact (charge), o1 is an adjacent Street Fighter, p2 walks
// into contact with o1 but has no early-window right.
const PLAN: Record<string, { to: { q: number; r: number }; type: Move }> = {
  p1: { to: { q: 0, r: 0 }, type: Move.Run },
  o1: { to: { q: 0, r: -1 }, type: Move.Walk },
  p2: { to: { q: 1, r: -1 }, type: Move.Walk },
};

function movedSession(): IGameSession {
  const units: IGameUnit[] = [
    turnUnit('p1'),
    turnUnit('p2'),
    turnUnit('o1', { pilotSpas: ['street_fighter'] }),
  ];
  const created = startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        optionalRules: [],
        victoryConditions: ['elimination'],
        seed: 31,
      },
      units,
      { id: 'live-physical-windows', sequencedTurns: true },
    ),
    Side.Player,
  );
  let s = advancePhase(
    chooseFirstMover(
      rollInitiative(created, undefined, () => 4),
      Side.Player,
      Side.Player,
    ),
  );
  expect(s.currentState.phase).toBe(Phase.Movement);
  for (let id = getActivePhaseUnitId(s); id; id = getActivePhaseUnitId(s)) {
    const actor = s.currentState.units[id];
    const { to, type } = PLAN[id];
    s = declareMovement(
      s,
      id,
      actor.position,
      to,
      id[0] === 'p' ? Facing.North : Facing.South,
      type,
      3,
      1,
    );
    s = lockMovement(s, id);
  }
  return s;
}

function declarations(host: InteractiveSession) {
  const { events, currentState } = host.getSession();
  return events
    .filter(
      (e) =>
        e.turn === currentState.turn && e.type === Event.PhysicalAttackDeclared,
    )
    .map((e) => {
      const p = e.payload as IPhysicalAttackDeclaredPayload;
      return [e.phase, p.attackerId, p.targetId, p.attackType];
    });
}

function cold(host: InteractiveSession): InteractiveSession {
  const { id, events, currentState } = host.getSession();
  const restored = hydrateGameSessionFromEvents(
    id,
    JSON.parse(JSON.stringify(events)),
  );
  expect(restored.currentState).toEqual(currentState);
  return InteractiveSession.fromSession(restored, () => 1);
}

it('runs an early charge, an early pass and a regular melee window through live commands', () => {
  // Snake eyes miss every roll, so positions and adjacency stay fixed.
  let host = InteractiveSession.fromSession(movedSession(), () => 1);
  host.advancePhase();
  expect(host.getState().phase).toBe(Phase.PhysicalAttack);
  expect(host.getActiveUnitId()).toBe('p1');

  // Out-of-turn and window-illegal commands leave the log untouched.
  const before = host.getSession().events.length;
  host.applyPhysicalAttack('o1', 'p1', 'punch');
  host.applyPhysicalAttack('p2', 'o1', 'punch');
  host.applyPhysicalAttack('p1', 'o1', 'punch');
  host.applyPhysicalAttack('p1', 'o1', 'dfa');
  expect(host.getSession().events).toHaveLength(before);

  host.applyPhysicalAttack('p1', 'o1', 'charge');
  expect(declarations(host)).toEqual([
    [Phase.PhysicalAttack, 'p1', 'o1', 'charge'],
  ]);
  // The single early declaration spends p1's slot; o1 owns the next one.
  expect(host.getActiveUnitId()).toBe('o1');
  host = cold(host);
  host.passActivation('o1');
  expect(host.getActiveUnitId()).toBeNull();

  host.advancePhase();
  expect(host.getState().phase).toBe(Phase.WeaponAttack);
  expect(
    host
      .getSession()
      .events.filter((e) => e.type === Event.PhysicalAttackResolved),
  ).toHaveLength(1);
  for (const id of ['p1', 'o1', 'p2']) {
    expect(host.getActiveUnitId()).toBe(id);
    host.passActivation(id);
  }

  host.advancePhase();
  expect(host.getState().phase).toBe(Phase.PhysicalAttack);
  host = cold(host);
  // p1 already attacked this turn. o1 passed early and keeps its slot.
  expect(host.getActiveUnitId()).toBe('p2');
  const regularStart = host.getSession().events.length;
  host.applyPhysicalAttack('p1', 'o1', 'punch');
  host.applyPhysicalAttack('p2', 'o1', 'charge');
  expect(host.getSession().events).toHaveLength(regularStart);
  host.applyPhysicalAttack('p2', 'o1', 'punch', 'rightArm');
  host.completePhysicalAttack('p2');
  expect(host.getActiveUnitId()).toBe('o1');
  host.applyPhysicalAttack('o1', 'p1', 'kick', 'rightLeg');
  host.completePhysicalAttack('o1');
  expect(host.getActiveUnitId()).toBeNull();

  expect(declarations(host)).toEqual([
    [Phase.PhysicalAttack, 'p1', 'o1', 'charge'],
    [Phase.PhysicalAttack, 'p2', 'o1', 'punch'],
    [Phase.PhysicalAttack, 'o1', 'p1', 'kick'],
  ]);
  expect(
    host
      .getSession()
      .events.filter(
        (e) =>
          e.type === Event.PhysicalAttackDeclared &&
          (e.payload as IPhysicalAttackDeclaredPayload).attackerId === 'p1',
      ),
  ).toHaveLength(1);
  cold(host);
});
