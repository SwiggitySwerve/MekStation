import { parseMegaMekBoard } from '@/services/conversion/megaMekBoard';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { importedBoardError } from '@/utils/gameplay/importedBoard';
import {
  createEncounterGrid,
  createGridFromTerrainPreset,
  createRecoveredGridFromSession,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

/**
 * A board file, one `hex` line per place, row by row. `at` gives the level
 * and terrain of a place as "column,row" counted from 0. The number on each
 * line is deliberately wrong: MegaMek ignores it.
 */
function boardFile(
  width: number,
  height: number,
  at: Readonly<Record<string, readonly [number, string]>> = {},
): string {
  const lines = [`size ${width} ${height}`, 'description "end of the road"'];
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const [level, terrain] = at[`${column},${row}`] ?? [0, ''];
      lines.push(`hex 9999 ${level} "${terrain}" "grass"`);
    }
  }
  return [...lines, 'end', 'hex 0101 0 "magma:1" ""'].join('\r\n');
}

const parse = (file: string) => parseMegaMekBoard(file, 'Test Map.board');

const hexAt = (board: ReturnType<typeof parse>, q: number, r: number) =>
  board.hexes.find(
    ({ coordinate }) => coordinate.q === q && coordinate.r === r,
  );

describe('parseMegaMekBoard', () => {
  it('puts the six neighbours of the middle hex in their directions', () => {
    // The middle of an 11x11 board is column 5, row 5. Column 5 is odd, so
    // it sits half a hex lower than columns 4 and 6.
    const board = parse(
      boardFile(11, 11, {
        '5,5': [1, ''],
        '5,4': [2, ''], // north
        '6,5': [3, ''], // north-east
        '6,6': [4, ''], // south-east
        '5,6': [5, ''], // south
        '4,6': [6, ''], // south-west
        '4,5': [7, ''], // north-west
      }),
    );

    expect(board.radius).toBe(5);
    expect(board.name).toBe('Test Map');
    const elevation = (q: number, r: number) => hexAt(board, q, r)?.elevation;
    expect([
      elevation(0, 0),
      elevation(0, -1),
      elevation(1, -1),
      elevation(1, 0),
      elevation(0, 1),
      elevation(-1, 1),
      elevation(-1, 0),
    ]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(board.hexes).toHaveLength(7);
  });

  it('cuts radius 8 from a 16x17 board, one column short', () => {
    const board = parse(boardFile(16, 17));

    expect(board).toMatchObject({ radius: 8, width: 16, height: 17 });
    // 217 map hexes, 9 of them in the column the file does not have.
    expect(board.hexesOutside).toBe(16 * 17 - (217 - 9));
  });

  it('refuses a board too small for radius 5', () => {
    expect(parse(boardFile(10, 10)).radius).toBe(5);
    expect(() => parse(boardFile(9, 20))).toThrow(
      'This board is 9x20. A board needs at least 10 hexes each way.',
    );
  });

  it('keeps water depth 0, woods, and names what it cannot load', () => {
    const board = parse(
      boardFile(11, 11, {
        '5,5': [-1, 'water:0;magma:1;ice:1'],
        '5,4': [0, 'woods:3;foliage_elev:3'],
        '5,6': [0, 'woods:1;foliage_elev:1;geyser:1'],
        '6,5': [0, 'jungle:1;foliage_elev:1;no_such_thing:1'],
        '6,6': [0, 'road:3:9;arms:1;fluff:2'],
      }),
    );

    expect(hexAt(board, 0, 0)).toEqual({
      coordinate: { q: 0, r: 0 },
      elevation: -1,
      features: [
        { type: TerrainType.Water, level: 0 },
        { type: TerrainType.Ice, level: 1 },
      ],
    });
    expect(hexAt(board, 0, -1)?.features).toEqual([
      { type: TerrainType.HeavyWoods, level: 1 },
    ]);
    expect(hexAt(board, 0, 1)?.features).toEqual([
      { type: TerrainType.LightWoods, level: 1 },
    ]);
    expect(hexAt(board, 1, -1)?.features).toEqual([
      { type: TerrainType.Jungle, level: 1 },
    ]);
    expect(hexAt(board, 1, 0)?.features).toEqual([
      { type: TerrainType.Road, level: 3 },
    ]);
    expect(board.leftOut).toEqual(['geyser', 'magma', 'no such thing']);
    expect(board.simplified).toEqual([
      'low jungle as jungle of normal height',
      'low woods as woods of normal height',
      'ultra heavy woods as heavy woods',
    ]);
  });

  it.each([
    ['sand:1', [TerrainType.Sand]],
    ['road:1:9', [TerrainType.Road]],
    ['pavement:1', [TerrainType.Pavement]],
    ['water:1', [TerrainType.Water]],
    ['building:1;bldg_elev:1;bldg_cf:15', [TerrainType.Building]],
    [
      'water:1;bridge:1:9;bridge_elev:1;bridge_cf:30',
      [TerrainType.Water, TerrainType.Bridge],
    ],
  ])('keeps a fortified hex as a trench on %s', (ground, types) => {
    const without = parse(boardFile(11, 11, { '5,5': [0, ground] }));
    const plain = hexAt(without, 0, 0)?.features ?? [];
    expect(plain.map(({ type }) => type)).toEqual(types);
    for (const text of [`${ground};fortified:1`, `fortified:1;${ground}`]) {
      const board = parse(boardFile(11, 11, { '5,5': [0, text] }));
      const features = hexAt(board, 0, 0)?.features ?? [];
      expect(features).toContainEqual({ type: TerrainType.Trench, level: 1 });
      expect(
        features.filter(({ type }) => type !== TerrainType.Trench),
      ).toEqual(plain);
      expect(board.leftOut).toEqual(without.leftOut);
      expect(
        importedBoardError(JSON.parse(JSON.stringify(board))),
      ).toBeUndefined();
    }
  });

  it('never gives a hex the mark of a rampart, which MegaMek does not have', () => {
    const { hexes } = parse(
      boardFile(11, 11, { '5,5': [1, 'rampart:1'], '5,6': [1, 'fortified:1'] }),
    );
    expect(
      hexes.flatMap(({ features }) => features.map(({ type }) => type)),
    ).toEqual([TerrainType.Trench]);
  });

  it('plays a board on which only a trench is drawn', () => {
    const dry = parse(boardFile(11, 11, { '5,5': [0, 'fortified:1'] }));
    expect(dry.leftOut).toEqual([]);
    const session = createGameSession(
      { mapRadius: 5, turnLimit: 10, victoryConditions: [], optionalRules: [] },
      [],
      {
        hexTerrain: seedHexTerrainFromGrid(
          createEncounterGrid({ radius: 5, terrain: 'clear', board: dry }),
        ),
      },
    );
    expect(
      createRecoveredGridFromSession(session).hexes.get('0,0')?.terrain,
    ).toBe(TerrainType.Trench);
  });

  it('reads buildings, their footprints, bridges and fuel tanks', () => {
    const board = parse(
      boardFile(11, 11, {
        // The first two exit into each other (south 8, north 1).
        '5,5': [0, 'building:2:8;bldg_elev:3;bldg_cf:25'],
        '5,6': [0, 'building:2:1;bldg_elev:3'],
        // A neighbour with no exit is a building of its own.
        '5,4': [0, 'building:4;bldg_elev:1;bldg_class:2'],
        '5,3': [0, 'building:1;bldg_cf:15'],
        '6,5': [0, 'water:2;bridge:1:9;bridge_elev:0;bridge_cf:30'],
        '4,5': [
          0,
          'fuel_tank:1;fuel_tank_elev:2;fuel_tank_cf:20;fuel_tank_magn:40',
        ],
      }),
    );

    const [first, second, third] = [
      hexAt(board, 0, 0),
      hexAt(board, 0, 1),
      hexAt(board, 0, -1),
    ].map((hex) => hex?.features[0]);
    expect(first).toMatchObject({ level: 3, constructionFactor: 25 });
    expect(second).toMatchObject({ level: 3, constructionFactor: 40 });
    expect(third).toMatchObject({ level: 1, constructionFactor: 120 });
    expect(second?.buildingId).toBe(first?.buildingId);
    expect(third?.buildingId).not.toBe(first?.buildingId);
    expect(hexAt(board, 0, -2)).toBeUndefined();
    expect(hexAt(board, 1, -1)?.features).toContainEqual({
      type: TerrainType.Bridge,
      level: 0,
      constructionFactor: 30,
    });
    expect(hexAt(board, -1, 0)?.features).toEqual([
      expect.objectContaining({
        type: TerrainType.Building,
        fuelTankElevation: 2,
        fuelTankMagnitude: 40,
        constructionFactor: 20,
      }),
    ]);
    expect(board.leftOut).toEqual([
      'buildings without a height',
      'hangar, fortress and gun emplacement rules',
    ]);
  });

  it('keeps a cliff edge only where the ground drops 1 or 2 levels', () => {
    const board = parse(
      boardFile(11, 11, {
        // Exits north (1) and south (8). South is water 2 deep at level 0,
        // so its floor is 3 below; north is 1 below.
        '5,5': [1, 'cliff_top:1:9'],
        '5,6': [0, 'water:2'],
      }),
    );

    expect(hexAt(board, 0, 0)?.features).toEqual([
      { type: TerrainType.Clear, level: 0, cliffTopExits: [0] },
    ]);
  });

  it.each([
    ['text that is no board', 'hello', 'it has no size line'],
    ['hexes before the size', 'hex 0101 0 "" ""', 'no size line before'],
    [
      'too many hexes',
      `${boardFile(11, 11).replace('\r\nend\r\n', '\r\n')}`,
      'more hexes than its size line allows',
    ],
    ['a bad size', 'size 16', 'size line of this board cannot be read'],
    ['a bad level', 'size 11 11\nhex 0101 x "" ""', 'Line 2 has a hex level'],
    [
      'bad terrain',
      'size 11 11\nhex 0101 0 "woods" ""',
      'Line 2 has terrain that cannot be read.',
    ],
    [
      'a level beyond the limit',
      boardFile(11, 11, { '5,5': [5000, ''] }),
      'The board cannot be used',
    ],
  ])('refuses %s', (_label, file, message) => {
    expect(() => parse(file)).toThrow(message);
  });
});

describe('importedBoardError', () => {
  const good = parse(boardFile(11, 11, { '5,5': [1, 'rough:1'] }));
  const hex = good.hexes[0];

  it('accepts what the parser makes', () => {
    expect(importedBoardError(good)).toBeUndefined();
  });

  it.each([
    ['a radius we do not have', { radius: 6 }],
    [
      'a hex outside the radius',
      { hexes: [{ ...hex, coordinate: { q: 6, r: 0 } }] },
    ],
    [
      'unknown terrain',
      { hexes: [{ ...hex, features: [{ type: 'lava', level: 1 }] }] },
    ],
    [
      'a level that is no number',
      { hexes: [{ ...hex, features: [{ type: 'rough', level: NaN }] }] },
    ],
    ['an unreasonable elevation', { hexes: [{ ...hex, elevation: 101 }] }],
    ['more hexes than any map has', { hexes: Array(920).fill(hex) }],
    ['a name that is too long', { name: 'x'.repeat(101) }],
  ])('refuses %s', (_label, change) => {
    expect(importedBoardError({ ...good, ...change })).toMatch(
      /^The board cannot be used/,
    );
  });
});

describe('createEncounterGrid', () => {
  const board = parse(
    boardFile(11, 11, {
      '5,5': [-1, 'water:0'],
      '5,4': [2, 'building:2;bldg_elev:3;bldg_cf:25'],
      '6,5': [1, 'woods:2'],
    }),
  );

  it('is the preset grid when there is no board', () => {
    for (const none of [undefined, null]) {
      expect(
        createEncounterGrid({ radius: 8, terrain: 'urban', board: none }),
      ).toEqual(createGridFromTerrainPreset(8, 'urban'));
    }
  });

  it('is recovered from the battle that records it', () => {
    const grid = createEncounterGrid({ radius: 5, terrain: 'urban', board });
    const session = createGameSession(
      { mapRadius: 5, turnLimit: 10, victoryConditions: [], optionalRules: [] },
      [],
      { hexTerrain: seedHexTerrainFromGrid(grid) },
    );

    expect(createRecoveredGridFromSession(session).hexes).toEqual(grid.hexes);
    expect(grid.hexes.get('0,0')?.elevation).toBe(-1);
  });
});
