import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { asImportedBoard } from '../asBoard';
import { guaranteeFaults } from '../guarantees';
import { BRIDGE, type Ground, ICE, mapOf, water } from './maps';

const namesOf = (
  hexes: readonly IHexTerrain[],
  radius: number,
  rows?: { north: number; south: number },
) =>
  guaranteeFaults(hexes, hexagonOf(radius), rows).map(
    (fault) => fault.guarantee,
  );

const VEHICLE_ROUTES = ['tracked_route', 'wheeled_route', 'hover_route'];
const ALL_ROUTES = ['walker_routes', ...VEHICLE_ROUTES];
/** Who goes through ice that breaks under them; hovercraft stay afloat. */
const ICE_ROUTES = ['tracked_route', 'wheeled_route'];

/** The faults but for start room, which a map without a way across lacks too. */
const routeFaults = (hexes: readonly IHexTerrain[], radius: number) =>
  guaranteeFaults(hexes, hexagonOf(radius)).filter(
    (f) => f.guarantee !== 'start_room',
  );
const routeNames = (hexes: readonly IHexTerrain[], radius: number) =>
  routeFaults(hexes, radius).map((fault) => fault.guarantee);

/** A wall across the middle of the board, open at the columns of `gaps`. */
const wall = (radius: number, level: number, ...gaps: readonly number[]) =>
  mapOf(radius, (q, r) =>
    r === 0 && !gaps.includes(q) ? { elevation: level } : undefined,
  );

describe('guaranteeFaults', () => {
  it.each(SUPPORTED_MAP_RADII)(
    'finds nothing wrong with flat ground of radius %i',
    (radius) => {
      expect(guaranteeFaults(mapOf(radius), hexagonOf(radius))).toEqual([]);
    },
  );

  it('finds no way across a wall of three levels', () => {
    expect(routeFaults(wall(8, 3), 8)).toEqual([
      {
        guarantee: 'walker_routes',
        text: 'Walkers have 0 of 2 separate ways across.',
      },
      { guarantee: 'tracked_route', text: 'Tracks have no way across.' },
      { guarantee: 'wheeled_route', text: 'Wheels have no way across.' },
      { guarantee: 'hover_route', text: 'Hovercraft have no way across.' },
    ]);
    expect(routeNames(wall(5, 3), 5)).toEqual(ALL_ROUTES);
    expect(routeFaults(wall(5, 3), 5)[0]!.text).toBe(
      'Walkers have no way across.',
    );
  });

  it('counts one gap as one way, which only a small map may have alone', () => {
    expect(guaranteeFaults(wall(8, 3, 0), hexagonOf(8))).toEqual([
      {
        guarantee: 'walker_routes',
        text: 'Walkers have 1 of 2 separate ways across.',
      },
    ]);
    expect(guaranteeFaults(wall(5, 3, 0), hexagonOf(5))).toEqual([]);
  });

  it('is content with two gaps', () => {
    expect(guaranteeFaults(wall(8, 3, -3, 3), hexagonOf(8))).toEqual([]);
  });

  it('stops only vehicles at a wall of two levels', () => {
    expect(routeNames(wall(8, 2), 8)).toEqual(VEHICLE_ROUTES);
  });

  it('does not take breakable ice for a road, but a bridge', () => {
    const river = (bridged: boolean) =>
      mapOf(8, (q, r) =>
        r !== 0
          ? undefined
          : bridged && q === 0
            ? water(1, ICE, BRIDGE)
            : water(1, ICE),
      );
    expect(routeNames(river(false), 8)).toEqual(ICE_ROUTES);
    expect(guaranteeFaults(river(true), hexagonOf(8))).toEqual([]);
  });

  it.each([5, -5])(
    'lets no tracks or wheels set out from breakable ice on row %i',
    (row) => {
      const iced = mapOf(8, (_, r) => (r === row ? water(1, ICE) : undefined));
      expect(routeNames(iced, 8)).toEqual(ICE_ROUTES);
    },
  );

  it.each([
    [
      'houses',
      {
        features: [{ type: TerrainType.Building, level: 1, buildingId: 'row' }],
      },
    ],
    ['deep water', water(2)],
  ])('lets no walker through a row of %s', (_, ground) => {
    const barred = mapOf(8, (__, r) => (r === 0 ? ground : undefined));
    expect(guaranteeFaults(barred, hexagonOf(8))).toContainEqual({
      guarantee: 'walker_routes',
      text: 'Walkers have 0 of 2 separate ways across.',
    });
  });

  it.each([
    ['north', -1],
    ['south', 1],
  ])('counts no way that only leads from the %s', (_, high) => {
    // A cliff along row 0 that faces the lower half.
    const exits = high === -1 ? [3, 4] : [0, 1];
    const cliff = mapOf(8, (__, r) =>
      r * high < 0
        ? undefined
        : {
            elevation: 1,
            features:
              r === 0
                ? [
                    {
                      type: TerrainType.Clear,
                      level: 0,
                      cliffTopExits: exits,
                    },
                  ]
                : [],
          },
    );
    expect(namesOf(cliff, 8)).toContain('wheeled_route');
  });

  it('counts no start hex that leads nowhere', () => {
    // Rows 6 and 7 are flooded; all but two hexes of row 5 stand on a block.
    const blocked = mapOf(8, (q, r) =>
      r === 6 || r === 7
        ? water(2)
        : r === 5 && q !== -1 && q !== 0
          ? { elevation: 3 }
          : undefined,
    );
    expect(guaranteeFaults(blocked, hexagonOf(8))).toContainEqual({
      guarantee: 'start_room',
      text: 'Your side has 2 of 12 start hexes for walkers.',
    });
  });

  it('pays no heed to ice on dry land', () => {
    const iced = mapOf(8, (_, r) =>
      r === 0 ? { features: [ICE] } : undefined,
    );
    expect(guaranteeFaults(iced, hexagonOf(8))).toEqual([]);
  });

  it('counts the start hexes of each side by itself', () => {
    // Nine of the 33 hexes of the south's three start rows stay dry.
    const flooded = mapOf(8, (q, r) =>
      r >= 5 && r <= 7 && !(r === 5 && q >= -5 && q <= 3)
        ? water(2)
        : undefined,
    );
    const faults = guaranteeFaults(flooded, hexagonOf(8));
    expect(faults).toEqual(
      // Hovercraft start on water.
      ['walkers', 'tracks', 'wheels'].map((who) => ({
        guarantee: 'start_room',
        text: `Your side has 9 of 12 start hexes for ${who}.`,
      })),
    );
  });

  it('asks for four start hexes on the edge of a small map', () => {
    const edge = mapOf(5, (q, r) => (r === -5 && q > 2 ? water(2) : undefined));
    expect(guaranteeFaults(edge, hexagonOf(5))).toContainEqual({
      guarantee: 'start_room',
      text: "The enemy's side has 3 of 4 start hexes for wheels.",
    });
  });

  describe('start room on a row with few hexes behind it', () => {
    const edge = { north: -8, south: 8 };
    /** `count` hexes of row `row`, from its west end, are `ground`. */
    const taken = (
      radius: number,
      row: number,
      count: number,
      ground: Ground,
    ) =>
      mapOf(radius, (q, r) =>
        r === row && q - Math.max(-radius, -radius - row) < count
          ? ground
          : undefined,
      );
    const short = (of: string, ...who: string[]) =>
      who.map((name) => ({
        guarantee: 'start_room',
        text: `Your side has ${of} start hexes for ${name}.`,
      }));

    it('is content with flat ground on the edge of radius 8', () => {
      expect(guaranteeFaults(mapOf(8), hexagonOf(8), edge)).toEqual([]);
    });

    it('asks for two thirds of the nine hexes of that edge', () => {
      expect(
        guaranteeFaults(taken(8, 8, 3, water(2)), hexagonOf(8), edge),
      ).toEqual([]);
      expect(
        guaranteeFaults(taken(8, 8, 4, water(2)), hexagonOf(8), edge),
      ).toEqual(short('5 of 6', 'walkers', 'tracks', 'wheels'));
    });

    it('rounds two thirds down', () => {
      // Rows 4 and 5 of radius 5 hold 13 hexes.
      const rows = { north: -4, south: 4 };
      const dry = (count: number) =>
        mapOf(5, (_, r) => (r === 5 ? water(2) : undefined)).map((hex) =>
          hex.coordinate.r === 4 && hex.coordinate.q + 5 >= count
            ? { ...hex, ...water(2) }
            : hex,
        );
      // Row 4 has 7 hexes; with row 5 flooded only they can be dry.
      expect(namesOf(dry(7), 5, rows)).toContain('start_room');
      expect(guaranteeFaults(dry(7), hexagonOf(5), rows)[0]!.text).toBe(
        'Your side has 7 of 8 start hexes for walkers.',
      );
      const eight = dry(7).map((hex) =>
        hex.coordinate.r === 5 && hex.coordinate.q === -5
          ? { ...hex, features: [] }
          : hex,
      );
      expect(namesOf(eight, 5, rows)).not.toContain('start_room');
    });

    it('lets no tracks or wheels start on breakable ice, but the others', () => {
      expect(
        guaranteeFaults(taken(8, 8, 4, water(1, ICE)), hexagonOf(8), edge),
      ).toEqual(short('5 of 6', 'tracks', 'wheels'));
      expect(
        guaranteeFaults(
          taken(8, 8, 4, water(1, ICE, BRIDGE)),
          hexagonOf(8),
          edge,
        ),
      ).toEqual([]);
    });
  });

  it('names a building in two pieces', () => {
    const house = {
      elevation: 0,
      features: [{ type: TerrainType.Building, level: 1, buildingId: 'house' }],
    };
    const split = mapOf(8, (q, r) =>
      r === 0 && (q === -3 || q === 3) ? house : undefined,
    );
    expect(guaranteeFaults(split, hexagonOf(8))).toEqual([
      { guarantee: 'buildings', text: 'A building is split.' },
    ]);
    const whole = mapOf(8, (q, r) =>
      r === 0 && (q === 0 || q === 1) ? house : undefined,
    );
    expect(guaranteeFaults(whole, hexagonOf(8))).toEqual([]);
  });

  it('refuses what cannot be loaded as a board', () => {
    const high = mapOf(8, (q, r) =>
      q === 0 && r === 0 ? { elevation: 101 } : undefined,
    );
    const faults = guaranteeFaults(high, hexagonOf(8));
    expect(faults.map((fault) => fault.guarantee)).toEqual(['board_format']);
    expect(faults[0]!.text).toMatch(/^The board cannot be used \(hexes\.0\./);
  });

  describe('with rows that are given', () => {
    const rows = { north: -8, south: 8 };
    /** Deep water on three rows from `first` outwards, but for two lanes. */
    const band = (first: number) =>
      mapOf(12, (q, r) => {
        const out = (r - first) * Math.sign(first);
        return out >= 0 && out <= 2 && q !== -4 && q !== 0
          ? water(2)
          : undefined;
      });

    it('counts from those rows and not from the usual ones', () => {
      expect(guaranteeFaults(band(5), hexagonOf(12), rows)).toEqual([]);
      expect(namesOf(band(5), 12)).toContain('start_room');
      for (const first of [8, -8]) {
        expect(namesOf(band(first), 12, rows)).toContain('start_room');
        expect(guaranteeFaults(band(first), hexagonOf(12))).toEqual([]);
      }
    });

    it('takes the edge for a row beyond the board', () => {
      const beyond = { north: -20, south: 20 };
      expect(guaranteeFaults(mapOf(5), hexagonOf(5), beyond)).toEqual([]);
    });
  });
});

describe('asImportedBoard', () => {
  it('keeps what is not plain clear ground of level 0', () => {
    const hexes = mapOf(5, (q, r) =>
      r !== 0
        ? undefined
        : q === 0
          ? { elevation: 1 }
          : q === 1
            ? water(0)
            : {},
    );
    expect(asImportedBoard(hexes, hexagonOf(5), 'Ford')).toEqual({
      name: 'Ford',
      radius: 5,
      width: 11,
      height: 11,
      hexesOutside: 0,
      hexes: hexes.filter(
        ({ coordinate: { q, r } }) => r === 0 && (q === 0 || q === 1),
      ),
      leftOut: [],
      simplified: [],
    });
  });
});
