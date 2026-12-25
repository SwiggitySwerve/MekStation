/**
 * The house rule "Aircraft Burn Fuel" in a player's battle, its replay and the
 * simulator (GameOptions.java:299, IAero.java:981-1001, MegaMek 48fcb2f64).
 */
import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';
import { GamePhase, GameSide, type IUnitGameState } from '@/types/gameplay';
import { flyAircraft } from '@/utils/gameplay/aerospace/flightAction';
import { chooseFlight } from '@/utils/gameplay/aerospace/flightPilot';
import { FUEL_CONSUMPTION } from '@/utils/gameplay/aerospace/fuelId';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const FIRESTARTER = 'battlemechs/2-star-league/standard/Firestarter FS9-H';
const FIGHTER = 'aerospace/Ahab AHB-443';
const CONVENTIONAL = 'aerospace/Boeing Jump Bomber';
const PROPELLER = 'aerospace/Boomerang Spotter Plane';

function aero(unit: IUnitGameState) {
  if (unit.combatState?.kind !== 'aero') throw new Error('Not an aircraft');
  return unit.combatState.state;
}

/** The next Movement phase of a battle against a fighter. */
function movement(rules: readonly string[]) {
  const { session } = catalogBattle(FIRESTARTER, 3, FIGHTER, rules);
  for (let steps = 0; steps < 10; steps++) {
    session.advancePhase();
    if (session.getSession().currentState.phase === GamePhase.Movement) break;
  }
  return session;
}

it.each([
  ['with the rule', [FUEL_CONSUMPTION], true],
  ['without it', [], false],
])('takes the thrust of a flight from the tank %s', (_, rules, burns) => {
  const session = movement(rules);
  const log = session.getSession();
  const before = aero(log.currentState.units.target);
  const climb = {
    velocity: before.currentVelocity,
    altitude: before.altitude + 1,
    turns: [],
  };

  const flown = flyAircraft(log, 'target', climb, session.getGrid(), () => 6);

  if (!flown.ok) throw new Error(flown.reason);
  const { events, id, currentState } = flown.log;
  const after = aero(currentState.units.target);
  expect(before.fuelRemaining - after.fuelRemaining).toBe(burns ? 2 : 0);
  expect(
    aero(hydrateGameSessionFromEvents(id, events).currentState.units.target)
      .fuelRemaining,
  ).toBe(after.fuelRemaining);
});

it.each([
  ['fighter', FIGHTER, 1],
  ['conventional fighter with a combustion engine', CONVENTIONAL, 0.5],
  ['propeller aircraft with a combustion engine', PROPELLER, 0.5],
])('burns at the rate of a %s in the simulator', (_, file, fuelRate) => {
  const { state } = runnerConstruction(
    {
      fullUnit: readCatalogUnit(file),
      runnerUnitId: 'aircraft',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
    },
    [FUEL_CONSUMPTION],
  );
  expect(aero(state).fuelRate).toBe(fuelRate);
});

it('sends a computer pilot home before the tank is empty', () => {
  const session = movement([FUEL_CONSUMPTION]);
  const { units } = session.getSession().currentState;
  const orders = (fuelRemaining: number) =>
    chooseFlight(
      {
        ...units.target,
        combatState: {
          kind: 'aero',
          state: { ...aero(units.target), fuelRemaining },
        },
      },
      [units.attacker],
      session.getGrid(),
    );
  expect(orders(40)?.leaveForGood).toBeUndefined();
  expect(orders(5)?.leaveForGood).toBe(true);
});

/** FixedWingSupport.java:193-197. No catalog propeller aircraft has one. */
it.each(['FUSION', 'FISSION'])(
  'burns nothing in a propeller aircraft with a %s engine',
  (type) => {
    const source = readCatalogUnit(PROPELLER);
    const { state } = runnerConstruction(
      {
        fullUnit: { ...source, engine: { ...(source.engine as object), type } },
        runnerUnitId: 'aircraft',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
      },
      [FUEL_CONSUMPTION],
    );
    expect(aero(state).fuelRate).toBeUndefined();
  },
);
