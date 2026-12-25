/** A skid or sideslip into a building (MegaMek 48fcb2f64
 * TWGameManager.java:5253-5335, AirborneVehicleCrashHandler.java:192-243). */
import {
  Facing,
  GameEventType,
  type IGameEvent,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { slideUnit } from '@/utils/gameplay/gameSessionVehicleSlide';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import { catalogBattle } from './catalogBattle';

/** 60 tons. */
const TANK = 'vehicles/Manticore Heavy Tank';
/** 35 tons. */
const HOVER = 'vehicles/Saracen Medium Hover Tank';
const VTOL = 'vehicles/Red Kite Attack VTOL';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).map((e) => e.payload as T);

interface IScene {
  readonly unit?: string;
  readonly mode?: 'tracked' | 'hover' | 'vtol' | 'walk';
  readonly altitude?: number;
  /** The building one hex ahead. */
  readonly cf: number;
  readonly level?: number;
  /** How far the hex it slides from lies above the building's. */
  readonly ledge?: number;
  /** Who is in the hex one or `targetAt` hexes ahead. */
  readonly target?: string;
  readonly targetAt?: number;
  readonly distance?: number;
  /** Fours after them. */
  readonly dice?: readonly number[];
}

/** Slide north after four hexes of moving. */
function slide({
  unit = TANK,
  mode = 'tracked',
  altitude = 0,
  cf,
  level = 2,
  ledge = 0,
  target = ATLAS,
  targetAt = 9,
  distance = 4,
  dice = [],
}: IScene) {
  const { session: battle } = catalogBattle(unit, targetAt, target);
  const before = battle.getSession();
  const start = before.currentState.units.attacker!.position;
  const ahead = hexNeighbor(start, Facing.North);
  const { hexes, ...board } = battle.getGrid();
  const grid: IHexGrid = {
    ...board,
    hexes: new Map(hexes)
      .set(coordToKey(ahead), {
        ...hexes.get(coordToKey(ahead))!,
        terrain: terrainStringFromFeatures([
          { type: TerrainType.Building, level, constructionFactor: cf },
        ]),
      })
      .set(coordToKey(start), {
        ...hexes.get(coordToKey(start))!,
        elevation: ledge,
      }),
  };
  const queue = [...dice];
  const { session } = slideUnit(
    before,
    { unitId: 'attacker', grid, d6Roller: () => queue.shift() ?? 4 },
    {
      cause: altitude > 0 ? 'sideslip' : 'skid',
      start,
      direction: Facing.North,
      distance,
      hexesBefore: 4,
      walked: { path: [start], hexesMoved: 4, facing: Facing.North },
      mode,
      isMek: mode === 'walk',
      altitude,
    },
  );
  const events = session.events.slice(before.events.length);
  return { session, events, start, ahead };
}

const harm = (events: readonly IGameEvent[], id: string) =>
  of<{ unitId: string; damage: number }>(events, GameEventType.DamageApplied)
    .filter(({ unitId }) => unitId === id)
    .map(({ damage }) => damage);

/** What each blow left of the building. */
const factors = (events: readonly IGameEvent[]) =>
  of<{ terrain: string }>(events, GameEventType.TerrainChanged).map(
    ({ terrain }) =>
      terrainFeaturesFromString(terrain).find(
        ({ type }) => type === TerrainType.Building,
      )?.constructionFactor ?? 0,
  );

const at = (session: IGameSession, id = 'attacker'): IHexCoordinate =>
  session.currentState.units[id]!.position;

const troopers = (session: IGameSession) => {
  const combat = session.currentState.units.target!.combatState;
  return combat?.kind === 'platoon' ? combat.state.survivingTroopers : -1;
};

const expectReplay = ({ id, events, currentState }: IGameSession) =>
  expect(deriveState(id, events).units).toEqual(currentState.units);

describe('a slide into a building', () => {
  it('goes through the wall and stops inside while the building stands', () => {
    const { session, events, ahead } = slide({ cf: 40 });
    expect(at(session)).toEqual(ahead);
    // Its charge after four hexes, 60 / 10 x 3; its own weight / 10 back.
    expect(factors(events)).toEqual([22]);
    expect(harm(events, 'attacker')).toEqual([6]);
    expectReplay(session);
  });

  it('brings a weak building down on itself and slides on', () => {
    const { session, events, ahead } = slide({ cf: 15 });
    expect(factors(events)).toEqual([0]);
    // The wall, then 15 of factor on two floors.
    expect(harm(events, 'attacker')).toEqual([6, 3]);
    expect(at(session)).not.toEqual(ahead);
    expectReplay(session);
  });

  it('harms the infantry inside', () => {
    const scene = { target: PLATOON, targetAt: 1 };
    const whole = troopers(slide({ ...scene, cf: 40, distance: 0 }).session);
    const { session } = slide({ ...scene, cf: 40 });
    expect(troopers(session)).toBeLessThan(whole);
    expect(troopers(session)).toBeGreaterThan(0);
    // Under the building, three times 15 x 2 / 10.
    const { session: fallen } = slide({ ...scene, cf: 15 });
    expect(troopers(fallen)).toBeLessThan(troopers(session));
    expectReplay(session);
  });

  it('runs over the infantry inside with a fifth of its weight', () => {
    const scene = { target: PLATOON, targetAt: 1, cf: 150 };
    const whole = troopers(slide({ ...scene, distance: 0 }).session);
    // A hardened building lets none of the wall's damage through.
    const { session } = slide(scene);
    expect(troopers(session)).toBe(whole - 12);
    expectReplay(session);
  });

  it('spares the building its charge when it hits a unit inside', () => {
    // It has moved already, so it cannot get away; the charge rolls 12.
    const { session, events, ahead } = slide({
      cf: 40,
      level: 3,
      targetAt: 1,
      dice: [6, 6],
    });
    expect(at(session)).toEqual(ahead);
    // 18 in groups of 5, 5, 5 and 3; the building takes 4 of each.
    expect(harm(events, 'target')).toEqual([1, 1, 1]);
    expect(factors(events)).toEqual([25]);
    // Ten for the weight of an Atlas, nothing for the wall.
    expect(harm(events, 'attacker')).toEqual([5, 5]);
    expectReplay(session);
  });

  it('is struck by a hovercraft too', () => {
    const { events } = slide({ unit: HOVER, mode: 'hover', cf: 40 });
    expect(factors(events)).toEqual([29]);
    expect(harm(events, 'attacker')).toEqual([4]);
  });

  it("is struck by a 'Mech, which takes no skid damage for that hex", () => {
    const { session, events, ahead } = slide({
      unit: ATLAS,
      mode: 'walk',
      cf: 90,
    });
    expect(at(session)).toEqual(ahead);
    expect(factors(events)).toEqual([60]);
    expect(harm(events, 'attacker')).toEqual([10]);
  });

  it('is slid over when the roof is no higher than the unit and bears it', () => {
    const { session, events, ahead } = slide({ cf: 60, ledge: 2, distance: 1 });
    expect(at(session)).toEqual(ahead);
    expect(factors(events)).toEqual([]);
    expect(harm(events, 'attacker')).toEqual([]);
  });

  it('gives way under a vehicle that slides onto a weak roof', () => {
    const { session, events, ahead } = slide({ cf: 59, ledge: 2 });
    expect(at(session)).toEqual(ahead);
    expect(factors(events)).toEqual([0]);
    // The roof counts as the top floor: a tenth of 59, rounded up, in fives.
    // Then two levels down: 6 points for 60 tons, three times.
    expect(harm(events, 'attacker')).toEqual([5, 1, 5, 5, 5, 3]);
    expectReplay(session);
  });

  it('costs a vehicle no fall of a single level (TWGameManager.java:24980)', () => {
    const { events } = slide({ cf: 59, level: 1, ledge: 1 });
    expect(factors(events)).toEqual([0]);
    expect(harm(events, 'attacker')).toEqual([5, 1]);
  });

  it("gives way under a sliding 'Mech, which falls with it", () => {
    const { session, events, ahead } = slide({
      unit: ATLAS,
      mode: 'walk',
      cf: 99,
      ledge: 2,
    });
    expect(at(session)).toEqual(ahead);
    expect(factors(events)).toEqual([0]);
    // Two levels down: 10 points for 100 tons, three times.
    expect(
      of<{ fallDamage: number }>(events, GameEventType.UnitFell),
    ).toMatchObject([{ fallDamage: 30 }]);
    expectReplay(session);
  });

  it('comes down on whoever is inside', () => {
    const { events } = slide({
      cf: 59,
      ledge: 2,
      target: PLATOON,
      targetAt: 1,
    });
    expect(of(events, GameEventType.UnitDestroyed)).toMatchObject([
      { unitId: 'target' },
    ]);
  });

  it('stops a flyer, which strikes it and crashes in front of it', () => {
    const { session, events, start } = slide({
      unit: VTOL,
      mode: 'vtol',
      altitude: 1,
      cf: 40,
    });
    expect(at(session)).toEqual(start);
    expect(factors(events)).toHaveLength(1);
    expect(factors(events)[0]).toBeLessThan(40);
    expect(of(events, GameEventType.VTOLCrashCheck)).toMatchObject([
      { result: 'crashed' },
    ]);
    expectReplay(session);
  });
});
