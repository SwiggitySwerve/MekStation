import type { Facing, IHexCoordinate } from '@/types/gameplay';

import {
  flyPath,
  freeTurnAfter,
  roundsUntilReturn,
  thrustTurnCost,
  type FlightResult,
  type IFlightOrders,
  type IFlyingAircraft,
} from '../flight';

const NORTH = 0 as Facing;
const START: IHexCoordinate = { q: 0, r: 0 };
const everywhere = () => true;

function aircraft(changes: Partial<IFlyingAircraft> = {}): IFlyingAircraft {
  return {
    position: START,
    facing: NORTH,
    kind: 'fighter',
    velocity: 1,
    altitude: 5,
    straightHexes: 0,
    safeThrust: 5,
    maxThrust: 8,
    ...changes,
  };
}

function orders(changes: Partial<IFlightOrders> = {}): IFlightOrders {
  return { velocity: 1, altitude: 5, turns: [], ...changes };
}

function flown(result: FlightResult) {
  if (!result.ok) throw new Error(result.reason);
  return result.flight;
}

const right = (afterHexes: number) => ({
  afterHexes,
  direction: 'right' as const,
});

describe('flyPath', () => {
  it('flies 16 hexes straight ahead for each point of velocity', () => {
    const flight = flown(
      flyPath(aircraft({ velocity: 2 }), orders({ velocity: 2 }), everywhere),
    );
    expect(flight.path).toHaveLength(33);
    expect(flight.path[32]).toEqual({ q: 0, r: -32 });
    expect(flight).toMatchObject({ thrust: 0, straightHexes: 32 });
  });

  it('pays one thrust for each point of velocity, up or down', () => {
    const faster = flyPath(aircraft(), orders({ velocity: 3 }), everywhere);
    const slower = flyPath(
      aircraft({ velocity: 3 }),
      orders({ velocity: 1 }),
      everywhere,
    );
    expect(flown(faster).thrust).toBe(2);
    expect(flown(slower).thrust).toBe(2);
  });

  it('pays two thrust for each altitude up and none for going down', () => {
    expect(
      flown(flyPath(aircraft(), orders({ altitude: 7 }), everywhere)).thrust,
    ).toBe(4);
    expect(
      flown(flyPath(aircraft(), orders({ altitude: 1 }), everywhere)).thrust,
    ).toBe(0);
  });

  it('allows over-thrust up to the maximum and refuses more', () => {
    const over = flown(
      flyPath(aircraft(), orders({ altitude: 8 }), everywhere),
    );
    expect(over).toMatchObject({ thrust: 6, overThrust: true });
    expect(flyPath(aircraft(), orders({ altitude: 10 }), everywhere)).toEqual({
      ok: false,
      reason: 'It needs 10 thrust and has 8',
    });
  });

  it.each([
    ['fighter', 1, 8],
    ['fighter', 3, 16],
    ['conventional', 2, 12],
    ['smallCraft', 3, 20],
  ] as const)('%s at velocity %i turns free after %i', (kind, velocity, n) => {
    expect(freeTurnAfter(kind, velocity)).toBe(n);
  });

  it('lets a fighter at velocity 1 circle, turning free every eight hexes', () => {
    const flight = flown(
      flyPath(aircraft(), orders({ turns: [right(8), right(16)] }), everywhere),
    );
    expect(flight.thrust).toBe(0);
    expect(flight.facings[7]).toBe(0);
    expect(flight.facings[8]).toBe(1);
    expect(flight.facings[16]).toBe(2);
    expect(flight.straightHexes).toBe(0);
  });

  it('sells a turn after eight hexes when none is free yet', () => {
    const flight = flown(
      flyPath(
        aircraft({ velocity: 3 }),
        orders({ velocity: 3, turns: [right(8)] }),
        everywhere,
      ),
    );
    expect(flight.thrust).toBe(thrustTurnCost(3));
    expect(thrustTurnCost(3)).toBe(2);
  });

  it('refuses a second turn before eight more straight hexes', () => {
    const result = flyPath(
      aircraft({ velocity: 2 }),
      orders({ velocity: 2, turns: [right(12), right(15)] }),
      everywhere,
    );
    expect(result).toEqual({
      ok: false,
      reason: 'It must fly 8 hexes before this turn',
    });
  });

  it('never sells a turn to a conventional fighter', () => {
    expect(
      flyPath(
        aircraft({ kind: 'conventional', velocity: 2 }),
        orders({ velocity: 2, turns: [right(8)] }),
        everywhere,
      ),
    ).toEqual({
      ok: false,
      reason: 'A conventional fighter turns only after 12 straight hexes',
    });
  });

  it('counts straight hexes flown in earlier rounds', () => {
    const flight = flown(
      flyPath(
        aircraft({ straightHexes: 8 }),
        orders({ turns: [right(0)] }),
        everywhere,
      ),
    );
    expect(flight.path[1]).toEqual({ q: 1, r: -1 });
    expect(flight.thrust).toBe(0);
  });

  it('ends at the edge when the next hex is off the map', () => {
    const flight = flown(flyPath(aircraft(), orders(), (hex) => hex.r >= -5));
    expect(flight.leftMap).toBe(true);
    expect(flight.path).toHaveLength(6);
    expect(flight.facings).toHaveLength(6);
  });

  it('refuses a turn that lies beyond the edge or the last hex', () => {
    const reason = 'A turn lies beyond the flight path';
    expect(
      flyPath(aircraft(), orders({ turns: [right(8)] }), (hex) => hex.r >= -5),
    ).toEqual({ ok: false, reason });
    expect(
      flyPath(aircraft(), orders({ turns: [right(17)] }), everywhere),
    ).toEqual({ ok: false, reason });
  });

  it('records the most thrust spent in a single hex', () => {
    const flight = flown(
      flyPath(
        aircraft(),
        orders({ velocity: 3, altitude: 6, turns: [right(8)] }),
        everywhere,
      ),
    );
    expect(flight).toMatchObject({ thrust: 6, thrustInOneHex: 2 });
  });
});

describe('roundsUntilReturn', () => {
  it.each([
    [1, false, 2],
    [4, false, 2],
    [5, false, 3],
    [1, true, 4],
  ])('velocity %i, out of control %s: %i rounds', (velocity, out, rounds) => {
    expect(roundsUntilReturn(velocity, out)).toBe(rounds);
  });
});
