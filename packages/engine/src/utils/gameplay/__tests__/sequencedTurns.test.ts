import { replayRegistryForOpening } from '@/lib/events/replay/ReplayEventAcceptance';
import {
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import {
  assertReplayFidelityRuleRelease,
  LIVE_TURN_RELEASE,
  RECORDED_BATTLE_RELEASE,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';

import {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from '../gameSessionActivation';
import {
  advancePhase,
  createGameSession,
  hydrateGameSessionFromEvents,
  rollInitiative,
  startGame,
  lockMovement,
  lockAttack,
} from '../gameSessionCore';
import { chooseFirstMover, pendingInitiativeWinner } from '../turnSequence';
/** @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md */
import { historicalBattleEvents } from './historicalBattle';
import { turnUnit } from './sequencedRoster';

function start(live: boolean): IGameSession {
  const units: IGameUnit[] = ['p1', 'p2', 'p3', 'o1', 'o2'].map((id) =>
    turnUnit(id),
  );
  const config = {
    mapRadius: 8,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
  return startGame(
    createGameSession(config, units, {
      id: 'sequenced',
      ...(live ? { sequencedTurns: true } : {}),
    }),
    Side.Player,
  );
}
function cold(s: IGameSession): IGameSession {
  const loaded = hydrateGameSessionFromEvents(
    s.id,
    JSON.parse(JSON.stringify(s.events)),
  );
  expect(loaded.currentState).toEqual(s.currentState);
  return loaded;
}
function dice() {
  const faces = [5, 6, 1, 1];
  return jest.fn(() => faces.shift()!);
}
it('retains the original roll and order events and six-phase sequence for a producer 3 opening', () => {
  const s = rollInitiative(start(false), undefined, dice());
  expect(s.events.map((e) => e.type)).toEqual([
    Event.GameCreated,
    Event.GameStarted,
    Event.InitiativeRolled,
    Event.InitiativeOrderSet,
  ]);
  expect(s.currentState.firstMover).toBe(Side.Opponent);
  expect(s.currentState).not.toHaveProperty('sequencedTurns');
  const movement = advancePhase(cold(s));
  expect(movement.currentState.phase).toBe(Phase.Movement);
  expect(advancePhase(movement).currentState.phase).toBe(Phase.WeaponAttack);
});
it('only converts an alternating test opening before a turn has been played', () => {
  const live = start(true);
  const opening = historicalBattleEvents(live.events);
  expect(opening[0].payload).not.toHaveProperty('turnSequence');
  expect(opening[0].payload).toHaveProperty('replayFidelityVersion', 2);
  expect(live.events[0].payload).toHaveProperty('turnSequence', 'alternating');
  expect(() =>
    historicalBattleEvents(rollInitiative(live, undefined, dice()).events),
  ).toThrow(/six-phase source/i);
  const sixPhase = rollInitiative(start(false), undefined, dice());
  expect(historicalBattleEvents(sixPhase.events).slice(1)).toEqual(
    sixPhase.events.slice(1),
  );
});

it('records a distinct version for new live battles and keeps its reader separate', () => {
  const s = start(true);
  const opening = s.events[0].payload;
  expect(readReplayFidelityVersion(opening)).toBe(4);
  expect(opening).toHaveProperty('turnSequence', 'alternating');
  for (const version of [1, 2, 3] as const) {
    expect(() =>
      hydrateGameSessionFromEvents(s.id, [
        {
          ...s.events[0],
          payload: { ...opening, replayFidelityVersion: version },
        },
      ]),
    ).toThrow();
  }
  expect(() => readReplayFidelityVersion(opening, 3)).toThrow(
    /reload-required/,
  );
  expect(cold(s).currentState.sequencedTurns).toBe(true);
  expect(replayRegistryForOpening(opening)).not.toBe(
    replayRegistryForOpening(start(false).events[0].payload),
  );
  assertReplayFidelityRuleRelease(RECORDED_BATTLE_RELEASE, LIVE_TURN_RELEASE);
});
it.each([Side.Player, Side.Opponent])(
  'persists the roll and accepts only the winning side choosing %s to act first',
  (first) => {
    const roll = dice();
    const rolled = cold(rollInitiative(start(true), undefined, roll));
    expect(roll).toHaveBeenCalledTimes(4);
    expect(rolled.events.slice(2).map((e) => e.type)).toEqual([
      Event.InitiativeRolled,
    ]);
    expect(rolled.currentState.firstMover).toBeUndefined();
    expect(pendingInitiativeWinner(rolled)).toBe(Side.Player);
    expect(() => rollInitiative(rolled, undefined, roll)).toThrow(/already/i);
    expect(roll).toHaveBeenCalledTimes(4);
    expect(() => advancePhase(rolled)).toThrow(/initiative/i);
    expect(() => chooseFirstMover(rolled, Side.Opponent, first)).toThrow(
      /winner/i,
    );
    const ordered = cold(chooseFirstMover(rolled, Side.Player, first));
    expect(pendingInitiativeWinner(ordered)).toBeNull();
    expect(() => chooseFirstMover(ordered, Side.Player, first)).toThrow();
    let s = advancePhase(ordered);
    const order =
      first === Side.Player
        ? ['p1', 'o1', 'p2', 'o2', 'p3']
        : ['o1', 'p1', 'o2', 'p2', 'p3'];
    for (const phase of [Phase.Movement, Phase.WeaponAttack]) {
      expect(s.currentState.phase).toBe(phase);
      expect(getPhaseActivationOrder(s)).toEqual(order);
      const lock = phase === Phase.Movement ? lockMovement : lockAttack;
      expect(() => advancePhase(s)).toThrow(/pending/i);
      expect(() => lock(s, order[1])).toThrow(/active/i);
      for (const id of order) {
        expect(getActivePhaseUnitId(s)).toBe(id);
        s = lock(s, id);
      }
      expect(getActivePhaseUnitId(cold(s))).toBeNull();
      s = advancePhase(s);
    }
    expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
    expect(getActivePhaseUnitId(s)).toBeNull();
    s = advancePhase(advancePhase(advancePhase(s)));
    expect(cold(s).currentState).toMatchObject({
      phase: Phase.Initiative,
      turn: 2,
    });
    expect(s.currentState.initiativeWinner).toBeUndefined();
    expect(s.currentState.firstMover).toBeUndefined();
  },
);
