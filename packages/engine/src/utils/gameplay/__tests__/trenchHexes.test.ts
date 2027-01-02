/**
 * A trench shares its hex with any other terrain, as MegaMek's fortified hex
 * does, and changes nothing but the cover of infantry (48fcb2f64,
 * units/Terrains.java FORTIFIED): every other rule reads the hex as before.
 * The mark of a rampart changes no rule at all: see `rampartHexes.test.ts`.
 */
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';

import { grounds, reading } from './terrainReading.test-helpers';

const TRENCH: ITerrainFeature = { type: TerrainType.Trench, level: 1 };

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
