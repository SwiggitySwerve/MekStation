import { GameSide, LockState } from '@/types/gameplay';

import {
  clampOrders,
  defaultOrders,
  draftedPath,
  entryChoices,
  flightPlan,
  steeringRefusal,
  turnHexes,
  unitToFly,
  velocityLimits,
} from '../flightOrders.model';
import { fighterOf, flightBattle, gridOf } from './flightBattle.test-helpers';

function setUp(...args: Parameters<typeof flightBattle>) {
  const session = flightBattle(...args);
  const unit = fighterOf(session);
  const grid = gridOf(session);
  const plan = (patch: object = {}) => {
    const result = flightPlan(session, grid, unit, {
      ...defaultOrders(unit, grid),
      ...patch,
    });
    if (!result.ok) throw new Error(result.reason);
    return result;
  };
  return { session, unit, grid, plan };
}

describe('orders to start from', () => {
  it('moves a standing aircraft at velocity 1, at its altitude', () => {
    const { unit, grid } = setUp();
    expect(defaultOrders(unit, grid)).toEqual({
      velocity: 1,
      altitude: 5,
      turns: [],
    });
  });

  it('keeps the velocity of a moving aircraft', () => {
    const { unit, grid } = setUp({ currentVelocity: 3 });
    expect(defaultOrders(unit, grid).velocity).toBe(3);
  });

  it('stays at velocity 0 without the thrust for more', () => {
    const { unit, grid } = setUp({ baseSafeThrust: 0, thrustPenalty: 0 });
    expect(defaultOrders(unit, grid).velocity).toBe(0);
  });
});

describe('limits', () => {
  it('offers the velocities the thrust reaches', () => {
    const { unit, grid } = setUp();
    expect(velocityLimits(unit, grid, {})).toEqual({ min: 0, max: 9 });
  });

  it('holds altitude and velocity inside their scales', () => {
    expect(
      clampOrders({ velocity: -1, altitude: 11, turns: [] }),
    ).toMatchObject({ velocity: 0, altitude: 10 });
    expect(
      clampOrders({ velocity: 0, altitude: 0, turns: [], hexes: 9 }),
    ).toMatchObject({ altitude: 1, hexes: 8 });
  });
});

describe('turns', () => {
  it('offers the first turn after 8 hexes, the next 8 hexes later', () => {
    const { unit, grid } = setUp();
    const orders = defaultOrders(unit, grid);
    expect(turnHexes(unit, grid, orders)[0]).toBe(8);
    expect(turnHexes(unit, grid, orders)).not.toContain(7);
    const turned = {
      ...orders,
      turns: [{ afterHexes: 8, direction: 'left' as const }],
    };
    expect(turnHexes(unit, grid, turned)).toEqual([16]);
  });

  it('lets a spheroid turn anywhere along its drift', () => {
    const { unit, grid } = setUp({ spheroid: true });
    const orders = defaultOrders(unit, grid);
    expect(orders).toEqual({ velocity: 0, altitude: 5, turns: [], hexes: 0 });
    expect(turnHexes(unit, grid, { ...orders, hexes: 3 })).toEqual([
      0, 1, 2, 3,
    ]);
  });
});

describe('coming back', () => {
  const away = () =>
    setUp(
      { offMap: true, returning: true, offMapReturnTurn: 1 },
      { position: { q: 0, r: -8 }, facing: 0 },
    );

  it('enters where it left, flying back', () => {
    const { unit, grid, plan } = away();
    expect(defaultOrders(unit, grid).entry).toEqual({
      position: { q: 0, r: -8 },
      facing: 3,
    });
    expect(plan().summary.leftMap).toBe(false);
    expect(draftedPath(unit, grid, null).at(-1)).toEqual({ q: 0, r: 8 });
  });

  it('offers only entry facings that lead onto the map', () => {
    const { unit, grid } = away();
    const corner = entryChoices(unit, grid).find(
      ({ position }) => position.q === 0 && position.r === -8,
    );
    expect(corner?.facings).toEqual([2, 3, 4]);
  });
});

describe('what a plan says', () => {
  it('names the turn it is back after leaving the map', () => {
    const { plan } = setUp({ currentVelocity: 2 });
    expect(plan().summary).toMatchObject({ leftMap: true, returnTurn: 4 });
    expect(plan({ leaveForGood: true }).summary.returnTurn).toBeNull();
  });

  it('drops "leave for good" from a flight that stays', () => {
    const { plan } = setUp();
    expect(plan({ leaveForGood: true }).orders).not.toHaveProperty(
      'leaveForGood',
    );
  });

  it('names the enemy it may strike, or why it may not', () => {
    const { plan } = setUp();
    expect(plan().summary.strikes).toEqual([expect.stringContaining('Atlas')]);
    expect(plan({ altitude: 6 }).summary).toMatchObject({
      strikes: [],
      passed: { reason: 'A strike needs altitude 5 or less' },
    });
  });

  it('warns of the rolls for the thrust in one hex', () => {
    const climb = { altitude: 8 };
    expect(setUp({ currentSI: 5 }).plan(climb).summary.strainRolls).toEqual([
      '6 thrust in one hex, structural integrity 5',
    ]);
    expect(setUp().plan(climb).summary.strainRolls).toEqual([]);
  });

  it('warns of the control rolls the flight causes', () => {
    const stalls = setUp().plan({ velocity: 0 }).summary;
    expect(stalls.controlRolls).toEqual(['stall']);
    const weak = setUp({ currentSI: 0 }).plan().summary;
    expect(weak.controlRolls).toEqual(['thrust above structural integrity']);
    expect(setUp().plan().summary.controlRolls).toEqual([]);
  });

  it('counts fuel only where the battle does', () => {
    expect(setUp().plan().summary.fuel).toBeNull();
    const { plan, unit, grid } = setUp({ fuelRate: 1, fuelRemaining: 3 });
    expect(plan({ altitude: 6 }).summary.fuel).toEqual({ burnt: 3, held: 3 });
    expect(velocityLimits(unit, grid, {}).max).toBe(3);
  });

  it('draws no path for refused orders', () => {
    const { unit, grid } = setUp();
    expect(
      draftedPath(unit, grid, { velocity: 1, altitude: 10, turns: [] }),
    ).toEqual([]);
  });
});

describe('who takes orders', () => {
  it('says why an aircraft cannot be steered', () => {
    const { unit, grid } = setUp({ outOfControl: true });
    expect(steeringRefusal(unit, grid)).toBe('It is out of control');
    const fit = setUp();
    expect(steeringRefusal(fit.unit, fit.grid)).toBeNull();
  });

  it('is only the own aircraft that has not moved', () => {
    const session = flightBattle();
    expect(unitToFly(session, 'fighter', GameSide.Player, null)?.id).toBe(
      'fighter',
    );
    expect(unitToFly(session, 'fighter', GameSide.Opponent, null)).toBeNull();
    expect(unitToFly(session, 'atlas', GameSide.Opponent, null)).toBeNull();
    const locked = flightBattle({}, { lockState: LockState.Locked });
    expect(unitToFly(locked, 'fighter', GameSide.Player, null)).toBeNull();
  });
});
