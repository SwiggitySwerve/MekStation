/**
 * An aircraft that lands over a strip or, with VSTOL gear, where it is
 * (MegaMek 48fcb2f64 IAero.java:516-642, :848-945,
 * TWGameManager.java:4103-4195).
 */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IAircraftCrashedPayload,
  type IDamageAppliedPayload,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameSession,
  type IHexGrid,
  type IMovementDeclaredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { appendAircraftCrash } from '@/utils/gameplay/aerospace/flightCrash';
import { aeroState } from '@/utils/gameplay/aerospace/flightStatus';
import {
  landingStrip,
  planLanding,
  type LandingKind,
} from '@/utils/gameplay/aerospace/landing';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { createHexGrid, setTerrain } from '@/utils/gameplay/hexGrid';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const STUKA = 'aerospace/Stuka STU-K5';
const VSTOL = 'aerospace/Guardian Fighter C';
const LAND = {
  velocity: 1,
  altitude: 1,
  turns: [],
  landing: 'runway',
} as const;

/** A battle in its first Movement phase with `file` low over the map. */
function lowBattle(file = STUKA, dice: readonly number[] = []) {
  const flier = adapted(file, GameSide.Player, 'flier');
  const session = new GameEngine({
    seed: 5,
    mapRadius: 12,
    turnLimit: 6,
  }).createInteractiveSession(
    [{ ...flier, aerospaceInit: { ...flier.aerospaceInit!, altitude: 1 } }],
    [adapted(ATLAS, GameSide.Opponent, 'foe')],
    [pilot('flier', GameSide.Player), pilot('foe', GameSide.Opponent)],
  );
  while (session.getState().phase !== GamePhase.Movement)
    session.advancePhase();
  const queue = [...dice];
  (session as unknown as { d6Roller: () => number }).d6Roller = () =>
    queue.shift() ?? 1;
  return session;
}

function having(
  unit: IUnitGameState,
  change: Partial<NonNullable<ReturnType<typeof aeroState>>>,
): IUnitGameState {
  return {
    ...unit,
    combatState: { kind: 'aero', state: { ...aeroState(unit)!, ...change } },
  };
}

/** The battle with `unit` in place of its own. */
function withUnit(log: IGameSession, unit: IUnitGameState): IGameSession {
  const currentState = {
    ...log.currentState,
    units: { ...log.currentState.units, [unit.id]: unit },
  };
  stampFoldRevision(currentState, log.events);
  return { ...log, currentState };
}

const flat = createHexGrid({ radius: 12 });
const terrain = (...features: ITerrainFeature[]) =>
  terrainStringFromFeatures(features) as TerrainType;
const log = lowBattle().getSession();
const flier = log.currentState.units.flier!;
const vstolLog = lowBattle(VSTOL).getSession();
const vstol = vstolLog.currentState.units.flier!;

/** The number to reach, or why it cannot land. */
function target(
  unit: IUnitGameState,
  grid: IHexGrid = flat,
  kind: LandingKind = 'runway',
): number | string {
  const plan = planLanding(withUnit(log, unit), unit, kind, grid);
  return plan.ok ? plan.targetNumber : plan.reason;
}

describe('the roll', () => {
  // Piloting 5 and 2 for clear ground.
  it.each([
    ['a sound fighter', flier, 7],
    ['velocity above 2', having(flier, { currentVelocity: 4 }), 9],
    ['avionics hits', having(flier, { avionicsHits: 1 }), 8],
    ['damaged thrusters', having(flier, { thrusterHits: 1 }), 11],
    ['damaged landing gear', having(flier, { gearHit: true }), 12],
    [
      'an open nose',
      having(flier, {
        armorByArc: { ...aeroState(flier)!.armorByArc, nose: 0 },
      }),
      9,
    ],
    ['half its thrust', having(flier, { thrustPenalty: 3 }), 9],
    // The wounds of the pilot count for no landing, unlike other rolls.
    ['a wounded pilot', { ...flier, pilotWounds: 2 }, 7],
  ] as const)('of %s', (_name, unit, expected) => {
    expect(target(unit)).toBe(expected);
  });

  const paved = landingStrip(flier, 'runway').reduce(
    (grid, hex) => setTerrain(grid, hex, TerrainType.Pavement),
    setTerrain(flat, flier.position, TerrainType.Pavement),
  );
  const at = (index: number, ...features: ITerrainFeature[]) =>
    setTerrain(
      paved,
      landingStrip(flier, 'runway')[index]!,
      terrain(...features),
    );

  it.each([
    ['pavement', paved, 5],
    ['a dirt road', at(2, { type: TerrainType.Road, level: 3 }), 7],
    ['light woods', at(2, { type: TerrainType.LightWoods, level: 1 }), 9],
    ['rough ground', at(2, { type: TerrainType.Rough, level: 1 }), 8],
    [
      'ice over water',
      at(
        2,
        { type: TerrainType.Water, level: 1 },
        { type: TerrainType.Ice, level: 1 },
      ),
      6,
    ],
    // It counts the hex it is over and the 7 after it, not the last.
    [
      'woods where it stops',
      at(7, { type: TerrainType.HeavyWoods, level: 1 }),
      5,
    ],
  ] as const)('counts %s', (_name, grid, expected) => {
    expect(target(flier, grid)).toBe(expected);
  });

  it('counts each kind of terrain once, and half of it straight down', () => {
    const woods = { type: TerrainType.LightWoods, level: 1 };
    const [first, second] = landingStrip(flier, 'runway');
    const two = setTerrain(
      setTerrain(paved, first!, terrain(woods)),
      second!,
      terrain(woods),
    );
    expect(target(flier, two)).toBe(9);
    expect(target(vstol, flat, 'vertical')).toBe(6);
    expect(
      target(
        vstol,
        setTerrain(
          flat,
          vstol.position,
          terrain({ type: TerrainType.Rough, level: 1 }),
        ),
        'vertical',
      ),
    ).toBe(7);
  });
});

describe('the room it needs', () => {
  const strip = landingStrip(flier, 'runway');

  it('is 8 hexes, or 5 with gear for short runways', () => {
    expect(strip).toHaveLength(8);
    expect(landingStrip(vstol, 'runway')).toHaveLength(5);
    expect(landingStrip(vstol, 'vertical')).toEqual([vstol.position]);
    const stol = adapted(
      'aerospace/Chariot High-Speed Medevac',
      GameSide.Player,
      'stol',
    ).aerospaceInit;
    expect(stol).toMatchObject({ stol: true });
  });

  it.each([
    [
      'a building',
      setTerrain(
        flat,
        strip[3]!,
        terrain({
          type: TerrainType.Building,
          level: 1,
          constructionFactor: 15,
        }),
      ),
      3,
    ],
    [
      'water where it stops',
      setTerrain(
        flat,
        strip[7]!,
        terrain({ type: TerrainType.Water, level: 1 }),
      ),
      7,
    ],
  ] as const)('stops at %s', (_name, grid, index) => {
    const plan = planLanding(log, flier, 'runway', grid);
    expect(plan).toMatchObject({ ok: false, obstacle: { hex: strip[index] } });
    expect(plan.ok ? '' : plan.reason).toMatch(`at hex ${index + 1} `);
  });

  it('stops at another level and at the edge of the map', () => {
    const { q, r } = strip[4]!;
    const hexes = new Map(flat.hexes);
    hexes.set(`${q},${r}`, { ...hexes.get(`${q},${r}`)!, elevation: 1 });
    expect(target(flier, { ...flat, hexes })).toMatch(/hex 5 .*level/);
    const away = ((flier.facing + 3) % 6) as typeof flier.facing;
    expect(target({ ...flier, facing: away })).toMatch(/the map ends/);
  });

  it('stops at a unit on the ground, but tells of no hidden one', () => {
    const foe = { ...log.currentState.units.foe!, position: strip[2]! };
    const blocked = withUnit(log, foe);
    const inFog = (features: readonly ITerrainFeature[]) => {
      const [opening, ...rest] = blocked.events;
      const created = opening!.payload as IGameCreatedPayload;
      const payload = {
        ...created,
        config: { ...created.config, fogOfWar: true },
        hexTerrain: strip
          .slice(0, 2)
          .map((coordinate) => ({ coordinate, elevation: 0, features })),
      };
      const events = [{ ...opening!, payload }, ...rest] as IGameEvent[];
      return planLanding({ ...blocked, events }, flier, 'runway', flat);
    };
    const seen = { obstacle: { hex: strip[2] } };
    expect(planLanding(blocked, flier, 'runway', flat)).toMatchObject(seen);
    expect(inFog([])).toMatchObject(seen);
    expect(inFog([{ type: TerrainType.HeavyWoods, level: 3 }]).ok).toBe(true);
  });

  it.each([
    ['too high', having(flier, { altitude: 4 }), /altitude 1 and is at 4/],
    ['shut down', { ...flier, shutdown: true }, /shut down/],
    ['out of control', having(flier, { outOfControl: true }), /out of control/],
    ['a spheroid', having(flier, { spheroid: true }), /cannot land yet/],
    [
      'on the ground',
      having(flier, { altitude: 0, airborneState: 'grounded' }),
      /over the/,
    ],
  ] as const)('is not asked for %s', (_name, unit, expected) => {
    expect(target(unit)).toMatch(expected);
  });

  it('is its own hex straight down, with VSTOL gear and off the water', () => {
    expect(target(flier, flat, 'vertical')).toMatch(/VSTOL/);
    const water = terrain({ type: TerrainType.Water, level: 1 });
    expect(
      target(vstol, setTerrain(flat, vstol.position, water), 'vertical'),
    ).toMatch(/water/);
  });
});

it.each([
  ['passes', [3, 4], 0],
  ['misses by 3', [2, 2], 30],
] as const)('lands and stays down when the roll %s', (_name, dice, damage) => {
  const session = lowBattle(STUKA, dice);
  session.fly('flier', LAND);
  const done = session.getSession();
  const unit = done.currentState.units.flier!;
  expect(unit.position).toEqual(landingStrip(flier, 'runway').at(-1));
  expect(aeroState(unit)).toMatchObject({
    altitude: 0,
    currentVelocity: 0,
    airborneState: 'grounded',
    cameDown: true,
  });
  const move = done.events.findLast(
    ({ type }) => type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload;
  expect(move).toMatchObject({ landing: { kind: 'runway' }, hexesMoved: 0 });
  const hits = done.events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => (payload as IDamageAppliedPayload).unitId);
  expect(hits).toHaveLength(damage / 10);
  // Its move is over.
  session.fly('flier', { ...LAND, landing: undefined, takeOff: 'vertical' });
  expect(session.getSession().events).toHaveLength(done.events.length);
  expect(
    hydrateGameSessionFromEvents(done.id, done.events).currentState,
  ).toEqual(done.currentState);
});

it('breaks its landing gear on rough ground', () => {
  const rough = setTerrain(
    flat,
    landingStrip(flier, 'runway')[0]!,
    terrain({ type: TerrainType.Rough, level: 1 }),
  );
  expect(planLanding(log, flier, 'runway', rough)).toMatchObject({
    gearHit: true,
  });
});

describe('a crash', () => {
  /** The battle after the VSTOL aircraft came down at altitude 0. */
  const crash = (grid: IHexGrid, die = 3) => {
    const down = having(vstol, { altitude: 0 });
    const { currentState, events } = appendAircraftCrash(
      withUnit(vstolLog, down),
      'flier',
      { d6Roller: () => die, grid },
    );
    return {
      state: aeroState(currentState.units.flier),
      payload: events.find(({ type }) => type === GameEventType.AircraftCrashed)
        ?.payload as IAircraftCrashedPayload,
    };
  };

  it('tries the same landing, straight down with VSTOL gear', () => {
    expect(crash(flat).payload).toMatchObject({
      position: vstol.position,
      landing: { targetNumber: 6, roll: 6, passed: true },
      damage: 0,
    });
  });

  it('is lost in water, not on ice over it', () => {
    const water = { type: TerrainType.Water, level: 1 };
    const ice = { type: TerrainType.Ice, level: 1 };
    const on = (...features: ITerrainFeature[]) =>
      crash(setTerrain(flat, vstol.position, terrain(...features))).payload;
    expect(on(water).lost).toBe('water');
    expect(on(water, ice).lost).toBeUndefined();
  });

  it('breaks its gear on rough ground before the roll', () => {
    const rough = terrain({ type: TerrainType.Rough, level: 1 });
    const { payload, state } = crash(
      setTerrain(flat, vstol.position, rough),
      6,
    );
    expect(payload).toMatchObject({
      gearHit: true,
      landing: { targetNumber: 12 },
    });
    expect(state?.gearHit).toBe(true);
  });
});
