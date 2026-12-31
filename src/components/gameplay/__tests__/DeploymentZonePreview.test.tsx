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
    const size = 'Radius 2 · 19 Hexes · Levels 0 to 2';
    expect(screen.getByText(size)).toBeInTheDocument();
    expect(screen.queryByTestId('deployment-zone-tooltip')).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId('hex-0-0'));
    expect(screen.getByTestId('deployment-zone-tooltip')).toHaveTextContent(
      'Heavy Woods · Level 2 · Hex (0, 0)',
    );
    expect(screen.queryByText(size)).toBeNull();
    fireEvent.mouseLeave(screen.getByTestId('hex-0-0'));
    expect(screen.getByText(size)).toBeInTheDocument();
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
    expect(group('ground')).not.toMatch(/Level|'Mechs/);
    expect(group('steps')).toMatch(/^Height Steps2 Levels: 'Mechs Only/);
    expect(screen.getByTestId('legend-levels')).toHaveTextContent('Low02High');
    expect(group('starts')).toBe(
      'StartsPlayer Start RowOpponent Start RowUnits start side by side on or near this row.',
    );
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
    const inks = {
      'text-gray-950': light('rgb(3, 7, 18)'),
      'text-white': light('rgb(255, 255, 255)'),
    };
    const cells = screen
      .getByTestId('legend-levels')
      .querySelectorAll('[style]');
    expect(cells).toHaveLength(levels.length);
    for (const cell of Array.from(cells)) {
      const [, ink] = Object.entries(inks).find(([name]) =>
        cell.classList.contains(name),
      )!;
      const fill = light((cell as HTMLElement).style.backgroundColor);
      const [dark, pale] = [fill, ink].sort((a, b) => a - b);
      expect((pale! + 0.05) / (dark! + 0.05)).toBeGreaterThanOrEqual(4.5);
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

  it('moves the rows when information is hidden after the map is drawn', () => {
    const of = (hiddenInformation: 'exact' | null) => (
      <DeploymentZonePreview
        radius={8}
        preset={TerrainPreset.Clear}
        serverStarts="compass"
        hiddenInformation={hiddenInformation}
      />
    );
    const { rerender } = render(of(null));
    expect(startRows('player').rows).toEqual([5]);
    rerender(of('exact'));
    expect(startRows('player').rows).toEqual([7]);
  });

  it('puts the row of hidden information before the convoy row', () => {
    show({
      radius: 6,
      mission: { kind: 'convoy', attacker: 'player' },
      hiddenInformation: 'exact',
    });
    expect(startRows('player').rows).toEqual([6]);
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
      radius: 6,
      terrain: TerrainPreset.Rough,
      mission: convoy,
    });
    show({
      radius: 6,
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
      expect(Math.hypot(way.x, way.y)).toBeCloseTo(3.2, 1);
    }
    // The ticks leave the edge at 0.3 and 0.7 of it, not at its corners.
    const [first, second] = within(step)
      .getAllByTestId('tick')
      .map((tick) => ends(tick).from);
    expect(Math.hypot(second!.x - first!.x, second!.y - first!.y)).toBeCloseTo(
      0.4 * 14,
      1,
    );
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
    // Large and ringed, so that a ford is not taken for ice on a phone.
    dots.forEach((dot) => {
      expect(num(dot, 'r')).toBeGreaterThanOrEqual(2.6);
      expect(num(dot, 'stroke-width')).toBeGreaterThanOrEqual(1.2);
    });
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

  it('shows a numbered hex its number only, at full size', () => {
    drawMap([hexAt(0, 0, 1, ground(TerrainType.Rough))]);
    fireEvent.click(screen.getByRole('button', { name: 'Levels' }));
    const map = within(screen.getByTestId('deployment-zone-svg'));
    expect(map.queryByTestId('mark-rough')).toBeNull();
    expect(map.getByText('1')).toHaveAttribute('font-size', '12');
  });

  it('draws rough and rubble quieter than the other marks', () => {
    show();
    for (const id of ['mark-rough', 'mark-rubble']) {
      const mark = inMap(id)[0]!;
      expect(mark.getAttribute('transform')).toContain('scale(0.8)');
      expect(mark.querySelectorAll('path')[1]).toHaveAttribute(
        'fill',
        '#6b7280',
      );
    }
  });

  it('keeps a start mark clear of a level number', () => {
    drawMap([hexAt(0, 5, 1)], 5);
    fireEvent.click(screen.getByRole('button', { name: 'Levels' }));
    const number = within(screen.getByTestId('deployment-zone-svg')).getByText(
      '1',
    );
    const mark = screen
      .getAllByTestId('start-mark-player')
      .find((m) => m.getAttribute('d')!.startsWith('M0 '))!;
    const top = Number(mark.getAttribute('d')!.split(/[ l]/)[1]);
    // Large enough to see beside the outline: 6 units high.
    expect(mark.getAttribute('d')).toContain('l4 3-4 3-4-3z');
    // Digits reach 0.36 em below their middle, and their halo 1.25 more.
    expect(top).toBeGreaterThan(
      num(number, 'y') + 0.36 * num(number, 'font-size') + 1.25,
    );
  });

  it('leaves the ground of a start hex in its own colour', () => {
    drawMap([hexAt(0, 5, 0, water(2))], 5);
    const hex = screen.getByTestId('hex-0-5');
    expect(hex.querySelectorAll('polygon')).toHaveLength(1);
    const sample = screen
      .getByTestId('legend-zone-player')
      .querySelectorAll('polygon');
    expect(sample[sample.length - 1]).toHaveAttribute('fill', 'none');
  });

  it('draws the start mark of the key where the map draws it', () => {
    drawMap([], 5);
    const top = (mark: Element) =>
      Number(mark.getAttribute('d')!.split(/[ l]/)[1]);
    const onMap = screen
      .getAllByTestId('start-mark-player')
      .find((mark) => mark.getAttribute('d')!.startsWith('M0 '))!;
    const inKey = screen
      .getByTestId('legend-zone-player')
      .querySelector('path')!;
    expect(top(inKey)).toBeCloseTo(top(onMap) - hexToPixel(0, 5, 14).y, 5);
    expect(inKey.getAttribute('d')!.replace(/^M\S+ [^l]+/, '')).toBe(
      onMap.getAttribute('d')!.replace(/^M\S+ [^l]+/, ''),
    );
  });

  it('keeps each side its own colour and its own end of the map', () => {
    drawMap([], 5);
    for (const [side, colour, sign] of [
      ['player', 'rgb(59, 130, 246)', 1],
      ['opponent', 'rgb(239, 68, 68)', -1],
    ] as const) {
      const outline = screen.getByTestId(`start-outline-${side}`);
      expect(outline).toHaveAttribute('stroke', colour);
      expect(num(outline, 'stroke-width')).toBeGreaterThanOrEqual(2.5);
      for (const line of outline.children)
        expect(Math.sign(num(line, 'y1'))).toBe(sign);
      for (const mark of screen.getAllByTestId(`start-mark-${side}`)) {
        expect(mark).toHaveAttribute('fill', colour);
        expect(Math.sign(Number(mark.dataset.row))).toBe(sign);
      }
      const sample = screen.getByTestId(`legend-zone-${side}`);
      expect(sample.querySelector('path')).toHaveAttribute('fill', colour);
      expect(sample.querySelectorAll('polygon')[1]).toHaveAttribute(
        'stroke',
        colour,
      );
    }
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

describe('the hex under the pointer', () => {
  const centre = (polygon: Element) => {
    const points = polygon
      .getAttribute('points')!
      .split(' ')
      .map((pair) => pair.split(',').map(Number));
    const mean = (axis: number) =>
      points.reduce((sum, point) => sum + point[axis]!, 0) / points.length;
    return { x: mean(0), y: mean(1) };
  };

  it('is outlined in a colour of its own, on a layer above the map', () => {
    drawMap([hexAt(0, 0, 3), hexAt(1, -1, 0)]);
    expect(screen.queryByTestId('inspected-outline')).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId('hex-1--1'));
    const outline = screen.getByTestId('inspected-outline');
    const { x, y } = hexToPixel(1, -1, 14);
    expect(centre(outline).x).toBeCloseTo(x, 1);
    expect(centre(outline).y).toBeCloseTo(y, 1);
    const map = screen.getByTestId('deployment-zone-svg');
    expect(map).not.toContainElement(outline);
    expect(outline.closest('svg')!.getAttribute('viewBox')).toBe(
      map.getAttribute('viewBox'),
    );
    const colour = outline.getAttribute('stroke')!;
    expect(map.querySelector(`[stroke="${colour}"]`)).toBeNull();
    fireEvent.mouseLeave(screen.getByTestId('hex-1--1'));
    expect(screen.queryByTestId('inspected-outline')).toBeNull();
  });
});

describe('the Levels button where it cannot help', () => {
  /** The map is laid out `width` by `height` pixels on the page. */
  const laidOut = (width: number, height: number) => {
    window.ResizeObserver = class {
      constructor(private readonly told: ResizeObserverCallback) {}
      observe() {
        this.told(
          [{ contentRect: { width, height } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    };
  };
  const before = window.ResizeObserver;
  afterEach(() => {
    window.ResizeObserver = before;
  });

  it('is off on a flat map, with that as its reason', () => {
    render(<DeploymentZonePreview radius={5} preset={TerrainPreset.Clear} />);
    const button = screen.getByRole('button', {
      name: 'Levels: All Level 0',
    });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Levels: All Level 0');
    expect(button).toHaveAccessibleDescription('All Level 0');
    expect(screen.getByText('Radius 5 · 91 Hexes · Level 0')).toBeVisible();
  });

  it('is off, and no number shows, where a hex is too small for one', () => {
    laidOut(292, 334);
    drawMap([hexAt(0, 0, 1)], 17);
    const button = screen.getByRole('button', {
      name: 'Levels: Hexes Too Small for Numbers',
    });
    expect(button).toBeDisabled();
    expect(
      within(screen.getByTestId('deployment-zone-svg')).queryByText('1'),
    ).toBeNull();
  });

  it('takes the numbers away when the map becomes too large for them', () => {
    laidOut(292, 334);
    const of = (radius: number) => (
      <DeploymentZonePreview
        radius={radius}
        preset={TerrainPreset.Clear}
        board={tiles(radius, [hexAt(0, 0, 1)])}
      />
    );
    const { rerender } = render(of(8));
    fireEvent.click(screen.getByRole('button', { name: 'Levels' }));
    const map = () => within(screen.getByTestId('deployment-zone-svg'));
    expect(map().getByText('1')).toBeInTheDocument();
    rerender(of(17));
    expect(map().queryByText('1')).toBeNull();
    expect(screen.getByRole('button', { name: /^Levels/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('works where a hex has room for its number', () => {
    laidOut(292, 334);
    drawMap([hexAt(0, 0, 1)], 8);
    const button = screen.getByRole('button', { name: 'Levels' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(
      within(screen.getByTestId('deployment-zone-svg')).getByText('1'),
    ).toBeInTheDocument();
  });
});

describe('the words round the map', () => {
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
  const starts = () => screen.getByTestId('key-group-starts').textContent;

  it('says why hidden information moves the start rows', () => {
    show({ hiddenInformation: 'exact' });
    expect(starts()).toContain(
      'Hidden Information starts both sides near the edge.',
    );
    expect(starts()).not.toContain(
      'Units start side by side on or near this row.',
    );
  });

  it('says nothing of rows where the start hexes are known', () => {
    show({
      startsOn: () => [{ side: GameSide.Player, position: { q: 0, r: 0 } }],
    });
    expect(starts()).not.toContain('row.');
  });

  it('gives the lowest and highest level with the size', () => {
    drawMap([hexAt(0, 0, -2), hexAt(1, 0, 4)]);
    expect(
      screen.getByText('Radius 2 · 19 Hexes · Levels -2 to 4'),
    ).toBeInTheDocument();
  });

  it('puts the starts first in the key and the button with the map', () => {
    show({
      startsOn: () => [{ side: GameSide.Player, position: { q: 0, r: 0 } }],
    });
    const groups = screen
      .getAllByTestId(/^key-group-/)
      .map((group) => group.dataset.testid);
    expect(groups).toEqual([
      'key-group-starts',
      'key-group-steps',
      'key-group-ground',
    ]);
    const column = screen.getByTestId('map-column');
    expect(column).toContainElement(
      screen.getByRole('button', { name: /^Levels/ }),
    );
    expect(column).toContainElement(screen.getByTestId('deployment-zone-svg'));
    // No wider than the map and the key need.
    expect(
      screen.getByTestId('deployment-zone-preview').parentElement!.style
        .maxWidth,
    ).toContain('100dvh');
  });
});
