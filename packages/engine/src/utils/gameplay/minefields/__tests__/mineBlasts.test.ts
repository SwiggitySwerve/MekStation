/** One mine blast for a player's battle and the simulator alike. */
import type {
  IGameEvent,
  IRepresentedMinefieldState,
  IUnitGameState,
} from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { applyMovementMinefieldEffects } from '@/simulation/runner/phases/movementMines';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { deriveState } from '@/utils/gameplay/gameState';
import { appendUnitFall } from '@/utils/gameplay/unitFall';

const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

/** A battle stopped in the Movement phase with a field one hex ahead. */
function minedBattle(unit: string, minefield: IRepresentedMinefieldState) {
  const scout = catalogBattle(unit, 6);
  const start =
    scout.session.getSession().currentState.units[scout.attacker.id].position;
  const mined = { q: start.q, r: start.r - 1 };
  const battle = catalogBattle(unit, 6, undefined, [], {
    minefields: { [`${mined.q},${mined.r}`]: minefield },
  });
  const state = () => battle.session.getSession().currentState;
  while (state().phase !== GamePhase.Movement) battle.session.advancePhase();
  const walkIn = (dice: readonly number[]) => {
    const from = battle.session.getSession().events.length;
    battle.load(dice);
    battle.session.applyMovement(
      battle.attacker.id,
      mined,
      state().units[battle.attacker.id].facing,
      MovementType.Walk,
    );
    return battle.session.getSession().events.slice(from);
  };
  const simulateIn = (
    dice: readonly number[],
    changes: Partial<IUnitGameState> = {},
  ) => {
    const queue = [...dice];
    const events: IGameEvent[] = [];
    const after = applyMovementMinefieldEffects({
      currentState: {
        ...state(),
        units: {
          ...state().units,
          [battle.attacker.id]: {
            ...state().units[battle.attacker.id],
            ...changes,
          },
        },
      },
      events,
      gameId: battle.session.getSession().id,
      grid: battle.session.getGrid(),
      unitId: battle.attacker.id,
      steps: [
        {
          kind: 'forward',
          index: 0,
          from: state().units[battle.attacker.id].position,
          to: mined,
        },
      ],
      d6Roller: () => queue.shift() ?? 3,
    });
    return { events, after };
  };
  return { battle, mined, state, walkIn, simulateIn };
}

const crits = (events: readonly IGameEvent[]) =>
  events.filter((event) => event.type === GameEventType.CriticalHitResolved);

describe('a blast in the simulator', () => {
  it('rolls the critical hits a player battle rolls', () => {
    const field = { type: 'conventional', damagePerLeg: 10 } as const;
    // Detonation 12; the first leg's critical roll is 9, then slot 1.
    const dice = [6, 6, 5, 4, 1, 1];
    const played = minedBattle(LOCUST, field).walkIn(dice);
    const simulated = minedBattle(LOCUST, field).simulateIn(dice);

    expect(crits(played).length).toBeGreaterThan(0);
    expect(crits(simulated.events).map((event) => event.payload)).toEqual(
      crits(played).map((event) => event.payload),
    );
  });
});

describe('an AirMek over a mine', () => {
  const field = { type: 'conventional', damagePerLeg: 10 } as const;
  const damage = (lamAirMekAltitude: number) =>
    minedBattle(LOCUST, field)
      .simulateIn([6, 6], { conversionMode: 'airmek', lamAirMekAltitude })
      .events.filter((event) => event.type === GameEventType.DamageApplied);

  it('sets it off on the ground', () => {
    expect(damage(0).length).toBeGreaterThan(0);
  });

  it('leaves it alone while it flies', () => {
    expect(damage(1)).toEqual([]);
  });

  it('flies over an EMP mine too', () => {
    const { events } = minedBattle(LOCUST, {
      type: 'emp',
      damagePerLeg: 0,
      density: 5,
    }).simulateIn([5, 4, 4], {
      conversionMode: 'airmek',
      lamAirMekAltitude: 1,
    });
    expect(events).toEqual([]);
  });

  it.each([
    [0, 1],
    [1, 0],
  ])('at height %i sets off %i vibrabombs', (lamAirMekAltitude, fields) => {
    const { events } = minedBattle(LOCUST, {
      type: 'vibrabomb',
      damagePerLeg: 0,
      density: 10,
      setting: 20,
    }).simulateIn([], { conversionMode: 'airmek', lamAirMekAltitude });
    expect(
      new Set(
        events
          .filter((event) => event.type === GameEventType.DamageApplied)
          .map((event) => (event.payload as { unitId: string }).unitId),
      ).size,
    ).toBe(fields);
  });
});

describe('a Mech that falls in a mined hex', () => {
  /** The unit stands on the field and falls; `mine` is its detonation roll. */
  const fallOnMine = (mine: readonly number[]) => {
    const scout = catalogBattle(LOCUST, 6);
    const start =
      scout.session.getSession().currentState.units[scout.attacker.id].position;
    const battle = catalogBattle(LOCUST, 6, undefined, [], {
      minefields: {
        [`${start.q},${start.r}`]: { type: 'conventional', damagePerLeg: 6 },
      },
    });
    const session = battle.session.getSession();
    // Side, the hit location, the pilot's roll, then the mine.
    const queue = [3, 3, 3, 3, 3, ...mine];
    let drawn = 0;
    const after = appendUnitFall(session, {
      unitId: battle.attacker.id,
      pilotingTarget: 5,
      d6Roller: () => {
        drawn += 1;
        return queue.shift() ?? 3;
      },
    });
    const unit = (state: typeof session) =>
      state.currentState.units[battle.attacker.id];
    return { before: unit(session), after: unit(after), after_: after, drawn };
  };

  it('sets it off on 12', () => {
    const { before, after, after_ } = fallOnMine([6, 6]);

    expect(after.armor.left_leg).toBeLessThan(before.armor.left_leg);
    expect(after.armor.right_leg).toBeLessThan(before.armor.right_leg);
    expect(deriveState(after_.id, after_.events).units).toEqual(
      after_.currentState.units,
    );
  });

  it('leaves it on 11', () => {
    const { before, after, drawn } = fallOnMine([6, 5]);

    expect(after.armor.left_leg).toBe(before.armor.left_leg);
    expect(drawn).toBe(7);
  });
});

describe('a vibrabomb under a vehicle', () => {
  it('hits the vehicle in its hex when a Mech sets it off', () => {
    const TRACKED = 'vehicles/Demolisher Heavy Tank (Defensive)';
    const scout = catalogBattle(LOCUST, 2, TRACKED);
    const units = scout.session.getSession().currentState.units;
    const tank = units[scout.target.id].position;
    const beside = {
      q: units[scout.attacker.id].position.q,
      r: units[scout.attacker.id].position.r - 1,
    };
    // Set for 10 tons, a 20-ton Mech sets it off from one hex away.
    const battle = catalogBattle(LOCUST, 2, TRACKED, [], {
      minefields: {
        [`${tank.q},${tank.r}`]: {
          type: 'vibrabomb',
          damagePerLeg: 0,
          density: 10,
          setting: 10,
        },
      },
    });
    const state = () => battle.session.getSession().currentState;
    while (state().phase !== GamePhase.Movement) battle.session.advancePhase();
    const from = battle.session.getSession().events.length;
    battle.session.applyMovement(
      battle.attacker.id,
      beside,
      state().units[battle.attacker.id].facing,
      MovementType.Walk,
    );

    const struck = battle.session
      .getSession()
      .events.slice(from)
      .filter((event) => event.type === GameEventType.DamageApplied)
      .map((event) => (event.payload as { unitId: string }).unitId);
    expect(struck).toContain(battle.target.id);
    expect(struck).not.toContain(battle.attacker.id);
  });
});

const TRACKED = 'vehicles/Demolisher Heavy Tank (Defensive)';
const PLATOON = 'infantry/foot-platoon-rifle';

const ofType = (events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type);
const payloads = (events: readonly IGameEvent[], type: GameEventType) =>
  ofType(events, type).map((event) => event.payload);

describe('an EMP mine', () => {
  const EMP = { type: 'emp', damagePerLeg: 0, density: 5 } as const;

  it('goes off with no roll, shuts a Mech down and is used up', () => {
    const mined = minedBattle(LOCUST, EMP);
    // The effect roll is 9 and the duration 4; no die triggers the mine.
    const events = mined.walkIn([5, 4, 4]);

    expect(
      payloads(events, GameEventType.EmpMinefieldEffectApplied),
    ).toMatchObject([
      { modifiedRoll: 9, effect: 'shutdown', durationTurns: 4 },
    ]);
    expect(mined.state().minefields ?? {}).toEqual({});
    const { id, events: log } = mined.battle.session.getSession();
    expect(deriveState(id, log).units).toEqual(mined.state().units);
    const simulated = minedBattle(LOCUST, EMP).simulateIn([5, 4, 4]);
    expect(simulated.after.units[mined.battle.attacker.id].shutdown).toBe(true);
    expect(simulated.after.minefields ?? {}).toEqual({});
  });

  it('is not set off by a unit too light for its setting', () => {
    // A 20-ton Locust is not more than 30 - 10 tons.
    const mined = minedBattle(LOCUST, { ...EMP, setting: 30 });
    const events = mined.walkIn([6, 6, 6]);

    expect(ofType(events, GameEventType.EmpMinefieldEffectApplied)).toEqual([]);
    expect(Object.keys(mined.state().minefields ?? {})).toHaveLength(1);
  });

  it('reads an 8 by the type of the unit', () => {
    const effectOf = (unit: string) =>
      payloads(
        minedBattle(unit, EMP).walkIn([4, 4, 2]),
        GameEventType.EmpMinefieldEffectApplied,
      );

    expect(effectOf(LOCUST)).toMatchObject([{ effect: 'interference' }]);
    expect(effectOf(TRACKED)).toMatchObject([{ effect: 'shutdown' }]);
  });

  it('kills a die of a platoon, twice over in the open', () => {
    const mined = minedBattle(PLATOON, EMP);
    const before = mined.state().units[mined.battle.attacker.id];
    const events = mined.walkIn([3]);
    const after = mined.state().units[mined.battle.attacker.id];

    expect(ofType(events, GameEventType.EmpMinefieldEffectApplied)).toEqual([]);
    expect(before.structure.platoon - after.structure.platoon).toBe(6);
    expect(mined.state().minefields ?? {}).toEqual({});
  });
});

describe('an inferno mine under a vehicle', () => {
  it('rolls a critical at -2 for each missile, with no damage', () => {
    // Density 4 is two missiles.
    const mined = minedBattle(TRACKED, {
      type: 'inferno',
      damagePerLeg: 0,
      density: 4,
    });
    // Detonation 12; front and a 12 (10 after -2); front and a 7 (5).
    const events = mined.walkIn([6, 6, 3, 4, 6, 6, 3, 4, 4, 3]);

    expect(payloads(events, GameEventType.CriticalHitResolved)).toHaveLength(1);
    expect(ofType(events, GameEventType.DamageApplied)).toEqual([]);
    expect(ofType(events, GameEventType.MotiveDamaged)).toEqual([]);
    const { id, events: log } = mined.battle.session.getSession();
    expect(deriveState(id, log).units).toEqual(mined.state().units);
  });
});

describe('a ProtoMech in a mined hex', () => {
  const PROTO = 'protomechs/Minotaur';
  const hits = (events: readonly IGameEvent[]) =>
    events
      .filter((event) => event.type === GameEventType.DamageApplied)
      .map((event) => event.payload);
  const field = {
    type: 'conventional',
    damagePerLeg: 5,
    density: 10,
  } as const;

  it('takes the blast in blows of five on its own table', () => {
    // Detonation 9, then the locations: 7 the torso, 3 a near miss.
    const played = hits(minedBattle(PROTO, field).walkIn([4, 5, 3, 4, 1, 2]));
    expect(played).toHaveLength(1);
    expect(played[0]).toMatchObject({ location: ProtoLocation.TORSO });
  });

  it('is hit alike in the simulator', () => {
    const dice = [4, 5, 3, 4, 6, 3];
    const played = hits(minedBattle(PROTO, field).walkIn(dice));
    expect(played).toHaveLength(2);
    expect(hits(minedBattle(PROTO, field).simulateIn(dice).events)).toEqual(
      played,
    );
  });

  it('loses a location to every third inferno missile', () => {
    // Density 8 is four missiles: one location, here the legs on a 5.
    const mined = minedBattle(PROTO, {
      type: 'inferno',
      damagePerLeg: 0,
      density: 8,
    });
    mined.walkIn([4, 5, 2, 3]);
    const hurt = mined.state().units[mined.battle.attacker.id];
    expect(hurt.destroyedLocations).toEqual([ProtoLocation.LEGS]);
    // The fourth waits for more this turn.
    expect(hurt.pendingExternalHeat).toBe(4);
    const { id, events: log } = mined.battle.session.getSession();
    expect(deriveState(id, log).units).toEqual(mined.state().units);
  });

  it('leaves the field alone below the number', () => {
    expect(hits(minedBattle(PROTO, field).walkIn([4, 4]))).toEqual([]);
  });
});
