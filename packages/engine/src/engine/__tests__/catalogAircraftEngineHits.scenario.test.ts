/**
 * Engine hits on aircraft add up: a fighter makes 2 heat for each of them every
 * turn, thrust falls by 2 (1 for a small craft), and the third puts the aircraft
 * out of the battle (Aero.java:471-481, 1698-1706, 2012;
 * TWGameManager.java:21845-21858, MegaMek 48fcb2f64a1b).
 */
import type { IGameEvent, IGameSession, IHeatPayload } from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runHeatPhase } from '@/simulation/runner/phases/postCombat';
import { Facing, GameEventType, GamePhase, GameStatus } from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement';

import type { InteractiveSession } from '../InteractiveSession';

import { catalogBattle } from './catalogBattle';

const FIRESTARTER = 'battlemechs/2-star-league/standard/Firestarter FS9-H';
const FIGHTER = 'aerospace/Ahab AHB-443';
const SMALL_CRAFT = 'aerospace/Battle Taxi NL-42';
const CONVENTIONAL = 'aerospace/Boeing Jump Bomber';

/**
 * A hit on the tail, location 6, a critical roll of 8, which strikes the engine
 * (Aero.java:1452-1454), and a control roll of 8. One die of an aircraft's hit
 * takes two draws and keeps the first.
 */
const ENGINE_HIT = [5, 6, ...[3, 3, 4, 4, 4, 4].flatMap((die) => [die, 3])];

/**
 * No shot from the front finds an engine, and one from behind only through
 * armor already gone: turn the target's tail to the shooter and strip it. Its
 * structure is whole, so only the engine can end it, and its full armor takes
 * the laser without passing the threshold, so one critical roll follows.
 */
function exposeTail(session: InteractiveSession): void {
  const held = session as unknown as { session: IGameSession };
  const { currentState } = held.session;
  const unit = currentState.units.target;
  if (unit.combatState?.kind !== 'aero') throw new Error('not an aircraft');
  const { state } = unit.combatState;
  const target = {
    ...unit,
    facing: Facing.North,
    combatState: {
      kind: 'aero' as const,
      state: {
        ...state,
        currentSI: state.maxSI,
        armorByArc: { ...state.armorByArc, aft: 0 },
        armorByArcMax: { ...state.armorByArcMax, aft: 50 },
        flight: { ...state.flight!, facings: [Facing.North, Facing.North] },
      },
    },
  };
  const exposed = {
    ...currentState,
    units: { ...currentState.units, target },
  };
  stampFoldRevision(exposed, held.session.events);
  held.session = { ...held.session, currentState: exposed };
}

/** Hit the aircraft's engine once in each of `turns` turns. */
function damageEngine(aircraft: string, turns: number) {
  const battle = catalogBattle(FIRESTARTER, 1, aircraft);
  const { session, attacker, target } = battle;
  const laser = attacker.weapons.find(({ name }) => /laser/i.test(name))!;
  for (let turn = 1; turn <= turns; turn++) {
    if (turn > 1) battle.nextWeaponPhase();
    exposeTail(session);
    battle.fire([laser.id], ENGINE_HIT);
  }
  const unit = () => session.getSession().currentState.units.target;
  return {
    session,
    unit,
    walkMP: () =>
      resolveRuntimeMovementCapability(unit(), {
        walkMP: target.walkMP,
        runMP: target.runMP,
        jumpMP: 0,
      })?.walkMP,
    baseWalkMP: target.walkMP,
    finishTurn() {
      do {
        session.advancePhase();
        if (session.getSession().currentState.status !== GameStatus.Active)
          throw new Error('the battle is over');
      } while (
        session.getSession().currentState.phase !== GamePhase.Initiative
      );
    },
    engineHeat: () =>
      session
        .getSession()
        .events.filter((event) => event.type === GameEventType.HeatGenerated)
        .map((event) => event.payload as IHeatPayload)
        .filter(
          ({ unitId, source }) =>
            unitId === 'target' && source === 'engine_hit',
        )
        .map(({ amount }) => amount),
  };
}

it('heats a fighter by two for each engine hit, every turn', () => {
  const battle = damageEngine(FIGHTER, 2);
  battle.finishTurn();
  battle.finishTurn();

  expect(battle.engineHeat()).toEqual([2, 4, 4]);
});

it('heats a fighter the same in the simulator', () => {
  const { session } = damageEngine(FIGHTER, 2);
  const events: IGameEvent[] = [];

  runHeatPhase({
    state: session.getSession().currentState,
    events,
    gameId: 'simulated',
    random: new SeededRandom(7),
  });

  expect(
    events
      .map(({ payload }) => payload as IHeatPayload)
      .filter(
        ({ unitId, source }) => unitId === 'target' && source === 'engine_hit',
      )
      .map(({ amount }) => amount),
  ).toEqual([4]);
});

it.each([
  ['small craft', SMALL_CRAFT],
  ['conventional fighter', CONVENTIONAL],
])('does not heat a %s for its damaged engine', (_, aircraft) => {
  const battle = damageEngine(aircraft, 1);
  battle.finishTurn();

  expect(battle.unit().destroyed).toBe(false);
  expect(battle.engineHeat()).toEqual([]);
});

it.each([
  ['a fighter', FIGHTER, 2],
  ['a conventional fighter', CONVENTIONAL, 2],
  ['a small craft', SMALL_CRAFT, 1],
])('takes thrust from %s for good', (_, aircraft, loss) => {
  const battle = damageEngine(aircraft, 1);

  expect(battle.walkMP()).toBe(battle.baseWalkMP - loss);
  battle.finishTurn();
  expect(battle.walkMP()).toBe(battle.baseWalkMP - loss);
});

it('destroys the aircraft with the third engine hit', () => {
  const battle = damageEngine(FIGHTER, 2);
  expect(battle.unit().destroyed).toBe(false);

  const third = damageEngine(FIGHTER, 3);
  expect(third.unit().destroyed).toBe(true);
});

it('rebuilds the damaged engine from the recorded hits', () => {
  const { session, unit } = damageEngine(FIGHTER, 2);
  const { events, currentState } = session.getSession();
  const hit = events.findLast(
    ({ type }) => type === GameEventType.DamageApplied,
  )!;

  expect(applyEvent(currentState, hit).units.target.combatState).toEqual(
    unit().combatState,
  );
  expect(unit().combatState?.state).toMatchObject({ engineHits: 2 });
});
