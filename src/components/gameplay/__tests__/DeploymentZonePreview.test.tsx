/** @spec docs/features/playing-a-battle.md */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IImportedBoard } from '@/types/encounter';

import { hexToPixel } from '@/constants/hexMap';
import { TerrainPreset } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  createEncounterGrid,
  createGridFromTerrainPreset,
} from '@/utils/gameplay/sessionTerrain';
import { getPrimaryTerrainFeatureFromTerrainTag } from '@/utils/gameplay/terrainMovementCost';

import * as model from '../battlefieldPicture.model';
import { DeploymentZonePreview } from '../DeploymentZonePreview';

jest.mock('../battlefieldPicture.model', () => {
  const actual = jest.requireActual<
    typeof import('../battlefieldPicture.model')
  >('../battlefieldPicture.model');
  return {
    ...actual,
    pictureOf: jest.fn(actual.pictureOf),
    hexName: jest.fn(actual.hexName),
  };
});

const board: IImportedBoard = {
  name: 'Hill',
  radius: 2,
  width: 5,
  height: 5,
  hexesOutside: 0,
  leftOut: [],
  simplified: [],
  hexes: [
    {
      coordinate: { q: 0, r: 0 },
      elevation: 2,
      features: [{ type: TerrainType.HeavyWoods, level: 1 }],
    },
    {
      coordinate: { q: 1, r: 0 },
      elevation: 0,
      features: [{ type: TerrainType.Water, level: 2 }],
    },
  ],
};

const preview = () =>
  render(
    <DeploymentZonePreview
      radius={2}
      preset={TerrainPreset.Clear}
      board={board}
    />,
  );

describe('preview of a board with a hill', () => {
  it('names the ground, level and place of a hex', () => {
    preview();
    expect(screen.getByTestId('hex-0-0')).toHaveTextContent(
      'Heavy Woods · Level 2 · Hex (0, 0)',
    );
    expect(screen.getByTestId('hex-1-0')).toHaveTextContent(
      'Water, Depth 2 · Level 0 · Hex (1, 0)',
    );
  });

  it('shows the inspected hex in place of the size line', () => {
    preview();
    expect(screen.getByText('Radius 2 · 19 Hexes')).toBeInTheDocument();
    expect(screen.queryByTestId('deployment-zone-tooltip')).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId('hex-0-0'));
    expect(screen.getByTestId('deployment-zone-tooltip')).toHaveTextContent(
      'Heavy Woods · Level 2 · Hex (0, 0)',
    );
    expect(screen.queryByText('Radius 2 · 19 Hexes')).toBeNull();
    fireEvent.mouseLeave(screen.getByTestId('hex-0-0'));
    expect(screen.getByText('Radius 2 · 19 Hexes')).toBeInTheDocument();
  });

  it('numbers the hexes off level 0 when the Levels button is on', () => {
    preview();
    const button = screen.getByRole('button', { name: 'Levels' });
    const inMap = (text: string) =>
      within(screen.getByTestId('deployment-zone-svg')).queryAllByText(text);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(inMap('2')).toHaveLength(0);

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(inMap('2')).toHaveLength(1);
    expect(inMap('0')).toHaveLength(0);
  });

  it('keys the map in titled groups, with the level strip always shown', () => {
    preview();
    const group = (name: string) =>
      screen.getByTestId(`key-group-${name}`).textContent;
    expect(screen.getByTestId('deployment-zone-legend')).toHaveTextContent(
      /^Key/,
    );
    expect(group('ground')).toMatch(/^Ground.*Water, Depth 2/);
    expect(group('steps')).toMatch(/^Height Steps2 Levels: 'Mechs Only/);
    expect(screen.getByTestId('legend-levels')).toHaveTextContent('Low02High');
    expect(group('starts')).toBe('StartsPlayer Start RowOpponent Start Row');
  });

  it('writes every level of the strip in ink that reads on its shade', () => {
    const levels = [-3, -2, -1, 0, 1, 2, 3, 4];
    render(
      <DeploymentZonePreview
        radius={4}
        preset={TerrainPreset.Clear}
        board={{
          ...board,
          radius: 4,
          hexes: levels.map((elevation, q) => ({
            coordinate: { q: q - 4, r: 0 },
            elevation,
            features: [],
          })),
        }}
      />,
    );
    // WCAG relative luminance of an `rgb(r, g, b)` colour.
    const light = (rgb: string) => {
      const [r, g, b] = rgb.match(/\d+/g)!.map((part) => {
        const v = Number(part) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ink = light('rgb(3, 7, 18)');
    const cells = screen
      .getByTestId('legend-levels')
      .querySelectorAll('[style]');
    expect(cells).toHaveLength(levels.length);
    for (const cell of Array.from(cells)) {
      expect(cell).toHaveClass('text-gray-950');
      const fill = light((cell as HTMLElement).style.backgroundColor);
      expect((fill + 0.05) / (ink + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('says so when the whole map is level 0', () => {
    render(<DeploymentZonePreview radius={5} preset={TerrainPreset.Clear} />);
    expect(screen.getByTestId('key-group-steps')).toHaveTextContent(
      'Height StepsAll Level 0',
    );
    expect(screen.queryByTestId('legend-levels')).toBeNull();
  });

  it('draws one edge, with its ticks, for each step down', () => {
    preview();
    expect(screen.getAllByTestId('edge-2')).toHaveLength(6);
    expect(screen.getAllByTestId('tick')).toHaveLength(12);
    expect(screen.queryByTestId('edge-1')).toBeNull();
    expect(screen.queryByTestId('legend-ford')).toBeNull();
  });
});

const tiles = (
  radius: number,
  hexes: IImportedBoard['hexes'],
): IImportedBoard => ({
  ...board,
  radius,
  hexes,
});

describe('marks on the ground', () => {
  const marked = tiles(2, [
    {
      coordinate: { q: 0, r: 0 },
      elevation: 0,
      features: [{ type: TerrainType.Rough, level: 1 }],
    },
    {
      coordinate: { q: 1, r: 0 },
      elevation: 0,
      features: [{ type: TerrainType.Ice, level: 1 }],
    },
    {
      coordinate: { q: -1, r: 0 },
      elevation: 1,
      features: [{ type: TerrainType.Water, level: 0 }],
    },
  ]);

  it('marks rough and ice, and hides ford dots under a level number', () => {
    render(
      <DeploymentZonePreview
        radius={2}
        preset={TerrainPreset.Clear}
        board={marked}
      />,
    );
    const map = within(screen.getByTestId('deployment-zone-svg'));
    expect(map.getAllByTestId('mark-rough')).toHaveLength(1);
    expect(map.getAllByTestId('mark-ice')).toHaveLength(1);
    expect(map.getAllByTestId('ford-dots')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Levels' }));
    expect(map.queryByTestId('ford-dots')).toBeNull();
  });
});

/** The rows that hold a start mark of `side`, and how many hexes are marked. */
const startRows = (side: 'player' | 'opponent') => {
  const hexes = screen
    .queryAllByTestId(`start-mark-${side}`)
    .map((mark) => Number(mark.dataset.row));
  return { rows: Array.from(new Set(hexes)), count: hexes.length };
};

describe('start rows where the exact hexes are not known', () => {
  const show = (
    props: Partial<React.ComponentProps<typeof DeploymentZonePreview>>,
  ) =>
    render(
      <DeploymentZonePreview
        radius={8}
        preset={TerrainPreset.Clear}
        {...props}
      />,
    );

  it('marks the usual rows and draws one outline round each', () => {
    show({});
    expect(startRows('player')).toEqual({ rows: [5], count: 12 });
    expect(startRows('opponent')).toEqual({ rows: [-5], count: 12 });
    // A row of 12 hexes: 12 x 6 edges, less the 11 joins counted twice.
    expect(screen.getByTestId('start-outline-player').children).toHaveLength(
      50,
    );
    expect(screen.getByTestId('legend-zone-player')).toHaveTextContent(
      'Player Start Row',
    );
    fireEvent.mouseEnter(screen.getByTestId('hex-0-5'));
    expect(screen.getByTestId('deployment-zone-tooltip')).toHaveTextContent(
      'Clear · Level 0 · Player Start Row',
    );
  });

  it('uses the edge of a small map', () => {
    show({ radius: 3 });
    expect(startRows('player').rows).toEqual([3]);
    expect(startRows('opponent').rows).toEqual([-3]);
  });

  it('uses the row of a battle with hidden information', () => {
    show({ hiddenInformation: 'exact' });
    expect(startRows('player').rows).toEqual([7]);
    expect(startRows('opponent').rows).toEqual([-7]);
  });

  it('uses the row of the mission', () => {
    show({ mission: { kind: 'convoy', attacker: 'player' } });
    expect(startRows('player').rows).toEqual([7]);
  });

  it('names the rows by the map in a hosted setup', () => {
    show({ serverStarts: 'compass' });
    expect(screen.getByTestId('legend-zone-player')).toHaveTextContent(
      'South Start Row',
    );
    expect(screen.getByTestId('legend-zone-opponent')).toHaveTextContent(
      'North Start Row',
    );
  });

  it('marks no rows where more than two sides start', () => {
    show({ serverStarts: 'none' });
    expect(startRows('player').count).toBe(0);
    expect(screen.queryByTestId('key-group-starts')).toBeNull();
  });

  it('lays the road of a hosted battle where the server lays it', () => {
    const convoy = { kind: 'convoy', attacker: 'player' } as const;
    const grid = createEncounterGrid({
      radius: 8,
      terrain: TerrainPreset.Rough,
      mission: convoy,
    });
    show({
      preset: TerrainPreset.Rough,
      mission: convoy,
      hiddenInformation: 'exact',
      serverStarts: 'sides',
    });
    for (const hex of grid.hexes.values()) {
      expect(
        screen.getByTestId(`hex-${hex.coord.q}-${hex.coord.r}`).dataset.terrain,
      ).toBe(
        getPrimaryTerrainFeatureFromTerrainTag(hex.terrain)?.type ??
          TerrainType.Clear,
      );
    }
  });
});

describe('preview of each preset', () => {
  it.each(Object.values(TerrainPreset))(
    'keeps the terrain of every %s hex at radius 8',
    (preset) => {
      const grid = createGridFromTerrainPreset(8, preset);
      render(<DeploymentZonePreview radius={8} preset={preset} />);
      for (const hex of grid.hexes.values()) {
        expect(
          screen.getByTestId(`hex-${hex.coord.q}-${hex.coord.r}`),
        ).toHaveAttribute(
          'data-terrain',
          getPrimaryTerrainFeatureFromTerrainTag(hex.terrain)?.type ??
            TerrainType.Clear,
        );
      }
    },
  );
});

// ---------------------------------------------------------------------------
// The drawing itself. Hexes here are 14 units from centre to corner.
// ---------------------------------------------------------------------------

const hexAt = (
  q: number,
  r: number,
  elevation: number,
  ...features: IImportedBoard['hexes'][number]['features']
) => ({ coordinate: { q, r }, elevation, features });

const drawMap = (hexes: IImportedBoard['hexes'], radius = 2) =>
  render(
    <DeploymentZonePreview
      radius={radius}
      preset={TerrainPreset.Clear}
      board={tiles(radius, hexes)}
    />,
  );

const num = (element: Element, name: string) =>
  Number(element.getAttribute(name));

const ends = (line: Element) => ({
  from: { x: num(line, 'x1'), y: num(line, 'y1') },
  to: { x: num(line, 'x2'), y: num(line, 'y2') },
});

/** How closely two directions agree, 1 for the same one. */
const along = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y));

describe('the lines of a step down', () => {
  it.each([
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1],
  ])('lie on the side of the lower neighbour (%i, %i)', (q, r) => {
    drawMap([hexAt(0, 0, -1), hexAt(q, r, -3)]);
    const step = screen.getByTestId('step-0,0-' + `${q},${r}`);
    const towards = hexToPixel(q, r, 14);
    const { from, to } = ends(within(step).getByTestId('edge-2'));
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    expect(along(middle, towards)).toBeGreaterThan(0.99);
    // Both ends belong to one side of the hex, just inside it.
    expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeCloseTo(12.3, 1);
    for (const tick of within(step).getAllByTestId('tick')) {
      const { from: start, to: end } = ends(tick);
      const way = { x: end.x - start.x, y: end.y - start.y };
      // Out of the higher hex, into the lower one.
      expect(along(way, towards)).toBeGreaterThan(0.99);
      expect(along(start, towards)).toBeGreaterThan(0.8);
    }
  });

  it('are thin for one level, clearly thicker for two, black for more', () => {
    drawMap([hexAt(-2, 0, 1), hexAt(0, 0, 2), hexAt(2, -1, 5)]);
    const line = (step: number) => screen.getAllByTestId(`edge-${step}`)[0]!;
    const width = (step: number) => num(line(step), 'stroke-width');
    expect(width(1)).toBeLessThanOrEqual(1.5);
    expect(width(2)).toBeGreaterThanOrEqual(width(1) * 2);
    expect(width(3)).toBeGreaterThanOrEqual(width(2) * 1.5);
    expect(line(3)).toHaveAttribute('stroke', '#000');
  });
});

describe('the marks on the map', () => {
  const water = (level: number) => ({ type: TerrainType.Water, level });
  const ground = (type: TerrainType) => ({ type, level: 1 });
  const show = () =>
    drawMap([
      hexAt(0, 0, 0, water(0)),
      hexAt(1, 0, 0, water(1), ground(TerrainType.Ice)),
      hexAt(-1, 0, 0, ground(TerrainType.Ice)),
      hexAt(0, 1, 0, ground(TerrainType.Rough)),
      hexAt(0, -1, 0, ground(TerrainType.Rubble)),
    ]);
  const inMap = (id: string) =>
    within(screen.getByTestId('deployment-zone-svg')).getAllByTestId(id);

  it('draws three white dots in a ford', () => {
    show();
    const dots = inMap('ford-dots')[0]!.querySelectorAll('circle');
    expect(dots).toHaveLength(3);
    dots.forEach((dot) => expect(dot).toHaveAttribute('fill', '#fff'));
  });

  it('outlines ice over water and no other ice', () => {
    show();
    expect(inMap('ice-outline')).toHaveLength(1);
    expect(screen.getByTestId('hex-1-0')).toContainElement(
      inMap('ice-outline')[0]!,
    );
  });

  it('draws rough, rubble and cracked ice each its own way', () => {
    show();
    const drawing = (id: string) => inMap(id)[0]!.querySelectorAll('path')[1]!;
    expect(drawing('mark-rough').getAttribute('d')).toBeTruthy();
    expect(drawing('mark-rough').getAttribute('d')).not.toBe(
      drawing('mark-rubble').getAttribute('d'),
    );
    expect(drawing('mark-ice')).toHaveAttribute('stroke', '#fff');
    expect(inMap('mark-ice')).toHaveLength(2);
  });

  it('keeps the mark of a numbered hex clear of its level number', () => {
    render(
      <DeploymentZonePreview
        radius={2}
        preset={TerrainPreset.Clear}
        board={{
          ...board,
          hexes: [
            {
              coordinate: { q: 0, r: 0 },
              elevation: 1,
              features: [{ type: TerrainType.Rough, level: 1 }],
            },
          ],
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Levels' }));
    const map = screen.getByTestId('deployment-zone-svg');
    const number = within(map).getByText('1');
    const mark = within(map).getByTestId('mark-rough');
    const [, markY, scale] = mark
      .getAttribute('transform')!
      .match(/translate\(\S+ (\S+)\) scale\((\S+)\)/)!
      .map(Number);
    // The mark reaches 5 units below its middle; digits are 0.72 em tall.
    expect(markY! + 5 * scale!).toBeLessThan(
      Number(number.getAttribute('y')) -
        0.36 * Number(number.getAttribute('font-size')),
    );
  });

  it('closes one outline round each start row, with a mark in every hex', () => {
    drawMap([], 5);
    for (const side of ['player', 'opponent'] as const) {
      const seen = new Map<string, number>();
      for (const line of screen.getByTestId(`start-outline-${side}`).children) {
        for (const { x, y } of Object.values(ends(line))) {
          const at = `${x.toFixed(1)},${y.toFixed(1)}`;
          seen.set(at, (seen.get(at) ?? 0) + 1);
        }
      }
      // Every corner of a closed outline is shared by two of its lines.
      expect(new Set(seen.values())).toEqual(new Set([2]));
      const marks = screen.getAllByTestId(`start-mark-${side}`);
      expect(marks).toHaveLength(6);
      marks.forEach((mark) =>
        expect(mark.getAttribute('fill')).toMatch(/^rgb\(/),
      );
    }
  });
});

describe('the outline of a lopsided start area', () => {
  it('follows its rim only, with no line between two of its hexes', () => {
    const hexes = [
      { q: 0, r: 0 },
      { q: 0, r: 1 },
      { q: 1, r: -1 },
    ];
    render(
      <DeploymentZonePreview
        radius={2}
        preset={TerrainPreset.Clear}
        startsOn={() =>
          hexes.map((position) => ({ side: GameSide.Player, position }))
        }
      />,
    );
    const lines = Array.from(
      screen.getByTestId('start-outline-player').children,
    );
    // Three hexes of 6 edges, less the two joins counted from both sides.
    expect(lines).toHaveLength(14);
    for (const line of lines) {
      const { from, to } = ends(line);
      const touching = hexes.filter(({ q, r }) => {
        const { x, y } = hexToPixel(q, r, 14);
        return (
          Math.hypot((from.x + to.x) / 2 - x, (from.y + to.y) / 2 - y) < 13
        );
      });
      expect(touching).toHaveLength(1);
    }
  });
});

describe('inspecting a hex', () => {
  it('draws the map once and not again for a hex under the pointer', () => {
    const pictured = jest.mocked(model.pictureOf);
    const named = jest.mocked(model.hexName);
    pictured.mockClear();
    named.mockClear();
    render(
      <DeploymentZonePreview radius={5} preset={TerrainPreset.HeavyWoods} />,
    );
    expect(pictured).toHaveBeenCalledTimes(1);
    const drawn = named.mock.calls.length;
    fireEvent.mouseEnter(screen.getByTestId('hex-0-0'));
    fireEvent.mouseEnter(screen.getByTestId('hex-1-0'));
    expect(pictured).toHaveBeenCalledTimes(1);
    expect(named).toHaveBeenCalledTimes(drawn);
  });
});
