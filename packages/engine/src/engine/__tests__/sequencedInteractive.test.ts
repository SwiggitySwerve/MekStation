import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  MovementType,
  type IGameUnit,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { listenToTiming } from '@/utils/timing';

import { GameEngine } from '../GameEngine';
import { InteractiveSession } from '../InteractiveSession';
import { runSpectatorTurn } from '../spectatorTurn';

function setup() {
  const gameUnits: IGameUnit[] = ['p1', 'p2', 'o1', 'o2'].map((id) =>
    turnUnit(id),
  );
  return new GameEngine({
    sequencedTurns: true,
    mapRadius: 6,
    turnLimit: 10,
    seed: 987,
  }).createInteractiveSession([], [], gameUnits);
}
it('stops after the roll, recovers the pending decision and requires every pass', () => {
  const host = setup();
  expect(() => host.advancePhase(Side.Player)).toThrow();
  host.advancePhase();
  expect(host.getState().phase).toBe(Phase.Initiative);
  expect(pendingInitiativeWinner(host.getSession())).toBeTruthy();
  const { id, events } = host.getSession();
  const dice = jest.fn(() => 1);
  const resumed = InteractiveSession.fromSession(
    hydrateGameSessionFromEvents(id, JSON.parse(JSON.stringify(events))),
    dice,
  );
  expect(() => resumed.advancePhase()).toThrow();
  expect(dice).not.toHaveBeenCalled();
  resumed.advancePhase(Side.Opponent);
  expect(resumed.getState().firstMover).toBe(Side.Opponent);
  expect(resumed.getState().phase).toBe(Phase.Movement);
  expect(() => resumed.advancePhase()).toThrow(/pending/);
  expect(() =>
    resumed.applyMovement(
      'p1',
      { q: 0, r: 0 },
      Facing.South,
      MovementType.Walk,
    ),
  ).toThrow(/active/);
  expect(() => resumed.passActivation('p1')).toThrow(/active/);
  expect(dice).not.toHaveBeenCalled();
  for (const phase of [Phase.Movement, Phase.WeaponAttack]) {
    expect(resumed.getState().phase).toBe(phase);
    for (const uid of ['o1', 'p1', 'o2', 'p2']) {
      expect(getActivePhaseUnitId(resumed.getSession())).toBe(uid);
      expect(resumed.getActiveUnitId()).toBe(uid);
      resumed.passActivation(uid);
    }
    resumed.advancePhase();
  }
  expect(resumed.getState().phase).toBe(Phase.PhysicalAttack);
  expect(getActivePhaseUnitId(resumed.getSession())).toBeNull();
  resumed.advancePhase();
  resumed.advancePhase();
  resumed.advancePhase();
  expect(resumed.getState().turn).toBe(2);
  expect(resumed.getState().firstMover).toBeUndefined();
});
it('times the rules from the start of a pass until the next unit takes over', () => {
  const host = setup();
  host.advancePhase();
  host.advancePhase(Side.Player);
  for (const phase of [Phase.Movement, Phase.WeaponAttack]) {
    expect(host.getState().phase).toBe(phase);
    const steps: string[] = [];
    listenToTiming((part) => {
      steps.push(`${part} begins with ${host.getActiveUnitId()}`);
      return () => steps.push(`${part} ends with ${host.getActiveUnitId()}`);
    });
    try {
      host.passActivation('p1');
    } finally {
      listenToTiming(null);
    }
    expect(steps).toEqual(['rules begins with p1', 'rules ends with o1']);
    for (const id of ['o1', 'p2', 'o2']) host.passActivation(id);
    host.advancePhase();
  }
});

it('restricts AI to the next actor even when asked to run an entire team', () => {
  const host = setup();
  host.advancePhase();
  host.advancePhase(Side.Player);
  host.runAITurn(Side.Opponent);
  expect(getActivePhaseUnitId(host.getSession())).toBe('p1');
  host.runAITurn(Side.Player);
  expect(getActivePhaseUnitId(host.getSession())).toBe('o1');
  expect(
    host
      .getSession()
      .events.filter((e) => e.type === Event.MovementLocked)
      .map((e) => e.actorId),
  ).toEqual(['p1']);
});
it('runs one complete spectator turn using the rolled order', () => {
  const host = setup();
  expect(runSpectatorTurn(host).continued).toBe(true);
  const events = host.getSession().events;
  expect(host.getState().turn).toBe(2);
  const first = events.find((e) => e.type === Event.InitiativeOrderSet)
    ?.payload as { firstMover: Side; winner: Side };
  expect(first.firstMover).not.toBe(first.winner);
  for (const type of [Event.MovementLocked, Event.AttackLocked]) {
    expect(events.filter((e) => e.type === type).map((e) => e.actorId)).toEqual(
      first.firstMover === Side.Player
        ? ['p1', 'o1', 'p2', 'o2']
        : ['o1', 'p1', 'o2', 'p2'],
    );
  }
});
