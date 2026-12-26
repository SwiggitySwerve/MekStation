import type {
  IEnvironmentalConditions,
  IGameState,
  ITerrainFeature,
} from '@/types/gameplay';

import { runnerCombatLog } from '@/simulation/runner/phases/runnerUnitFall';
import { GamePhase, TerrainType } from '@/types/gameplay';

import { createTerrainChangedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { getGridTerrainHeatEffect } from '../heat';
import {
  ALWAYS_LIGHTS,
  endTurnFires,
  ignitionModifier,
  ignitionNumber,
  rollIgnition,
} from '../hexFire';
import { START_FIRES } from '../hexFireId';
import {
  createGridFromHexTerrain,
  effectiveSessionGrid,
  terrainFeaturesAt,
} from '../sessionTerrain';
import { terrainStringFromFeatures } from '../terrainEncoding';

const { LightWoods, HeavyWoods, Building, Fire, Smoke, Snow, Rough } =
  TerrainType;
const at = (q: number, r: number, ...features: ITerrainFeature[]) => ({
  coordinate: { q, r },
  elevation: 0,
  features,
});
const woods: ITerrainFeature = { type: LightWoods, level: 1 };
const fire: ITerrainFeature = { type: Fire, level: 1 };
const building = (constructionFactor: number): ITerrainFeature => ({
  type: Building,
  level: 1,
  constructionFactor,
});

const calmWeather = {
  wind: 'none',
  precipitation: 'none',
  atmosphere: 'standard',
} as IEnvironmentalConditions;

/** The log and board of a battle whose shots took a building from `was` to `now`. */
function damagedBuilding(was: number, now: number) {
  const grid = createGridFromHexTerrain(4, [
    at(0, 0, woods, fire),
    at(0, -1, building(was)),
  ]);
  const state = {
    turn: 3,
    phase: GamePhase.End,
    units: {},
  } as unknown as IGameState;
  const start = runnerCombatLog(state, {
    events: [],
    gameId: 'g',
    grid,
    optionalRules: [START_FIRES],
    environmentalConditions: calmWeather,
  });
  const log = appendEvent(
    start,
    createTerrainChangedEvent('g', 0, 3, GamePhase.WeaponAttack, {
      hex: { q: 0, r: -1 },
      previousTerrain: terrainStringFromFeatures([building(was)]),
      terrain: terrainStringFromFeatures([building(now)]),
      reason: 'weapons_fire',
    }),
  );
  return { log, grid };
}

/** End a turn on `tiles`; every die of `dice` must be used. */
function endTurn(
  tiles: ReturnType<typeof at>[],
  dice: number[],
  options: { wind?: IEnvironmentalConditions['wind']; rules?: string[] } = {},
) {
  const grid = createGridFromHexTerrain(4, tiles);
  const state = {
    turn: 3,
    phase: GamePhase.End,
    units: {},
  } as unknown as IGameState;
  const log = runnerCombatLog(state, {
    events: [],
    gameId: 'g',
    grid,
    optionalRules: options.rules ?? [START_FIRES],
    environmentalConditions: {
      wind: options.wind ?? 'none',
      precipitation: 'none',
      atmosphere: 'standard',
    } as IEnvironmentalConditions,
  });
  const queue = [...dice];
  const d6 = () => {
    const die = queue.shift();
    if (die === undefined) throw new Error('Unexpected die');
    return die;
  };
  const after = endTurnFires(log, d6, grid);
  expect(queue).toEqual([]);
  const board = effectiveSessionGrid(after, grid);
  return {
    after,
    types: (q: number, r: number) =>
      terrainFeaturesAt(board, { q, r }).map(({ type }) => type),
    features: (q: number, r: number) => terrainFeaturesAt(board, { q, r }),
  };
}

describe('a damaged building', () => {
  it('lights as the class it was built as (Hex.java:688)', () => {
    const needed = (was: number, now: number) => {
      const { log, grid } = damagedBuilding(was, now);
      return rollIgnition(log, { q: 0, r: -1 }, 7, () => 1, grid)?.needed;
    };
    expect(needed(15, 5)).toBe(5);
    expect(needed(40, 10)).toBe(6);
    expect(needed(120, 10)).toBe(8);
  });

  it('still makes heavy smoke when it was built heavy', () => {
    const smoke = (was: number) => {
      const { log, grid } = damagedBuilding(was, 10);
      const board = effectiveSessionGrid(
        endTurnFires(log, () => 1, grid),
        grid,
      );
      return terrainFeaturesAt(board, { q: 0, r: -1 }).find(
        ({ type }) => type === Smoke,
      )?.level;
    };
    expect(smoke(120)).toBe(2);
    expect(smoke(40)).toBe(1);
  });
});

describe('what lights a hex', () => {
  // WeaponType.java:898-917
  it('gives each weapon its number', () => {
    expect(ignitionNumber('a', 'Flamer')).toBe(4);
    expect(ignitionNumber('a', 'Medium Laser')).toBe(7);
    expect(ignitionNumber('a', 'Small Pulse Laser')).toBe(7);
    expect(ignitionNumber('a', 'Autocannon/10')).toBe(9);
    expect(ignitionNumber('a', 'Plasma Rifle')).toBe(ALWAYS_LIGHTS);
    for (const name of ['Small Laser', 'Gauss Rifle', 'TAG', 'SRM 2'])
      expect(ignitionNumber('a', name)).toBeUndefined();
    expect(ignitionNumber('a', 'SRM 2', true)).toBe(ALWAYS_LIGHTS);
  });

  it('counts the building, the snow and the weather', () => {
    const calm = undefined;
    expect(ignitionModifier([woods], calm)).toBe(0);
    expect(ignitionModifier([building(15)], calm)).toBe(-2);
    expect(ignitionModifier([building(120)], calm)).toBe(1);
    expect(ignitionModifier([woods, { type: Snow, level: 2 }], calm)).toBe(2);
    expect(ignitionModifier([{ type: Rough, level: 1 }], calm)).toBeUndefined();
    const weather = {
      wind: 'strong',
      precipitation: 'light_rain',
      atmosphere: 'thin',
    } as IEnvironmentalConditions;
    expect(ignitionModifier([woods], weather)).toBe(5);
    expect(
      ignitionModifier([woods], { ...weather, atmosphere: 'trace' }),
    ).toBeUndefined();
  });
});

describe('the end of a turn with a fire', () => {
  it('rolls nothing without the rule', () => {
    const { after } = endTurn([at(0, 0, woods, fire)], [], { rules: [] });
    expect(after.events).toEqual([]);
  });

  it('spreads downwind on 9 and to the sides on 11', () => {
    // Wind north; downwind 9 lights, northeast 10 does not.
    const { types, after } = endTurn(
      [
        at(0, 0, woods, fire),
        at(0, -1, { type: HeavyWoods, level: 1 }),
        at(1, -1, woods),
      ],
      [1, 5, 4, 5, 5],
    );
    expect(types(0, -1)).toEqual([HeavyWoods, Fire, Smoke]);
    expect(types(1, -1)).toEqual([LightWoods, Smoke]);
    expect(after.currentState.windDirection).toBe(0);
  });

  it('jumps a hex that does not burn on 12', () => {
    const tiles = [at(0, 0, woods, fire), at(0, -2, woods)];
    expect(endTurn(tiles, [1, 5, 6]).types(0, -2)).toEqual([LightWoods]);
    expect(endTurn(tiles, [1, 6, 6]).types(0, -2)).toEqual([LightWoods, Fire]);
  });

  it('lets a fire lit this turn smoke but neither spread nor heat yet', () => {
    const lit = at(0, 0, woods, { ...fire, justLit: true });
    const fresh = createGridFromHexTerrain(4, [lit]);
    expect(getGridTerrainHeatEffect(fresh, { q: 0, r: 0 })).toBe(0);
    const { types, features } = endTurn([lit, at(0, -1, woods)], [1]);
    expect(types(0, -1)).toEqual([LightWoods, Smoke]);
    expect(features(0, 0)).toEqual([woods, fire]);
    const burning = createGridFromHexTerrain(4, [at(0, 0, woods, fire)]);
    expect(getGridTerrainHeatEffect(burning, { q: 0, r: 0 })).toBe(5);
  });

  it('burns 2 points off a building and goes out over its rubble', () => {
    expect(endTurn([at(0, 0, building(12), fire)], [1]).features(0, 0)).toEqual(
      [building(10), fire],
    );
    expect(endTurn([at(0, 0, building(2), fire)], [1]).types(0, 0)).toEqual([
      TerrainType.Rubble,
    ]);
  });

  it('ends the smoke of a shell with its last turn, without Starting Fires', () => {
    const shell = (id: string, untilTurn: number, level = 2) =>
      ({
        type: Smoke,
        level,
        smokeClouds: [{ id, level, untilTurn }],
      }) satisfies ITerrainFeature;
    const rules: string[] = [];
    // The turn is 3: a cloud made now rolls nothing.
    const fresh = shell('3:7:0,0', 6);
    expect(endTurn([at(0, 0, fresh)], [], { rules }).features(0, 0)).toEqual([
      fresh,
    ]);
    const thins = endTurn([at(0, 0, shell('1:7:0,0', 4))], [1, 6, 5], {
      rules,
    });
    expect(thins.features(0, 0)).toEqual([shell('1:7:0,0', 4, 1)]);
    const over = endTurn([at(0, 0, shell('0:7:0,0', 3))], [1], { rules });
    expect(over.types(0, 0)).toEqual([TerrainType.Clear]);
    // A fire of the map itself does nothing without the rule.
    expect(
      endTurn([at(0, 0, woods, fire)], [], { rules }).after.events,
    ).toEqual([]);
  });

  it('drifts smoke with the wind and thins it out', () => {
    const smoke = (level: number): ITerrainFeature => ({
      type: Smoke,
      level,
      smokeClouds: [{ id: 'c', level }],
    });
    const calm = endTurn([at(0, 0, smoke(2))], [1, 6, 5]);
    expect(calm.features(0, 0)).toEqual([smoke(1)]);
    const gale = endTurn([at(0, 0, smoke(2))], [1, 1, 1], { wind: 'moderate' });
    expect(gale.types(0, 0)).toEqual([TerrainType.Clear]);
    expect(gale.features(0, -1)).toEqual([
      { type: TerrainType.Clear, level: 0 },
      smoke(2),
    ]);
    expect(endTurn([at(0, 0, smoke(1))], [1, 6, 6]).types(0, 0)).toEqual([
      TerrainType.Clear,
    ]);
  });
});
