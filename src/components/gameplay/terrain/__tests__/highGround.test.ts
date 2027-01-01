/** The colour of ground by its level, on the tabletop and on the flat map. */
import { type IHexTerrain, TerrainType } from '@/types/gameplay';

import {
  mixTabletopColor,
  tabletopChannels,
} from '../../tabletop/tabletopColor';
import {
  reliefGroundFor,
  surfaceKindFor,
  tabletopSurfaceFor,
} from '../../tabletop/TabletopTile.surface';
import { reliefFor } from '../TerrainCartography.model';

const GROUND = {
  grass: undefined,
  rough: TerrainType.Rough,
  sand: TerrainType.Sand,
  snow: TerrainType.Snow,
  woods: TerrainType.LightWoods,
  pavement: TerrainType.Pavement,
  ice: TerrainType.Ice,
  water: TerrainType.Water,
  deep: TerrainType.Water,
} as const;
type Ground = keyof typeof GROUND;
const GROUNDS = Object.keys(GROUND) as Ground[];

const featuresOf = (ground: Ground): IHexTerrain['features'] => {
  const type = GROUND[ground];
  return type ? [{ type, level: ground === 'deep' ? 2 : 1 }] : [];
};
const tabletop = (ground: Ground, elevation: number, q = 0): string => {
  const coordinate = { q, r: 0 };
  const features = featuresOf(ground);
  return tabletopSurfaceFor(coordinate, { coordinate, elevation, features })
    .fill;
};
/** The flat map lays the relief over the finished ground. */
const flat = (ground: Ground, elevation: number): string => {
  const { fill, kind } = surfaceKindFor(featuresOf(ground));
  const wash = reliefFor(elevation, reliefGroundFor(kind))!;
  return mixTabletopColor(fill, wash.fill, wash.opacity);
};
const apart = (a: string, b: string): number => {
  const other = tabletopChannels(b);
  return Math.hypot(...tabletopChannels(a).map((c, i) => c - other[i]));
};

const LOW = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
const HIGH = Array.from({ length: 15 }, (_, i) => i + 5);

describe('ground up to level 5', () => {
  it.each([
    [
      'grass',
      '#445546 #495948 #576950 #657959 #748861 #82976a #94a47b #a5b28c #b7bf9b #c9cdac #d7d8ba',
    ],
    [
      'rough',
      '#53554b #595a4e #6c6a58 #7f7963 #92896d #a49877 #b1a586 #beb395 #cbc0a3 #d8cdb2 #e2d8be',
    ],
    [
      'sand',
      '#655f4c #6c644f #847759 #9b8a63 #b49c6e #ccaf78 #d3b987 #dac395 #e1cda3 #e8d7b2 #eedfbe',
    ],
    [
      'snow',
      '#68747c #6f7b83 #88959b #a0adb4 #bac7ce #d3e0e7 #d9e3e6 #dfe6e4 #e5e9e3 #ebece1 #f0eee0',
    ],
  ] as const)('keeps the exact colours of %s', (ground, colours) => {
    expect(LOW.map((level) => tabletop(ground, level)).join(' ')).toBe(colours);
  });

  it('keeps the exact wash of the flat map', () => {
    const wash = (level: number) => {
      const { fill, opacity } = reliefFor(level) ?? { fill: '', opacity: 0 };
      return `${fill} ${opacity.toFixed(2)}`;
    };
    expect([-5, -4, -1, 0, 1, 2, 3, 4, 5].map(wash)).toEqual([
      '#17232b 0.30',
      '#17232b 0.28',
      '#17232b 0.07',
      ' 0.00',
      '#fff6df 0.05',
      '#fff6df 0.10',
      '#fff6df 0.15',
      '#fff6df 0.20',
      '#fff6df 0.24',
    ]);
  });
});

describe('ground above level 5', () => {
  it.each(GROUNDS)('sets every terrace of %s off from the next', (ground) => {
    // Seven tones are drawn per level, the same seven on every level.
    const tones = [0, 1, 2, 3, 4, 5, 6];
    for (const level of HIGH) {
      const nearest = Math.min(
        ...tones.flatMap((a) =>
          tones.map((b) =>
            apart(tabletop(ground, level, a), tabletop(ground, level + 1, b)),
          ),
        ),
      );
      expect(
        apart(tabletop(ground, level), tabletop(ground, level + 1)),
      ).toBeGreaterThan(5.5);
      expect({ level, seen: nearest > 1 }).toEqual({ level, seen: true });
      // The flat wash is thin and close to the blue of water, whose levels
      // the contour lines tell there.
      if (ground !== 'water' && ground !== 'deep')
        expect({
          level,
          flat: apart(flat(ground, level), flat(ground, level + 1)) > 1.5,
        }).toEqual({ level, flat: true });
    }
  });

  it('tells far levels apart, and no level from 10 up looks like a low one', () => {
    for (const ground of ['grass', 'rough', 'sand', 'snow'] as const) {
      expect(apart(tabletop(ground, 6), tabletop(ground, 16))).toBeGreaterThan(
        60,
      );
      for (let high = 10; high <= 20; high++)
        for (let low = 0; low <= 5; low++)
          expect({
            ground,
            high,
            low,
            clear: apart(tabletop(ground, high), tabletop(ground, low)) > 8,
          }).toEqual({ ground, high, low, clear: true });
    }
  });

  it('leaves the materials as far apart as they are at level 5', () => {
    for (const a of GROUNDS)
      for (const b of GROUNDS)
        for (const level of HIGH)
          expect({
            a,
            b,
            level,
            apart:
              apart(tabletop(a, level), tabletop(b, level)) >=
              apart(tabletop(a, 5), tabletop(b, 5)) - 3,
          }).toEqual({ a, b, level, apart: true });
  });

  it('turns bare ground to warm stone, but no snow and no ice', () => {
    const warmth = (colour: string) => {
      const [red, , blue] = tabletopChannels(colour);
      return red - blue;
    };
    for (const level of HIGH.slice(1)) {
      for (const view of [tabletop, flat])
        for (const ground of ['snow', 'ice'] as const)
          expect({
            ground,
            level,
            cool: warmth(view(ground, level)) < 18,
          }).toEqual({ ground, level, cool: true });
    }
    expect(warmth(tabletop('grass', 14))).toBeGreaterThan(40);
  });

  it.each(['water', 'deep'] as const)(
    'keeps high %s water blue, beside rock and beside snow',
    (water) => {
      for (const level of HIGH.slice(1)) {
        const [red, , blue] = tabletopChannels(tabletop(water, level));
        const [flatRed, , flatBlue] = tabletopChannels(flat(water, level));
        expect({
          level,
          // Level 6 is one step from the pale water of level 5.
          tabletop: blue - red > (level > 6 ? 10 : -4),
          flat: flatBlue - flatRed > 10,
          rock:
            apart(tabletop(water, level), tabletop('rough', level)) >
            (level > 6 ? 35 : 25),
          snow: apart(tabletop(water, level), tabletop('snow', level)) > 30,
        }).toEqual({
          level,
          tabletop: true,
          flat: true,
          rock: true,
          snow: true,
        });
      }
    },
  );

  it('is never darker than low grass, where marks and edges still show', () => {
    const light = (colour: string) => {
      const [red, green, blue] = tabletopChannels(colour);
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    for (const ground of ['grass', 'rough', 'sand', 'snow', 'woods'] as const)
      for (const level of HIGH)
        expect(light(tabletop(ground, level + 1))).toBeGreaterThan(
          light(tabletop('grass', 0)) - 3,
        );
  });

  it('ends at level 20', () => {
    expect(reliefFor(30)).toEqual(reliefFor(20));
  });
});
