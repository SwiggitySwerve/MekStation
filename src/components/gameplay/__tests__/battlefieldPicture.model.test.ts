/** @spec docs/features/playing-a-battle.md */
import { TERRAIN_COLORS, WATER_DEPTH_COLORS } from '@/constants/terrain';
import { TerrainType, type IHexTerrain } from '@/types/gameplay/TerrainTypes';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

import { hexName, pictureOf } from '../battlefieldPicture.model';

const tile = (
  q: number,
  r: number,
  elevation: number,
  ...features: IHexTerrain['features']
): IHexTerrain => ({ coordinate: { q, r }, elevation, features });

const water = (level: number) => ({ type: TerrainType.Water, level });
const ice = { type: TerrainType.Ice, level: 1 };

const picture = (...tiles: IHexTerrain[]) =>
  pictureOf(createGridFromHexTerrain(2, tiles));

const hexAt = (drawn: ReturnType<typeof pictureOf>, q: number, r: number) =>
  drawn.hexes.find((hex) => hex.q === q && hex.r === r)!;

const labels = (drawn: ReturnType<typeof pictureOf>) =>
  drawn.key.map((entry) => entry.label);

describe('pictureOf heights', () => {
  // Three hexes in a row, each down and to the right of the one before.
  // Edge 0 of a flat-top hex is its lower right edge.
  const hill = picture(tile(-2, 0, 3), tile(-1, 0, 1), tile(0, 0, 0));

  it('gives the drop over each edge, and none over the edge of the board', () => {
    expect(hexAt(hill, -2, 0).level).toBe(3);
    expect(hexAt(hill, -2, 0).drops[0]).toBe(2);
    expect(hexAt(hill, -1, 0).drops[0]).toBe(1);
    // Edges 2, 3 and 4 of the hex at the left corner face off the board.
    expect(hexAt(hill, -2, 0).drops.slice(2, 5)).toEqual([0, 0, 0]);
    // Ground that rises is not a drop.
    expect(hexAt(hill, -1, 0).drops[3]).toBe(0);
  });

  it('shades high ground warm and low ground cool, as far as level 4 is on a low map', () => {
    const drawn = picture(tile(0, 0, 2), tile(1, 0, -2), tile(0, 1, 9));
    const flat = hexAt(drawn, -1, 0).fill;
    const channels = (fill: string) =>
      [1, 3, 5].map((at) => parseInt(fill.slice(at, at + 2), 16));
    const [red, , blue] = channels(hexAt(drawn, 0, 0).fill);
    expect(flat).toBe(TERRAIN_COLORS[TerrainType.Clear]);
    expect(red).toBeGreaterThan(blue);
    const [lowRed, , lowBlue] = channels(hexAt(drawn, 1, 0).fill);
    expect(lowBlue).toBeGreaterThan(lowRed);
    // 85% of the way from #f0fdf4 to the brown #8a6a38, as level 4 is.
    expect(hexAt(drawn, 0, 1).fill).toBe('#998054');
  });

  it('gives every level of a high map a shade of its own', () => {
    const red = ({ fill }: { fill: string }) => parseInt(fill.slice(1, 3), 16);
    const shades = (heights: readonly number[]) =>
      picture(...heights.map((level, q) => tile(q - 2, 0, level))).levels;
    const high = shades([1, 2, 3, 4, 7]).map(red);
    high.slice(1).forEach((value, i) => expect(value).toBeLessThan(high[i]!));
    // A lower map keeps the shade of each level, whatever its highest is.
    expect(shades([1, 2]).slice(1)).toEqual(shades([1, 2, 3, 4]).slice(1, 3));
  });

  it('keys only the edges and levels this map has', () => {
    const low = picture(tile(0, 0, 2), tile(1, 0, 1));
    expect(labels(low)).toEqual([
      'Clear',
      '1 Level: Everyone Can Cross',
      "2 Levels: 'Mechs Only",
    ]);
    expect(low.levels.map(({ level }) => level)).toEqual([0, 1, 2]);
    expect(labels(picture(tile(0, 0, 4)))).toContain('3+ Levels: Jump or Fly');
    expect(labels(picture())).toEqual(['Clear']);
  });
});

describe('pictureOf marks and hollows', () => {
  const channels = (fill: string) =>
    [1, 3, 5].map((at) => parseInt(fill.slice(at, at + 2), 16));
  const light = (fill: string) =>
    channels(fill).reduce((sum, value) => sum + value, 0) / 3;

  it('darkens each level below 0 clearly, in a grey that is no water', () => {
    const drawn = picture(
      tile(0, 0, 1),
      tile(1, 0, -1),
      tile(0, 1, -2),
      tile(-1, 0, -3),
    );
    const at = (q: number, r: number) => hexAt(drawn, q, r).fill;
    expect(light(at(0, 0)) - light(at(1, 0))).toBeGreaterThan(40);
    expect(light(at(1, 0)) - light(at(0, 1))).toBeGreaterThan(25);
    expect(light(at(0, 1)) - light(at(-1, 0))).toBeGreaterThan(20);
    for (const fill of [at(1, 0), at(0, 1), at(-1, 0)]) {
      const [red, , blue] = channels(fill);
      expect(blue - red).toBeLessThan(30);
    }
  });

  it('sets neighbouring levels apart without any line between them', () => {
    const levels = [-3, -2, -1, 0, 1, 2, 3, 4];
    // Radius 4 holds all eight hexes of the row.
    const drawn = pictureOf(
      createGridFromHexTerrain(
        4,
        levels.map((level, q) => tile(q - 4, 0, level)),
      ),
    );
    // WCAG relative luminance of a `#rrggbb` colour.
    const luminance = (fill: string) => {
      const [r, g, b] = channels(fill).map((part) => {
        const v = part / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05;
    };
    const fills = drawn.levels
      .filter(({ level }) => levels.includes(level))
      .map(({ fill }) => luminance(fill));
    expect(fills).toHaveLength(levels.length);
    for (let i = 1; i < fills.length; i++) {
      const [dark, pale] = [fills[i - 1]!, fills[i]!].sort((a, b) => a - b);
      expect(pale! / dark!).toBeGreaterThanOrEqual(1.3);
    }
  });

  it.each([
    TerrainType.Rough,
    TerrainType.Rubble,
    TerrainType.Pavement,
    TerrainType.Road,
    TerrainType.Building,
    TerrainType.Mud,
    TerrainType.Snow,
  ])('draws %s as a mark on the clear ground of its level', (type) => {
    const drawn = picture(tile(0, 0, 2, { type, level: 1 }), tile(1, 0, 2));
    expect(hexAt(drawn, 0, 0)).toMatchObject({
      terrain: type,
      mark: type,
      fill: hexAt(drawn, 1, 0).fill,
    });
    expect(
      drawn.key.find((entry) => entry.id === `terrain-${type}`)!.swatch,
    ).toEqual({
      kind: 'ground',
      color: TERRAIN_COLORS[TerrainType.Clear],
      mark: type,
    });
  });

  it('keeps the colour of woods and water, and cracks ice', () => {
    const drawn = picture(
      tile(0, 0, 0, { type: TerrainType.LightWoods, level: 1 }),
      tile(1, 0, 0, water(1)),
      tile(0, 1, 0, ice),
      tile(-1, 0, 0, water(1), ice),
    );
    expect(hexAt(drawn, 0, 0).mark).toBeUndefined();
    expect(hexAt(drawn, 1, 0).mark).toBeUndefined();
    expect(hexAt(drawn, 0, 1).mark).toBe(TerrainType.Ice);
    expect(hexAt(drawn, -1, 0).mark).toBe(TerrainType.Ice);
  });
});

describe('pictureOf water and ice', () => {
  const lake = picture(
    tile(0, 0, 0, water(0)),
    tile(1, 0, 0, water(1)),
    tile(0, 1, 0, water(2)),
    tile(-1, 0, 0, water(4)),
  );

  it('fills each depth its own way and marks depth 0 as a ford', () => {
    const at = [hexAt(lake, 0, 0), hexAt(lake, 1, 0), hexAt(lake, 0, 1)];
    expect(at.map((hex) => hex.depth)).toEqual([0, 1, 2]);
    expect(at.map((hex) => hex.fill)).toEqual([
      WATER_DEPTH_COLORS[0],
      WATER_DEPTH_COLORS[1],
      WATER_DEPTH_COLORS[2],
    ]);
    expect(at.map((hex) => hex.ford)).toEqual([true, false, false]);
    expect(hexAt(lake, -1, 0).fill).toBe(WATER_DEPTH_COLORS[3]);
    expect(hexAt(lake, -1, 1).depth).toBeUndefined();
  });

  it('keys each depth present once', () => {
    expect(labels(lake)).toEqual([
      'Clear',
      'Ford',
      'Water, Depth 1',
      'Water, Depth 2',
      'Water, Depth 3+',
    ]);
    expect(lake.key.map((entry) => entry.id)).toContain('terrain-water');
  });

  // Depths of 3 and more are drawn alike, so the key names them once.
  it('keys all deep water in one entry', () => {
    const deep = picture(tile(0, 0, 0, water(3)), tile(1, 0, 0, water(4)));
    expect(labels(deep)).toEqual(['Clear', 'Water, Depth 3+']);
  });

  it('draws ice over water as ice and keeps the depth', () => {
    const frozen = picture(tile(0, 0, 0, water(2), ice), tile(1, 0, 0, ice));
    const over = hexAt(frozen, 0, 0);
    expect(over).toMatchObject({
      ice: true,
      depth: 2,
      ford: false,
      terrain: TerrainType.Ice,
      fill: TERRAIN_COLORS[TerrainType.Ice],
    });
    expect(hexAt(frozen, 1, 0).depth).toBeUndefined();
    expect(labels(frozen)).toEqual(['Clear', 'Ice', 'Ice over Water']);
  });
});

describe('pictureOf ice on dry ground', () => {
  const snow = { type: TerrainType.Snow, level: 1 };

  it.each([
    ['snow first', [snow, ice]],
    ['ice first', [ice, snow]],
  ])('draws, names and keys snow under ice as ice: %s', (_, features) => {
    const drawn = picture(tile(0, 0, 0, ...features));
    const hex = hexAt(drawn, 0, 0);
    expect(hex).toMatchObject({
      mark: TerrainType.Ice,
      fill: TERRAIN_COLORS[TerrainType.Ice],
    });
    expect(hexName(hex)).toBe('Ice');
    expect(labels(drawn)).toEqual(['Clear', 'Ice']);
  });
});

describe('hexName', () => {
  it('names the ground of a hex', () => {
    const drawn = picture(
      tile(0, 0, 2, { type: TerrainType.HeavyWoods, level: 1 }),
      tile(1, 0, 0, water(2)),
      tile(0, 1, 0, water(0)),
      tile(-1, 0, 0, water(1), ice),
    );
    expect(hexName(hexAt(drawn, 0, 0))).toBe('Heavy Woods');
    expect(hexName(hexAt(drawn, 1, 0))).toBe('Water, Depth 2');
    expect(hexName(hexAt(drawn, 0, 1))).toBe('Ford');
    expect(hexName(hexAt(drawn, -1, 0))).toBe('Ice over Water, Depth 1');
  });
});

describe('field works', () => {
  const bunker = {
    type: TerrainType.Building,
    level: 1,
    constructionFactor: 120,
    buildingId: 'bunker-1-0',
  };
  const grid = createGridFromHexTerrain(2, [
    tile(0, 0, 1),
    tile(1, 0, 0, bunker),
    tile(-1, 0, 0, { type: TerrainType.Building, level: 1 }),
  ]);
  const drawn = pictureOf(grid, 'grass', [{ q: 0, r: 0 }]);

  it('marks and names the ramparts it is told of and every bunker', () => {
    expect(hexAt(drawn, 0, 0).works).toBe('rampart');
    expect(hexName(hexAt(drawn, 0, 0))).toBe('Rampart');
    expect(hexAt(drawn, 1, 0)).toMatchObject({
      works: 'bunker',
      mark: undefined,
    });
    expect(hexName(hexAt(drawn, 1, 0))).toBe('Bunker');
    // A house of level 1 stays a house.
    expect(hexAt(drawn, -1, 0).works).toBeUndefined();
  });

  it('keys them after the ground, apart from the houses', () => {
    expect(labels(drawn)).toEqual([
      'Clear',
      'Urban / Buildings',
      'Rampart',
      'Bunker',
      '1 Level: Everyone Can Cross',
    ]);
    expect(labels(pictureOf(grid))).not.toContain('Rampart');
  });
});
