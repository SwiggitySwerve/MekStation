/** An aircraft drops bombs on the ground it flew over (MegaMek 48fcb2f64). */
import type {
  IBombLoad,
  IDamageAppliedPayload,
  IGameEvent,
  IGameSession,
  IHexAttackResolvedPayload,
  IHexCoordinate,
} from '@/types/gameplay';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { GameEventType, GamePhase, TerrainType } from '@/types/gameplay';
import { bombPoints } from '@/utils/gameplay/aerospace/bombs';
import {
  declareBombing,
  planBombing,
  type IBombOrder,
} from '@/utils/gameplay/bombAttack';
import { designatorMarkerPayload } from '@/utils/gameplay/designatorMarkers';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import {
  createMinefieldChangedEvent,
  createTerrainChangedEvent,
} from '@/utils/gameplay/gameEvents/status';
import {
  createUnitEjectedEvent,
  createUnitRetreatedEvent,
} from '@/utils/gameplay/gameEvents/statusPhysical';
import {
  appendEvent,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { resolveHexAttacks } from '@/utils/gameplay/hexAttackResolution';
import { endTurnFires, isBurning } from '@/utils/gameplay/hexFire';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { keyToCoord } from '@/utils/gameplay/hexMath';
import { enterMinedHex } from '@/utils/gameplay/minefields/mineEntry';
import { appendMineEffects } from '@/utils/gameplay/minefields/sessionMines';
import { effectiveSessionGrid } from '@/utils/gameplay/sessionTerrain';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import type { InteractiveSession } from '../InteractiveSession';

import { overflown } from './strafing.test-helpers';

const FOE = { q: 0, r: 0 };
const PLACES = { foe: FOE, friend: { q: 1, r: 0 }, far: { q: 0, r: -7 } };
const LOAD = { he: 3, cluster: 2, laserGuided: 2, inferno: 2, thunder: 3 };

const armed = (
  altitude: number,
  foe?: string,
  places: Parameters<typeof overflown>[1] = PLACES,
) => overflown(altitude, places, { bombs: LOAD, foe });

const order = (
  bombing: IBombOrder['bombing'],
  ...drops: readonly (Partial<IBombLoad> & { readonly hex: IHexCoordinate })[]
): IBombOrder => ({
  attackerId: 'fighter',
  bombing,
  drops: drops.map((drop) => ({ he: 0, cluster: 0, ...drop })),
});

/** Dice in the order they are rolled; a single die takes a pair's first. */
const dice =
  (...rolls: readonly (readonly [number, number])[]): DiceRoller =>
  () => {
    const [a, b] = rolls[0] ?? [3, 4];
    rolls = rolls.slice(1);
    return {
      dice: [a, b],
      total: a + b,
      isSnakeEyes: a + b === 2,
      isBoxcars: a + b === 12,
    };
  };

const resolved = (
  battle: InteractiveSession,
  given: IBombOrder,
  ...rolls: readonly (readonly [number, number])[]
): IGameSession =>
  resolveHexAttacks(
    declareBombing(battle.getSession(), given),
    dice(...rolls),
    battle.getGrid(),
  );

const harm = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload);

const harmTo = (events: readonly IGameEvent[], unitId: string) =>
  harm(events)
    .filter((each) => each.unitId === unitId)
    .reduce((sum, { damage }) => sum + damage, 0);

/** Heat a hit left waiting on the unit. */
const heatOn = ({ currentState }: IGameSession, unitId: string) =>
  currentState.units[unitId]?.pendingExternalHeat ?? 0;

const drops = ({ events }: IGameSession) =>
  events
    .filter(({ type }) => type === GameEventType.HexAttackResolved)
    .map(({ payload }) => payload as IHexAttackResolvedPayload);

const aircraft = (session: IGameSession) => {
  const state = session.currentState.units.fighter?.combatState;
  if (state?.kind !== 'aero') throw new Error('No fighter');
  return state.state;
};

const refusal = (battle: InteractiveSession, given: IBombOrder) => {
  const plan = planBombing(battle.getSession(), given);
  return plan.ok ? plan.toHitNumber : plan.reason;
};

it('rolls against 2 more for a dive and the altitude from level flight', () => {
  const battle = armed(4);
  const he = { hex: FOE, he: 1 };
  expect(refusal(battle, order('dive-bomb', he))).toBe(6);
  expect(refusal(battle, order('altitude-bomb', he))).toBe(10);
});

it('refuses what the rules forbid', () => {
  const he = (r: number, count = 1) => ({ hex: { q: 0, r }, he: count });
  const low = armed(2);
  expect(refusal(low, order('dive-bomb', he(0)))).toMatch(/altitude 3 to 5/);
  expect(refusal(low, order('altitude-bomb', he(0)))).toBe(8);

  const battle = armed(4);
  expect(refusal(battle, order('dive-bomb', he(0), he(1)))).toMatch(/one hex/);
  expect(refusal(battle, order('altitude-bomb', he(0), he(1)))).toBe(10);
  expect(refusal(battle, order('altitude-bomb', he(0), he(2)))).toMatch(
    /next to each other/,
  );
  expect(refusal(battle, order('altitude-bomb', he(0), he(0)))).toMatch(
    /already/,
  );
  expect(refusal(battle, order('dive-bomb', he(0, 4)))).toMatch(/that many/);
  expect(refusal(battle, order('dive-bomb'))).toMatch(/No bomb/);
  expect(
    refusal(battle, order('dive-bomb', { hex: { q: 3, r: 0 }, he: 1 })),
  ).toMatch(/not flown over/);
  expect(refusal(overflown(4, PLACES), order('dive-bomb', he(0)))).toBe(
    'It has no bombs',
  );
});

it('deals an HE bomb to its hex and a cluster bomb around it, friends too', () => {
  const he = resolved(armed(4), order('dive-bomb', { hex: FOE, he: 1 }));
  expect(harmTo(he.events, 'foe')).toBe(10);
  expect(harmTo(he.events, 'friend')).toBe(0);

  const cluster = resolved(
    armed(4),
    order('dive-bomb', { hex: FOE, cluster: 1 }),
  );
  expect(harmTo(cluster.events, 'foe')).toBe(5);
  expect(harmTo(cluster.events, 'friend')).toBe(5);
  expect(harmTo(cluster.events, 'fighter')).toBe(0);
});

it('strikes the back of a unit on a die of 4 or more', () => {
  const given = order('dive-bomb', { hex: FOE, he: 1 });
  const places = (side: number) =>
    harm(resolved(armed(4), given, [3, 4], [side, 1]).events).map(
      ({ location }) => location,
    );
  expect(places(3)).toHaveLength(2);
  expect(places(3).filter((it) => it.endsWith('_rear'))).toEqual([]);
  expect(places(4)).toHaveLength(2);
  expect(places(4).every((it) => it.endsWith('_rear'))).toBe(true);
});

it('lets a missed bomb drift as far as its roll fell short', () => {
  const dive = resolved(
    armed(4),
    order('dive-bomb', { hex: FOE, he: 1 }),
    [2, 2],
    [2, 1],
  );
  // Two short of 6, to the northeast.
  expect(drops(dive)).toEqual([
    expect.objectContaining({ hit: false, landed: { q: 2, r: -2 } }),
  ]);
  expect(harmTo(dive.events, 'foe')).toBe(0);

  const level = resolved(
    armed(4),
    order('altitude-bomb', { hex: FOE, he: 1 }),
    [1, 2],
    [3, 1],
  );
  // Seven short of 10, straight ahead, on the unit there.
  expect(drops(level)[0]?.landed).toEqual({ q: 0, r: -7 });
  expect(harmTo(level.events, 'far')).toBe(10);
});

it('loses a bomb that drifts off the map', () => {
  const lost = resolved(
    armed(5),
    order('altitude-bomb', { hex: FOE, he: 1 }),
    [1, 1],
    [3, 1],
  );
  expect(drops(lost)[0]).toMatchObject({ hit: false, damage: 0 });
  expect(drops(lost)[0]).not.toHaveProperty('landed');
  expect(harm(lost.events)).toEqual([]);
});

it('rolls for each bomb, spends it and takes two altitude for a dive', () => {
  const battle = armed(4);
  battle.bomb(
    order('dive-bomb', { hex: FOE, he: 2, cluster: 1, laserGuided: 1 }),
  );
  for (let step = 0; battle.getState().phase !== GamePhase.Heat; step++) {
    if (step > 10) throw new Error('Never reached heat');
    battle.advancePhase();
  }
  const session = battle.getSession();
  expect(drops(session)).toHaveLength(4);
  expect(aircraft(session).bombs).toEqual({
    he: 1,
    cluster: 1,
    laserGuided: 1,
    inferno: 2,
    thunder: 3,
  });
  expect(aircraft(session).altitude).toBe(2);
  const stored = session.events.map((event) => JSON.stringify(event));
  expect(loadReplayLibraryNdjson(stored.join('\n'), 'bombs').kind).toBe(
    'loaded',
  );
  expect(
    hydrateGameSessionFromEvents(session.id, session.events).currentState.units
      .fighter?.combatState,
  ).toEqual(session.currentState.units.fighter?.combatState);
});

it('harms every trooper of a squad and twice as many of a platoon', () => {
  const he = order('dive-bomb', { hex: FOE, he: 1 });
  const squad = resolved(
    armed(4, 'battlearmor/Achileus Light Battle Armor [David](Sqd4)'),
    he,
  );
  expect(harm(squad.events).filter((it) => it.unitId === 'foe')).toHaveLength(
    4,
  );

  const platoon = resolved(
    armed(4, 'infantry/bandit-motorized-point-rifle'),
    he,
  );
  // 10 points, doubled for the blast and again on open ground.
  expect(harmTo(platoon.events, 'foe')).toBeGreaterThan(20);
});

// TWGameManager.java:32114-32131, :12153-12163: 40 points of ice, 20 a bomb.
it.each([
  [1, false],
  [2, true],
])('%i HE bombs on ice: a unit on it falls in, %s', (count, breaks) => {
  const battle = armed(4);
  const grid = battle.getGrid();
  const hexes = new Map(grid.hexes);
  const terrain = terrainStringFromFeatures(
    [TerrainType.Ice, TerrainType.Water].map((type) => ({ type, level: 1 })),
  );
  hexes.set('0,0', { ...hexes.get('0,0')!, terrain });
  const board = { ...grid, hexes };
  const session = resolveHexAttacks(
    declareBombing(
      battle.getSession(),
      order('dive-bomb', { hex: FOE, he: count }),
    ),
    dice(),
    board,
  );
  const ice = terrainFeaturesFromString(
    effectiveSessionGrid(session, board)?.hexes.get('0,0')?.terrain ?? '',
  ).find(({ type }) => type === TerrainType.Ice);
  expect(ice?.terrainFactor).toBe(breaks ? undefined : 20);
  expect(ice === undefined).toBe(breaks);
  const { foe } = session.currentState.units;
  expect(foe?.prone ?? false).toBe(breaks);
});

describe('a laser-guided bomb', () => {
  /**
   * The number each bomb needed, with TAG on `marked` before they fall and
   * `left` the event with which that unit left the battle after it.
   */
  const needed = (
    marked: string | undefined,
    given: IBombOrder,
    left?: (session: IGameSession) => IGameEvent,
    tagger = marked === 'foe' ? 'friend' : 'far',
  ) => {
    const battle = armed(4, undefined, { ...PLACES, friend: { q: 0, r: 2 } });
    let session = declareBombing(battle.getSession(), given);
    const mark =
      marked &&
      designatorMarkerPayload({
        attackerId: tagger,
        targetId: marked,
        weapon: { id: 'tag', name: 'TAG' },
        teamId: undefined,
        turn: session.currentState.turn,
      });
    if (mark)
      session = appendEvent(session, {
        ...createEventBase(
          session.id,
          session.events.length,
          GameEventType.DesignatorMarkerApplied,
          session.currentState.turn,
          GamePhase.WeaponAttack,
          mark.attackerId,
        ),
        payload: mark,
      });
    if (left) session = appendEvent(session, left(session));
    return drops(resolveHexAttacks(session, dice(), battle.getGrid())).map(
      ({ toHitNumber }) => toHitNumber,
    );
  };
  const guided = order('dive-bomb', { hex: FOE, laserGuided: 1 });

  it('needs 2 less where TAG marks an enemy, and other bombs do not', () => {
    expect(needed('foe', guided)).toEqual([4]);
    expect(
      needed('foe', order('dive-bomb', { hex: FOE, he: 1, laserGuided: 1 })),
    ).toEqual([6, 4]);
  });

  it.each([
    ['nobody is marked', undefined, FOE],
    ['the marked unit is a friend', 'friend', { q: 0, r: 2 }],
    ['the mark is in another hex', 'foe', { q: 0, r: 1 }],
  ])('needs as much as any bomb when %s', (_, marked, hex) => {
    expect(needed(marked, order('dive-bomb', { hex, laserGuided: 1 }))).toEqual(
      [6],
    );
  });

  const now = ({ id, events, currentState }: IGameSession) =>
    [id, events.length, currentState.turn, GamePhase.WeaponAttack] as const;
  it.each([
    [
      'has retreated',
      (session: IGameSession) =>
        createUnitRetreatedEvent(...now(session), 'foe', 'north'),
    ],
    [
      'has lost its pilot to an ejection',
      (session: IGameSession) =>
        createUnitEjectedEvent(...now(session), 'foe', 'player_declared'),
    ],
  ])('gains nothing from a marked unit that %s', (_, left) => {
    expect(needed('foe', guided, left)).toEqual([6]);
  });

  // BombAttackHandler.java:161-164: only a friend's TAG helps.
  it('gains nothing from the mark of another side', () => {
    expect(needed('foe', guided, undefined, 'far')).toEqual([6]);
  });

  it('deals its 10 points to its hex', () => {
    const { events } = resolved(armed(4), guided);
    expect(harmTo(events, 'foe')).toBe(10);
    expect(harmTo(events, 'friend')).toBe(0);
  });
});

describe('an inferno bomb', () => {
  const inferno = order('dive-bomb', { hex: FOE, inferno: 1 });
  const on = (foe: string) => resolved(armed(4, foe), inferno);

  it("heats a 'Mech in its hex by 10 and nobody else", () => {
    const session = resolved(armed(4), inferno);
    expect(heatOn(session, 'foe')).toBe(10);
    expect(heatOn(session, 'friend')).toBe(0);
    expect(harm(session.events)).toEqual([]);
  });

  it('kills three troopers of a platoon with each missile', () => {
    const battle = armed(4, 'infantry/bandit-motorized-point-rifle');
    const before = Object.values(
      battle.getSession().currentState.units.foe?.structure ?? {},
    ).reduce((sum, points) => sum + points, 0);
    expect(harmTo(resolved(battle, inferno).events, 'foe')).toBe(
      Math.min(15, before),
    );
  });

  it('kills a trooper of a squad with every third missile', () => {
    const { events } = on(
      'battlearmor/Achileus Light Battle Armor [David](Sqd4)',
    );
    expect(
      events.filter(({ type }) => type === GameEventType.TrooperKilled),
    ).toHaveLength(1);
  });

  it('rolls five times on a vehicle, which takes no damage', () => {
    const { events } = on('vehicles/Vedette Medium Tank');
    expect(
      events.filter(({ type }) => type === GameEventType.AttackResolved),
    ).toHaveLength(5);
    expect(harm(events)).toEqual([]);
  });

  it.each([
    [0, 5],
    [1, 0],
  ])('reaches a VTOL at altitude %i with %i missiles', (altitude, missiles) => {
    const battle = armed(4, 'vehicles/Balac Strike VTOL');
    const start = declareBombing(battle.getSession(), inferno);
    const { foe } = start.currentState.units;
    if (foe?.combatState?.kind !== 'vehicle') throw new Error('No VTOL');
    const { state } = foe.combatState;
    const currentState = {
      ...start.currentState,
      units: {
        ...start.currentState.units,
        foe: {
          ...foe,
          combatState: {
            kind: 'vehicle' as const,
            state: { ...state, altitude },
          },
        },
      },
    };
    stampFoldRevision(currentState, start.events);
    const { events } = resolveHexAttacks(
      { ...start, currentState },
      dice(),
      battle.getGrid(),
    );
    expect(
      events.filter(({ type }) => type === GameEventType.AttackResolved),
    ).toHaveLength(missiles);
  });

  // TWGameManager.java:32439-32442 asks for no roll, fuel or Starting Fires.
  const { Ice, Mud, Snow, Water } = TerrainType;
  it.each([
    ['snow to mud', undefined, [Snow], [Mud], false],
    ["ice, and a 'Mech falls in", undefined, [Ice, Water], [Water], true],
    [
      'ice under a tank',
      'vehicles/Vedette Medium Tank',
      [Ice, Water],
      [Water],
      false,
    ],
  ] as const)('melts %s', (_, foe, frozen, left, prone) => {
    const battle = armed(4, foe);
    const grid = battle.getGrid();
    const terrain = terrainStringFromFeatures(
      frozen.map((type) => ({ type, level: 1 })),
    );
    const hexes = new Map(grid.hexes);
    hexes.set('0,0', { ...hexes.get('0,0')!, terrain });
    const session = resolveHexAttacks(
      declareBombing(battle.getSession(), inferno),
      dice(),
      { ...grid, hexes },
    );
    expect(
      session.events
        .filter(({ type }) => type === GameEventType.TerrainChanged)
        .map(({ payload }) => payload),
    ).toEqual([
      expect.objectContaining({
        reason: 'melted',
        terrain: terrainStringFromFeatures(
          left.map((type) => ({ type, level: 1 })),
        ),
      }),
    ]);
    const { units } = session.currentState;
    expect(units.foe?.prone ?? false).toBe(prone);
    // A tank is lost in the water before the missiles reach it.
    expect(units.foe?.destroyed ?? false).toBe(foe !== undefined);
    expect(
      session.events.filter(
        ({ type }) => type === GameEventType.AttackResolved,
      ),
    ).toHaveLength(foe ? 0 : 1);
  });

  it('burns on bare ground from turn to turn, with Starting Fires only', () => {
    const battle = armed(4);
    const grid = battle.getGrid();
    const burning = (session: IGameSession) =>
      isBurning(
        terrainFeaturesFromString(
          effectiveSessionGrid(session, grid)?.hexes.get('0,0')?.terrain ?? '',
        ),
      );
    expect(burning(resolved(battle, inferno))).toBe(false);

    const session = battle.getSession();
    const lit = resolveHexAttacks(
      declareBombing(
        {
          ...session,
          config: { ...session.config, optionalRules: [START_FIRES] },
        },
        inferno,
      ),
      dice(),
      grid,
    );
    expect(burning(lit)).toBe(true);
    const later = endTurnFires(
      endTurnFires(lit, () => 1, grid),
      () => 1,
      grid,
    );
    expect(burning(later)).toBe(true);
  });
});

describe('a Thunder bomb', () => {
  const densities = ({ currentState }: IGameSession) =>
    Object.fromEntries(
      Object.entries(currentState.minefields ?? {}).map(([key, field]) => [
        key,
        field.density,
      ]),
    );
  const around = ['0,0', '1,0', '1,-1', '0,-1', '-1,0', '-1,1', '0,1'];
  const mines = (count: number) =>
    order('dive-bomb', { hex: FOE, thunder: count });

  it('harms nobody and mines its hex and the six around it', () => {
    const session = resolved(armed(4), mines(1));
    expect(harm(session.events)).toEqual([]);
    expect(densities(session)).toEqual(
      Object.fromEntries(around.map((key) => [key, 20])),
    );
  });

  it('adds to the mines there, up to 30', () => {
    const session = resolved(armed(4), mines(3));
    expect(densities(session)['0,0']).toBe(30);
    // Nothing is told of a hex that takes no more.
    expect(
      session.events.filter(
        ({ type }) => type === GameEventType.MinefieldChanged,
      ),
    ).toHaveLength(14);
  });

  it('leaves a field of another kind as it is', () => {
    const battle = armed(4);
    const before = battle.getSession();
    const vibrabomb = {
      type: 'vibrabomb',
      damagePerLeg: 10,
      setting: 40,
    } as const;
    const mined = appendEvent(
      before,
      createMinefieldChangedEvent(
        before.id,
        before.events.length,
        before.currentState.turn,
        before.currentState.phase,
        {
          operation: 'add',
          hex: { q: 1, r: 0 },
          minefield: vibrabomb,
          reason: 'scenario_setup',
        },
      ),
    );
    const { currentState } = resolveHexAttacks(
      declareBombing(mined, mines(1)),
      dice(),
      battle.getGrid(),
    );
    expect(currentState.minefields?.['1,0']).toMatchObject(vibrabomb);
    expect(currentState.minefields?.['0,1']?.density).toBe(20);
  });

  it('goes off under a unit that walks in, and the battle can be replayed', () => {
    const battle = armed(4);
    battle.bomb(mines(1));
    for (let step = 0; battle.getState().phase !== GamePhase.Heat; step++) {
      if (step > 10) throw new Error('Never reached heat');
      battle.advancePhase();
    }
    const session = battle.getSession();
    const stored = session.events.map((event) => JSON.stringify(event));
    expect(loadReplayLibraryNdjson(stored.join('\n'), 'mines').kind).toBe(
      'loaded',
    );
    const [key] = Object.keys(session.currentState.minefields ?? {});
    const mined = keyToCoord(key ?? '');
    const struck = appendMineEffects(
      session,
      { grid: battle.getGrid(), d6Roller: () => 6 },
      GamePhase.Movement,
      (host) => enterMinedHex(host, 'far', mined),
    );
    expect(harmTo(struck.events.slice(session.events.length), 'far')).toBe(20);
  });
});

it('goes off at the level of an enemy over a building', () => {
  // A VTOL over a building of two levels.
  const battle = armed(4, 'vehicles/Balac Strike VTOL');
  const start = declareBombing(
    battle.getSession(),
    order('dive-bomb', { hex: FOE, he: 1 }),
  );
  const { foe } = start.currentState.units;
  const grid = battle.getGrid();
  const tile = grid.hexes.get('0,0');
  if (foe?.combatState?.kind !== 'vehicle' || !tile) throw new Error('No VTOL');
  const { state } = foe.combatState;
  const drop = (altitude: number) => {
    const currentState = {
      ...start.currentState,
      units: {
        ...start.currentState.units,
        foe: {
          ...foe,
          combatState: {
            kind: 'vehicle' as const,
            state: { ...state, altitude },
          },
        },
      },
    };
    stampFoldRevision(currentState, start.events);
    const terrain = JSON.stringify([
      { type: 'building', level: 2, buildingId: 'b', constructionFactor: 40 },
    ]);
    const { events } = resolveHexAttacks({ ...start, currentState }, dice(), {
      ...grid,
      hexes: new Map(grid.hexes).set('0,0', { ...tile, terrain }),
    });
    return {
      vtol: harmTo(events, 'foe') > 0,
      building: events.some(
        ({ type }) => type === GameEventType.TerrainChanged,
      ),
    };
  };
  expect(drop(3)).toEqual({ vtol: true, building: false });
  // Too high for that: it goes off on the ground.
  expect(drop(4)).toEqual({ vtol: false, building: true });
});

describe('a fuel-air bomb', () => {
  const PLATOON = 'infantry/bandit-motorized-point-rifle';
  const SQUAD = 'battlearmor/Achileus Light Battle Armor [David](Sqd4)';
  const small = order('dive-bomb', { hex: FOE, fuelAirSmall: 1 });
  const large = order('dive-bomb', { hex: FOE, fuelAirLarge: 1 });
  const fuelAir = (
    foe?: string,
    places: Parameters<typeof overflown>[1] = PLACES,
    atmosphere: 'standard' | 'thin' | 'trace' = 'standard',
  ) => {
    const battle = overflown(4, places, {
      foe,
      bombs: { he: 0, cluster: 0, fuelAirSmall: 1, fuelAirLarge: 1 },
    });
    const held = battle as unknown as { session: IGameSession };
    const { config } = held.session;
    held.session = {
      ...held.session,
      config: {
        ...config,
        environmentalConditions: {
          ...config.environmentalConditions!,
          atmosphere,
        },
      },
    };
    return battle;
  };
  const survival = ({ events }: IGameSession) =>
    events
      .filter(
        ({ type, payload }) =>
          type === GameEventType.PSRResolved &&
          (payload as { reasonCode?: string }).reasonCode === 'fuel_air_blast',
      )
      .map(({ payload }) => payload as { targetNumber: number; roll: number });

  it.each([
    [small, [20, 10, 5, 0]],
    [large, [30, 20, 10, 5]],
  ])('does less with each ring and 5 in the last (%#)', (given, damage) => {
    for (const [ring, expected] of damage.entries()) {
      const session = resolved(
        fuelAir(undefined, { ...PLACES, friend: { q: ring, r: 0 } }),
        given,
      );
      expect(harmTo(session.events, 'friend')).toBe(expected);
    }
  });

  it('does half as much in thin air and nothing without air', () => {
    const inAir = (atmosphere: 'thin' | 'trace') =>
      resolved(fuelAir(undefined, PLACES, atmosphere), small);
    expect(harmTo(inAir('thin').events, 'foe')).toBe(10);
    expect(harm(inAir('trace').events)).toEqual([]);
    expect(drops(inAir('trace'))[0]).toMatchObject({ hit: true, damage: 0 });
  });

  it.each([
    [PLATOON, 9, true],
    [PLATOON, 10, false],
    [SQUAD, 6, true],
    [SQUAD, 7, false],
  ])('kills %s outright at 4 hexes on a total of %i: %s', (foe, sum, dies) => {
    const roll = sum - 4;
    const session = resolved(
      fuelAir(foe, { ...PLACES, foe: { q: 4, r: 0 }, friend: { q: 5, r: 0 } }),
      small,
      [3, 4],
      [1, 1],
      [roll - 1, 1],
    );
    expect(survival(session)).toEqual([
      expect.objectContaining({
        roll,
        targetNumber: foe === PLATOON ? 6 : 3,
        passed: !dies,
      }),
    ]);
    expect(session.currentState.units.foe?.destroyed ?? false).toBe(dies);
    const stored = session.events.map((event) => JSON.stringify(event));
    expect(loadReplayLibraryNdjson(stored.join('\n'), 'fuel-air').kind).toBe(
      'loaded',
    );
  });

  it('leaves infantry alone that no roll could kill', () => {
    const far = { ...PLACES, foe: { q: 8, r: 0 } };
    expect(survival(resolved(fuelAir(PLATOON, far), small))).toEqual([]);
  });

  it.each([
    ['was built light', 15, 7],
    ['was built heavier and stands at the same', 40, 10],
  ])('hurts a building more only where it %s', (_, built, left) => {
    const battle = fuelAir();
    const terrain = (constructionFactor: number) =>
      JSON.stringify([
        { type: 'building', level: 1, buildingId: 'b', constructionFactor },
      ]);
    const bare = battle.getGrid();
    const hex = { q: 2, r: 0 };
    const tile = bare.hexes.get('2,0')!;
    const grid = {
      ...bare,
      hexes: new Map(bare.hexes).set('2,0', {
        ...tile,
        terrain: terrain(built),
      }),
    };
    const start = declareBombing(battle.getSession(), small);
    const session = resolveHexAttacks(
      appendEvent(
        start,
        createTerrainChangedEvent(
          start.id,
          start.events.length,
          start.currentState.turn,
          start.currentState.phase,
          {
            hex,
            terrain: terrain(15),
            elevation: tile.elevation,
            previousTerrain: terrain(built),
            previousElevation: tile.elevation,
            reason: 'weapons_fire',
          },
        ),
      ),
      dice(),
      grid,
    );
    const now = effectiveSessionGrid(session, grid)?.hexes.get('2,0')?.terrain;
    expect(terrainFeaturesFromString(now ?? '')[0]?.constructionFactor).toBe(
      left,
    );
  });

  it('lights woods on 7 with Starting Fires on, and clears mines on 10', () => {
    const battle = fuelAir();
    const bare = battle.getGrid();
    const grid = {
      ...bare,
      hexes: new Map(bare.hexes).set('2,0', {
        ...bare.hexes.get('2,0')!,
        terrain: TerrainType.LightWoods,
      }),
    };
    const start = declareBombing(battle.getSession(), small);
    const { turn, phase } = start.currentState;
    const mined = appendEvent(
      {
        ...start,
        config: { ...start.config, optionalRules: [START_FIRES] },
      },
      createMinefieldChangedEvent(start.id, start.events.length, turn, phase, {
        operation: 'add',
        hex: { q: 0, r: 1 },
        minefield: { type: 'conventional', damagePerLeg: 0, density: 10 },
        reason: 'laid',
      }),
    );
    const after = (die: number) =>
      resolveHexAttacks(
        mined,
        () => ({
          dice: [die, die],
          total: die * 2,
          isSnakeEyes: false,
          isBoxcars: die === 6,
        }),
        grid,
      );
    const burns = (session: IGameSession) =>
      isBurning(
        terrainFeaturesFromString(
          effectiveSessionGrid(session, grid)?.hexes.get('2,0')?.terrain ?? '',
        ),
      );
    expect(burns(after(3))).toBe(false);
    expect(after(3).currentState.minefields?.['0,1']).toBeDefined();
    expect(burns(after(5))).toBe(true);
    expect(after(5).currentState.minefields?.['0,1']).toBeUndefined();
  });

  it('fills two bomb points when large', () => {
    const battle = fuelAir();
    expect(aircraft(battle.getSession()).bombs).toEqual({
      he: 0,
      cluster: 0,
      fuelAirSmall: 1,
      fuelAirLarge: 1,
    });
    expect(bombPoints(aircraft(battle.getSession()).bombs!)).toBe(3);
  });
});
