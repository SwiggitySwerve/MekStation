/**
 * Fire from and at aircraft in flight, and the computer that flies them
 * (MegaMek 48fcb2f64). Expected numbers are written out from the rules.
 */
import type { IGameState, IUnitGameState } from '@/types/gameplay';

import { Facing, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createHexGrid } from '../../hexGrid';
import {
  afterStrike,
  fireChoice,
  flightAttackBlockedReason,
  flightAttackModifier,
  flightRange,
  throughFlight,
  withStrike,
} from '../flightAttack';
import { chooseFlight } from '../flightPilot';
import { planFlight } from '../flightState';
import {
  createAerospaceCombatState,
  type IAerospaceCombatState,
} from '../state';

const grid = createHexGrid({ radius: 8 });

const base = {
  facing: Facing.North,
  heat: 0,
  armor: { a: 10 },
  structure: { b: 5 },
  pilotConscious: true,
  destroyed: false,
} as unknown as IUnitGameState;

function mech(id: string, q: number, r: number, more = {}): IUnitGameState {
  return {
    ...base,
    id,
    side: GameSide.Opponent,
    unitType: UnitType.BATTLEMECH,
    position: { q, r },
    ...more,
  };
}

/** A fighter that flew north through q 0 from r 8 to r -8. */
function fighter(
  aero: Partial<IAerospaceCombatState> = {},
  more: Partial<IUnitGameState> = {},
): IUnitGameState {
  const path = Array.from({ length: 17 }, (_, i) => ({ q: 0, r: 8 - i }));
  return {
    ...base,
    id: 'fighter',
    side: GameSide.Player,
    unitType: UnitType.AEROSPACE,
    position: { q: 0, r: -8 },
    ...more,
    combatState: {
      kind: 'aero',
      state: {
        ...createAerospaceCombatState({
          maxSI: 8,
          armorByArc: { nose: 20, leftWing: 20, rightWing: 20, aft: 20 },
          heatSinks: 10,
          fuelPoints: 40,
          safeThrust: 6,
          maxThrust: 9,
          altitude: 5,
        }),
        currentVelocity: 1,
        nextVelocity: 1,
        flight: {
          path,
          facings: path.map(() => Facing.North),
          straightHexes: 16,
          thrust: 0,
          thrustInOneHex: 0,
          descent: 0,
        },
        ...aero,
      },
    },
  };
}

const board = (...units: IUnitGameState[]) =>
  ({
    units: Object.fromEntries(units.map((unit) => [unit.id, unit])),
  }) as unknown as IGameState;

describe('a strike from the air', () => {
  it('reaches only what the aircraft flew over', () => {
    expect(flightAttackBlockedReason(fighter(), mech('m', 0, 2))).toBe(
      undefined,
    );
    expect(flightAttackBlockedReason(fighter(), mech('m', 1, 2))).toMatch(
      /flown over/,
    );
  });

  it.each([
    [1, /into the ground/],
    [2, undefined],
    [5, undefined],
    [6, /altitude 5/],
  ])('at altitude %i is allowed or refused', (altitude, reason) => {
    const said = flightAttackBlockedReason(
      fighter({ altitude }),
      mech('m', 0, 2),
    );
    if (reason) expect(said).toMatch(reason);
    else expect(said).toBeUndefined();
  });

  it('is over once three hits have destroyed the fire control', () => {
    const at = (fcsHits: number) =>
      flightAttackBlockedReason(fighter({ fcsHits }), mech('m', 0, 2));
    expect(at(2)).toBeUndefined();
    expect(at(3)).toMatch(/fire control/);
  });

  it('is made one hex short of the target, and the aircraft is put back', () => {
    const state = board(fighter(), mech('m', 0, 2));
    let seen: unknown;
    const after = throughFlight(state, 'fighter', 'm', (shown) => {
      seen = shown.units.fighter?.position;
      return shown;
    });
    expect(seen).toEqual({ q: 0, r: 3 });
    expect(after.units.fighter?.position).toEqual({ q: 0, r: -8 });
  });

  it('has one target a turn and costs one altitude once', () => {
    const [first, second] = [mech('m', 0, 2), mech('n', 0, 4)];
    const units = withStrike(
      board(fighter(), first, second).units,
      'fighter',
      'm',
    );
    const struck = units.fighter!;
    expect(flightAttackBlockedReason(struck, first)).toBeUndefined();
    expect(flightAttackBlockedReason(struck, second)).toMatch(/one target/);
    const twice = afterStrike(afterStrike(struck));
    expect(
      twice.combatState?.kind === 'aero' && twice.combatState.state.altitude,
    ).toBe(4);
  });

  it('adds 2; Golden Goose takes 1 off', () => {
    const target = mech('m', 0, 2);
    expect(flightAttackModifier(fighter(), target)?.value).toBe(2);
    expect(
      flightAttackModifier(fighter({}, { abilities: ['golden_goose'] }), target)
        ?.value,
    ).toBe(1);
  });
});

describe('fire at an aircraft in flight', () => {
  it('counts two hexes for each altitude, sixteen hexes as one in the air', () => {
    expect(flightRange(mech('m', 3, 0), fighter(), 3)).toBe(13);
    const other = fighter({ altitude: 7 });
    expect(flightRange(fighter(), other, 17)).toBe(4);
    expect(flightRange(fighter(), mech('m', 0, 2), 1)).toBe(1);
  });

  it('is aimed where the path came closest, the first such hex', () => {
    const state = board(fighter(), mech('m', 3, 0));
    throughFlight(state, 'm', 'fighter', (shown) => {
      // The hexes q 0, r 3 to r 0 are all three away; r 3 came first.
      expect(shown.units.fighter?.position).toEqual({ q: 0, r: 3 });
      return shown;
    });
  });

  it('is refused above altitude 8 and for infantry', () => {
    const shooter = mech('m', 3, 0);
    expect(
      flightAttackBlockedReason(shooter, fighter({ altitude: 8 })),
    ).toBeUndefined();
    expect(
      flightAttackBlockedReason(shooter, fighter({ altitude: 9 })),
    ).toMatch(/altitude 8/);
    expect(
      flightAttackBlockedReason(
        mech('m', 3, 0, { combatState: { kind: 'platoon' } }),
        fighter(),
      ),
    ).toMatch(/Infantry/);
  });

  it('adds 1 head-on, 2 from the side, and takes 2 off at velocity 0', () => {
    const at = { position: { q: 0, r: 0 } };
    expect(flightAttackModifier(mech('m', 0, -3), fighter({}, at))?.value).toBe(
      1,
    );
    expect(flightAttackModifier(mech('m', 0, 3), fighter({}, at))).toBeNull();
    expect(
      flightAttackModifier(mech('m', 0, 3), fighter({ currentVelocity: 0 }, at))
        ?.value,
    ).toBe(-2);
  });

  it.each([
    // [altitudes apart, hexes apart, refused]; 16 hexes are one of range.
    [0, 0, true],
    [0, 1, false],
    [1, 16, true],
    [1, 17, false],
    [2, 32, true],
    [2, 33, false],
  ])('between aircraft %i high and %i hexes apart: refused %s', (up, r, no) => {
    const shooter = fighter({ altitude: 5 }, { position: { q: 0, r: 0 } });
    const other = fighter({ altitude: 5 + up }, { position: { q: 0, r } });
    const said = [
      flightAttackBlockedReason(shooter, other),
      flightAttackBlockedReason(other, shooter),
    ];
    const reason = 'The target is too steeply above or below';
    expect(said).toEqual(no ? [reason, reason] : [undefined, undefined]);
  });

  it('shows no aircraft that is off the map', () => {
    expect(
      flightAttackBlockedReason(mech('m', 0, 0), fighter({ offMap: true })),
    ).toMatch(/off the map/);
  });
});

describe('the computer', () => {
  it('strikes the weaker of the units it flew over', () => {
    const state = board(
      fighter(),
      mech('strong', 0, 4),
      mech('weak', 0, 2, { armor: { a: 1 } }),
      mech('aside', 4, 0, { armor: { a: 0 } }),
    );
    const { mayTarget } = fireChoice(state, 'fighter');
    expect(['strong', 'weak', 'aside'].filter(mayTarget)).toEqual(['weak']);
  });

  it('flies over an enemy it can reach, at a height it can strike from', () => {
    const start = fighter({ flight: undefined }, { position: { q: 0, r: 8 } });
    const enemy = mech('m', 0, 0);
    const orders = chooseFlight(start, [enemy], grid);
    expect(orders).toBeDefined();
    const flown = planFlight(start, orders!, grid);
    expect(flown.ok).toBe(true);
    if (!flown.ok) return;
    expect(flown.flight.path).toContainEqual(enemy.position);
    expect(flown.flight.altitude).toBeGreaterThanOrEqual(2);
    expect(flown.flight.altitude).toBeLessThanOrEqual(5);
    expect(flown.flight.thrust).toBeLessThanOrEqual(6);
  });
});
