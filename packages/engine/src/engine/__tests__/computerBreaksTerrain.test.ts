/** A wall or ice a computer unit breaks is broken on the battle's own map. */
import { describe, expect, it } from '@jest/globals';

import type { IGameSession, IHexGrid } from '@/types/gameplay';

import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import {
  Facing,
  GameEventType,
  type ITerrainFeature,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { runMovementPhase } from '../GameEngine.phases';
import {
  battle,
  MOVER,
  playLiveTurn,
  type Profiles,
  profiles,
} from './computerTurnFixtures';

const FROM = { q: 0, r: 4 };
const ON_THE_WAY = { q: 0, r: 5 };
const TO = { q: 0, r: 6 };

/** Every die shows 6: a walk over ice breaks it, a wall's roll passes. */
const d6Roller = () => 6;

/** The computer, set on walking two hexes ahead. */
function walkingOn(): Profiles {
  const by = profiles(1);
  Object.assign(by.botPlayer, {
    playMovementPhase: ({ unitId }: { unitId: string }) =>
      unitId === MOVER
        ? {
            type: GameEventType.MovementDeclared,
            payload: {
              unitId,
              from: FROM,
              to: TO,
              facing: Facing.South,
              movementType: MovementType.Walk,
              mpUsed: 4,
              heatGenerated: 1,
            },
          }
        : null,
  });
  return by;
}

type Play = (session: IGameSession, by: Profiles, grid: IHexGrid) => unknown;

const PATHS: Record<string, Play> = {
  'a live battle': (session, by, grid) => {
    playLiveTurn(session, { ...by, d6Roller }, grid);
  },
  'auto-resolve': (session, by, grid) =>
    runMovementPhase(
      session,
      grid,
      by.botPlayer,
      by.weaponsByUnit,
      by.movementByUnit,
      by.gunneryByUnit,
      d6Roller,
    ),
  'the simulator': ({ id, currentState }, by, grid) =>
    runMovementUnitTurn({
      currentState,
      unitId: MOVER,
      botPlayer: by.botPlayer,
      grid,
      events: [],
      gameId: id,
      weaponsByUnit: by.weaponsByUnit,
      movementCapabilitiesByUnit: by.movementByUnit,
      d6Roller,
    }),
};

describe.each(Object.entries(PATHS))('a computer unit in %s', (_, play) => {
  /** What is left of `features` once the unit has gone through them. */
  function left(...features: readonly ITerrainFeature[]) {
    const grid = createHexGrid({ radius: 14 });
    const key = coordToKey(ON_THE_WAY);
    grid.hexes.set(key, {
      ...grid.hexes.get(key)!,
      terrain: JSON.stringify(features),
    });
    play(battle({ q: 0, r: -8 }), walkingOn(), grid);
    return terrainFeaturesFromString(grid.hexes.get(key)!.terrain);
  }

  it('leaves the wall it broke weaker for whoever comes next', () => {
    const [house] = left({
      type: TerrainType.Building,
      level: 2,
      constructionFactor: 40,
    });
    expect(house?.constructionFactor).toBeLessThan(40);
  });

  it('leaves open water where it broke the ice', () => {
    const features = left(
      { type: TerrainType.Water, level: 1 },
      { type: TerrainType.Ice, level: 1 },
    );
    expect(features.map(({ type }) => type)).toEqual([TerrainType.Water]);
  });
});
