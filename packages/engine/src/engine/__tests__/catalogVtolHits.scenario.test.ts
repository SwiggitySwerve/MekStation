/**
 * Shots at VTOLs, WiGEs and hovercraft in a player's battle: the rotor, forced
 * landings, crashes and sinking (MegaMek 48fcb2f64a1b VTOL.java:208-277,
 * AirborneVehicleCrashHandler.java).
 */
import type {
  IGameEvent,
  ITerrainFeature,
  IVTOLCrashCheckPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createVTOLCrashCheckEvent } from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 30 tons, 10/15, fusion; armor 10/8/8/6, rotor 2. */
const COBRA = 'vehicles/Cobra VTOL Transport (Fusion)';
/** 50 tons, armor 11/7/7/4. */
const WIGE = 'vehicles/Sturmvogel Gunship WiGE';
const HOVERCRAFT = 'vehicles/Bellona Hover Tank (XL)';
const TURRETLESS = 'vehicles/BattleMech Recovery Vehicle';
/** The target stays here when the battle opens seven hexes apart. */
const DISTANCE = 7;
const HIT = [6, 6];

/** One die of the battle takes two draws and keeps the first. */
const single = (...dice: number[]) => dice.flatMap((die) => [die, 3]);

interface IShot {
  readonly altitude?: number;
  readonly overWater?: boolean;
  readonly overWoods?: boolean;
  readonly over?: readonly ITerrainFeature[];
  readonly weapon?: RegExp;
  /** The dice of a second shot, after the attack roll. */
  readonly then?: readonly number[];
}

function shootAt(
  target: string,
  dice: readonly number[],
  {
    altitude,
    overWater = false,
    overWoods = false,
    over,
    weapon = /medium laser/i,
    then,
  }: IShot = {},
) {
  const home = catalogBattle(ATLAS, DISTANCE, target).session.getSession()
    .currentState.units.target.position;
  const battle = catalogBattle(ATLAS, DISTANCE, target, [], {
    water: overWater ? [home] : [],
    woods: overWoods ? [home] : [],
    terrain: over ? [{ ...home, features: over }] : [],
  });
  const { attacker, session } = battle;
  expect(session.getSession().currentState.units.target.position).toEqual(home);
  if (altitude !== undefined) {
    session.applyRuntimeMovementState('target', {
      source: 'scenario_setup',
      vehicleAltitude: altitude,
    });
  }
  const salvo = then ? [dice, then] : [dice];
  const guns = attacker.weapons
    .filter((w) => weapon.test(w.name))
    .slice(0, salvo.length);
  expect(guns).toHaveLength(salvo.length);
  const { events } = battle.fire(
    guns.map((gun) => gun.id),
    salvo.flatMap((shot) => [...HIT, ...shot]),
  );
  const { currentState, events: history, id } = session.getSession();
  const unit = currentState.units.target;
  // Rebuilding the battle from its record gives the same vehicle.
  expect(
    hydrateGameSessionFromEvents(id, history).currentState.units.target
      .combatState,
  ).toEqual(unit.combatState);
  if (unit.combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  return {
    session,
    events,
    unit,
    vehicle: unit.combatState.state,
    mp: session.getMovementCapability('target'),
  };
}

const flights = (events: readonly IGameEvent[]) =>
  events
    .filter((event) => event.type === GameEventType.VTOLCrashCheck)
    .map((event) => event.payload as IVTOLCrashCheckPayload);

const ROTOR = [5, 5];
/** Location 12, then the rotor critical roll 11. */
const ROTOR_DESTROYED = [6, 6, ...single(6, 5)];
/** Location 2, then the critical roll 10. */
const PILOT_HIT = [1, 1, ...single(5, 5)];

describe('a rotor hit', () => {
  it.each([
    ['medium laser', /medium laser/i, 1],
    ['AC/20', /ac\/20|autocannon/i, 0],
  ])('by a %s does a tenth of the damage', (_name, weapon, armorLeft) => {
    const { vehicle } = shootAt(COBRA, ROTOR, { weapon });
    expect(vehicle.armor).toMatchObject({ Rotor: armorLeft });
  });

  it('slows the VTOL by 1 cruise MP', () => {
    const { mp, events } = shootAt(COBRA, ROTOR);
    expect(mp).toMatchObject({ walkMP: 9, runMP: 14 });
    expect(flights(events)).toEqual([]);
  });
});

describe('a VTOL in the air', () => {
  it('crashes when its rotor is destroyed', () => {
    const { events, vehicle, unit } = shootAt(COBRA, ROTOR_DESTROYED, {
      altitude: 1,
    });
    // 30 tons, one level: 3 x 2 damage; a 3 turns it two hexsides.
    expect(flights(events)).toEqual([
      expect.objectContaining({
        result: 'crashed',
        altitude: 1,
        altitudeAfter: 0,
        fallDamage: 6,
      }),
    ]);
    expect(vehicle).toMatchObject({ altitude: 0, destroyed: false });
    expect(vehicle.motive.immobilized).toBe(true);
    expect(unit.facing).toBe(5);
  });

  it('is lost when it crashes into water', () => {
    const { events, unit } = shootAt(COBRA, ROTOR_DESTROYED, {
      altitude: 2,
      overWater: true,
    });
    expect(flights(events)).toEqual([
      expect.objectContaining({ result: 'crashed', fallDamage: 0 }),
    ]);
    expect(unit.destroyed).toBe(true);
    expect(
      events.find(({ type }) => type === GameEventType.UnitDestroyed)?.payload,
    ).toMatchObject({ unitId: 'target', killerUnitId: 'attacker' });
  });

  it.each([
    [[3, 3], 2],
    [[3, 4], 3],
  ])('drops a level when its hit pilot rolls %j against 7', (roll, height) => {
    const { events, vehicle } = shootAt(
      COBRA,
      [...PILOT_HIT, ...single(...roll)],
      { altitude: 3 },
    );
    expect(vehicle.altitude).toBe(height);
    expect(flights(events)).toHaveLength(3 - height);
  });

  // It cannot go below 1 over water and 3 over woods.
  it.each([
    [{ altitude: 1, overWater: true }, ['crashed'], true, 0],
    [{ altitude: 2, overWater: true }, ['dropped', 'crashed'], true, 0],
    [{ altitude: 3, overWater: true }, ['dropped'], false, 2],
    [{ altitude: 3, overWoods: true }, ['crashed'], true, 0],
    [{ altitude: 4, overWoods: true }, ['dropped', 'crashed'], true, 0],
    [{ altitude: 1 }, ['dropped'], false, 0],
  ])(
    'crashes at %j when it cannot sink lower: %j',
    (at, results, lost, height) => {
      const { events, unit, vehicle } = shootAt(
        COBRA,
        [...PILOT_HIT, ...single(3, 3)],
        at,
      );
      expect(flights(events).map(({ result }) => result)).toEqual(results);
      expect(unit.destroyed).toBe(lost);
      expect(vehicle.altitude).toBe(height);
    },
  );

  it('stays on the ground when it is there already', () => {
    const { events } = shootAt(COBRA, ROTOR_DESTROYED);
    expect(flights(events)).toEqual([]);
  });
});

it('leaves a crash recorded before crashes were applied as it was', () => {
  const { session } = shootAt(COBRA, ROTOR, { altitude: 3 });
  const before = session.getSession();
  const after = appendEvent(
    before,
    createVTOLCrashCheckEvent(
      {
        gameId: before.id,
        sequence: before.events.length,
        turn: before.currentState.turn,
        phase: before.currentState.phase,
      },
      { unitId: 'target', altitude: 3, fallDamage: 30 },
    ),
  );
  expect(after.currentState.units.target).toEqual(
    before.currentState.units.target,
  );
});

describe('a WiGE in the air', () => {
  // Location 4, then the motive dice: a 12 stops it.
  it('crashes when its motive system is gone', () => {
    const { events, vehicle } = shootAt(WIGE, [2, 2, ...single(6, 6)], {
      altitude: 1,
    });
    expect(vehicle.motive.immobilized).toBe(true);
    expect(flights(events)).toEqual([
      expect.objectContaining({ result: 'crashed', fallDamage: 10 }),
    ]);
  });

  // A trench is no ground of its own, so what it is dug in decides.
  it.each([
    [[TerrainType.Trench], false],
    [[TerrainType.Road, TerrainType.Trench], false],
    [[TerrainType.Rough], true],
    [[TerrainType.Rough, TerrainType.Trench], true],
  ])('comes down on %j: lost %s', (types, lost) => {
    const { events, unit, vehicle } = shootAt(WIGE, [2, 2, ...single(6, 6)], {
      altitude: 1,
      over: types.map((type) => ({ type, level: 1 })),
    });
    expect(flights(events)).toEqual([
      expect.objectContaining({ result: 'crashed', altitudeAfter: 0 }),
    ]);
    expect(vehicle.altitude).toBe(0);
    expect(unit.destroyed).toBe(lost);
  });
});

describe('a WiGE with a hit engine', () => {
  // Both shots hit the right side for minor motive damage, which counts once;
  // the second also hits the engine.
  it('lands harder with steering damage', () => {
    const { events } = shootAt(WIGE, [2, 3, ...single(1, 1)], {
      altitude: 1,
      then: [2, 3, ...single(1, 1), ...single(5, 6), ...single(2, 3)],
    });
    expect(flights(events)).toEqual([
      expect.objectContaining({ result: 'crashed', targetNumber: 6, roll: 5 }),
    ]);
  });
});

it('makes a WiGE harder to land with its commander hit as well', () => {
  // Three groups of five missiles: the front for a critical 10, the commander,
  // then the right side twice as above.
  const { events } = shootAt(
    WIGE,
    [
      ...[6, 6],
      ...[1, 1, ...single(5, 5)],
      ...[2, 3, ...single(1, 1)],
      ...[2, 3, ...single(1, 1), ...single(5, 6), ...single(3, 3)],
    ],
    { altitude: 1, weapon: /lrm/i },
  );
  expect(flights(events)).toEqual([
    expect.objectContaining({ result: 'crashed', targetNumber: 7, roll: 6 }),
  ]);
});

describe('a hovercraft stopped on water', () => {
  it.each([
    [true, true],
    [false, false],
  ])('over water %s: lost %s', (overWater, lost) => {
    const { unit, vehicle } = shootAt(HOVERCRAFT, [2, 2, ...single(6, 6)], {
      overWater,
    });
    expect(vehicle.motive.immobilized).toBe(true);
    expect(unit.destroyed).toBe(lost);
  });
});

describe('a tank without a turret', () => {
  it('takes a roll of 10 in the front', () => {
    const { events } = shootAt(TURRETLESS, [5, 5]);
    expect(
      events
        .filter((event) => event.type === GameEventType.DamageApplied)
        .map(({ payload }) => (payload as { location: string }).location),
    ).toEqual(['Front']);
  });
});
