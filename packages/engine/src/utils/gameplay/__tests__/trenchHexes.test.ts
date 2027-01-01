/**
 * A trench shares its hex with any other terrain, as MegaMek's fortified hex
 * does, and changes nothing but the cover of infantry (48fcb2f64,
 * units/Terrains.java FORTIFIED): every other rule reads the hex as before.
 */
import type { MovementTravelMode } from '@/types/gameplay';

import { makeGrid } from '@/engine/__tests__/attackSessionFixtures';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';

import type { IMovementCostContext } from '../movement/costContext';

import { standingBuildingOf } from '../buildingShelter';
import { getGridTerrainHeatEffect } from '../heat';
import { isIgnitable } from '../hexFire';
import { calculateLOS } from '../lineOfSight';
import { getMovementStepCostBreakdown } from '../movement/calculations';
import {
  terrainPilotingModifier,
  vehicleTerrainModifier,
} from '../movement/terrainFeatureQueries';
import { getHexCoverInfo, terrainTagOffersCover } from '../terrainCover';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '../terrainEncoding';
import {
  getHexMovementCostFromTerrainTag,
  getPrimaryTerrainFeatureFromTerrainTag,
} from '../terrainMovementCost';
import { standingWaterDepth } from '../waterDepth';

const TRENCH: ITerrainFeature = { type: TerrainType.Trench, level: 1 };
const HERE = { q: 0, r: 0 };
const BESIDE = { q: 0, r: 1 };
const FAR = { q: 0, r: -2 };

const MODES: readonly MovementTravelMode[] = [
  'walk',
  'run',
  'jump',
  'tracked',
  'wheeled',
  'hover',
  'vtol',
  'naval',
  'submarine',
  'umu',
  'wige',
];

/** A 'Mech, a platoon on foot, a mechanized one and three vehicles. */
const MOVERS: readonly IMovementCostContext[] = [
  {},
  { movementTerrainProfile: 'infantry' },
  { pavementRoadBonusProfile: 'tacops_infantry' },
  { vehicleTerrain: { motive: 'tracked' } },
  { vehicleTerrain: { motive: 'wheeled' } },
  { vehicleTerrain: { motive: 'hover' } },
];

/** What every rule but infantry cover says of a hex with these features. */
function reading(features: readonly ITerrainFeature[]) {
  const terrain = terrainStringFromFeatures(features);
  const grid = makeGrid(4, [{ coord: HERE, terrain }]);
  const read = terrainFeaturesFromString(terrain);
  return {
    main: getPrimaryTerrainFeatureFromTerrainTag(terrain),
    movement: MODES.flatMap((mode) =>
      MOVERS.map((mover) =>
        getMovementStepCostBreakdown(grid, HERE, mode, BESIDE, mover),
      ),
    ),
    plannedCost: getHexMovementCostFromTerrainTag(grid.hexes.get('0,0')),
    sight: [
      calculateLOS(BESIDE, FAR, grid),
      calculateLOS(BESIDE, HERE, grid),
      calculateLOS(HERE, FAR, grid),
    ],
    cover: getHexCoverInfo(grid.hexes.get('0,0')),
    offersCover: terrainTagOffersCover(terrain),
    building: standingBuildingOf(terrain),
    depth: standingWaterDepth(terrain),
    heat: getGridTerrainHeatEffect(grid, HERE),
    burns: isIgnitable(read),
    piloting: terrainPilotingModifier(read, []),
    driving: [true, false].map((floats) =>
      vehicleTerrainModifier(read, floats, []),
    ),
  };
}

const grounds: [string, readonly ITerrainFeature[]][] = [
  ...Object.values(TerrainType)
    .filter((type) => type !== TerrainType.Trench)
    .flatMap((type) =>
      [1, 2].map((level): [string, readonly ITerrainFeature[]] => [
        `${type} ${level}`,
        [
          {
            type,
            level,
            ...(type === TerrainType.Building && { constructionFactor: 40 }),
          },
        ],
      ]),
    ),
  [
    'a bridge over water',
    [
      { type: TerrainType.Water, level: 2 },
      { type: TerrainType.Bridge, level: 1, constructionFactor: 30 },
    ],
  ],
  [
    'a road through woods',
    [
      { type: TerrainType.Road, level: 1 },
      { type: TerrainType.LightWoods, level: 1 },
    ],
  ],
];

it.each(grounds)('leaves every other rule as it is on %s', (_name, ground) => {
  const plain = reading(ground);
  expect(reading([...ground, TRENCH])).toEqual(plain);
  expect(reading([TRENCH, ...ground])).toEqual(plain);
});

it('sees a difference when the ground does differ', () => {
  const rough = reading([{ type: TerrainType.Rough, level: 1 }]);
  expect(reading([{ type: TerrainType.HeavyWoods, level: 1 }])).not.toEqual(
    rough,
  );
});
