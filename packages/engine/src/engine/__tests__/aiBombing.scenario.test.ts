/** The computer loads bombs and dives on an enemy (MegaMek 48fcb2f64). */
import type {
  IGameEvent,
  IHexAttackDeclaredPayload,
  IMovementDeclaredPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { runAttackPhase, runMovementPhase } from '@/simulation/runner/phases';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';

import { chooseAIBombing, chooseAIBombs } from '../aiBombing';
import { overflown } from './strafing.test-helpers';

const FOE = { q: 0, r: 0 };
const PLACES = { foe: FOE, friend: { q: 1, r: 0 }, far: { q: -5, r: 0 } };
const bombs = { he: 3, cluster: 0 };

const chosen = (battle: ReturnType<typeof overflown>) =>
  chooseAIBombing(
    battle.getSession(),
    'fighter',
    battle.getSession().currentState.units,
  );

it('drops everything on the enemy it flew over', () => {
  const battle = overflown(4, PLACES, { bombs });
  expect(chosen(battle)).toEqual({
    attackerId: 'fighter',
    bombing: 'dive-bomb',
    drops: [{ hex: FOE, ...bombs }],
  });
  battle.runAITurn(GameSide.Player);
  const [run] = battle
    .getSession()
    .events.filter(({ type }) => type === GameEventType.HexAttackDeclared);
  expect(
    (run?.payload as IHexAttackDeclaredPayload).weaponAttacks,
  ).toHaveLength(3);
});

it('keeps its bombs without an enemy below, too low, or with a friend there', () => {
  const away = { ...PLACES, foe: { q: 5, r: 0 } };
  expect(chosen(overflown(4, away, { bombs }))).toBeUndefined();
  expect(chosen(overflown(2, PLACES, { bombs }))).toBeUndefined();
  const mixed = { ...PLACES, friend: FOE };
  expect(chosen(overflown(4, mixed, { bombs }))).toBeUndefined();
  expect(chosen(overflown(4, PLACES))).toBeUndefined();
});

it('takes half a load aboard, before the first flight only', () => {
  const battle = overflown(4, PLACES);
  const session = battle.getSession();
  const { fighter, foe } = session.currentState.units;
  if (fighter?.combatState?.kind !== 'aero' || !foe)
    throw new Error('No plane');
  expect(chooseAIBombs(session, fighter)).toBeUndefined();
  expect(chooseAIBombs(session, foe)).toBeUndefined();
  const { flight: _flown, ...state } = fighter.combatState.state;
  // A Stuka has 5 safe thrust and keeps 3: room for 10, of which it takes 5.
  expect(
    chooseAIBombs(session, {
      ...fighter,
      combatState: { kind: 'aero', state },
    }),
  ).toEqual({ he: 5, cluster: 0 });
});

it('flies with them', () => {
  const battle = overflown(4, PLACES, { flyByComputer: true });
  const flown = battle
    .getSession()
    .events.filter(({ type }) => type === GameEventType.MovementDeclared)
    .map(({ payload }) => payload as IMovementDeclaredPayload)
    .find(({ unitId }) => unitId === 'fighter');
  expect(flown?.flight?.bombs).toEqual({ he: 5, cluster: 0 });
});

/** A phase of the simulator, whose other units do nothing. */
function simulate(
  battle: ReturnType<typeof overflown>,
  run: typeof runAttackPhase | typeof runMovementPhase,
  state = battle.getSession().currentState,
) {
  const events: IGameEvent[] = [];
  const { fighter } = run({
    state,
    botPlayer: {
      evaluateRetreat: () => null,
      playMovementPhase: () => null,
      playAttackPhase: () => null,
      playPhysicalAttackPhase: () => null,
    },
    grid: battle.getGrid(),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: 'simulated',
    random: new SeededRandom(3),
    manifestsByUnit: new Map(),
  }).units;
  if (fighter?.combatState?.kind !== 'aero') throw new Error('No plane');
  return { plane: fighter.combatState.state, events };
}

it('drops them in the simulator, which costs a dive two altitude', () => {
  const { plane, events } = simulate(
    overflown(4, PLACES, { bombs }),
    runAttackPhase,
  );
  const count = (wanted: GameEventType) =>
    events.filter(({ type }) => type === wanted).length;
  expect(count(GameEventType.HexAttackDeclared)).toBe(1);
  expect(count(GameEventType.HexAttackResolved)).toBe(3);
  expect(count(GameEventType.AttackDeclared)).toBe(0);
  expect(plane.bombs).toEqual({ he: 0, cluster: 0 });
  expect(plane.altitude).toBe(2);
});

it('takes them aboard in the simulator', () => {
  const battle = overflown(4, PLACES);
  const { currentState } = battle.getSession();
  const { fighter } = currentState.units;
  if (fighter?.combatState?.kind !== 'aero') throw new Error('No plane');
  const { flight: _flown, ...parked } = fighter.combatState.state;
  const { plane } = simulate(battle, runMovementPhase, {
    ...currentState,
    phase: GamePhase.Movement,
    units: {
      ...currentState.units,
      fighter: {
        ...fighter,
        combatState: { kind: 'aero', state: parked },
      },
    },
  });
  expect(plane.bombs).toEqual({ he: 5, cluster: 0 });
});
