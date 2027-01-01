/** The infantry trench in every picture of a map, and its words.
 * @spec docs/features/playing-a-battle.md
 */
import { render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type { IHexTerrain } from '@/types/gameplay';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

import { BattlefieldPicture } from '../../BattlefieldPicture';
import { hexName, pictureOf } from '../../battlefieldPicture.model';
import { buildBoard3D } from '../../BattleView3D/battleView3d.model';
import { buildRoadGeometry } from '../../BattleView3D/roadGeometry';
import {
  CompactTerrainRows,
  TerrainHoverTooltip,
} from '../../HexMapDisplay/HexMapDisplay.terrainTooltip';
import {
  generateHexesInRadius,
  getTerrainFill,
} from '../../HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { TabletopTile } from '../../tabletop/TabletopTile';
import { surfaceKindFor } from '../../tabletop/TabletopTile.surface';
import { TerrainArtLayer } from '../TerrainArtLayer';
import { terrainCodeNeedsInscription } from '../TerrainCartography.model';
import { TRENCH_STROKES } from '../TrenchLine';

const hex = { q: 0, r: 0 };
const tile = (...types: TerrainType[]): IHexTerrain => ({
  coordinate: hex,
  elevation: 0,
  features: types.map((type) => ({ type, level: 1 })),
});
const trench = tile(TerrainType.Trench);
const dugInSand = tile(TerrainType.Sand, TerrainType.Trench);
const sand = tile(TerrainType.Sand);
const lookup = (terrain: IHexTerrain) => new Map([['0,0', terrain]]);

describe.each([
  [
    '2D map',
    (terrain: IHexTerrain) => (
      <TerrainArtLayer
        hex={hex}
        terrain={terrain}
        terrainLookup={lookup(terrain)}
      />
    ),
  ],
  [
    'Tabletop',
    (terrain: IHexTerrain) => (
      <TabletopTile
        hex={hex}
        terrain={terrain}
        terrainLookup={lookup(terrain)}
        projection={createTabletopProjection(
          generateHexesInRadius(1),
          lookup(terrain),
          0,
        )}
        occupied={false}
      />
    ),
  ],
])('the trench on the %s', (_label, art) => {
  it('is an amber line with a dark edge, and only where one is dug', () => {
    const view = render(<svg>{art(dugInSand)}</svg>);
    const strokes = Array.from(
      screen.getByTestId('trench-line').querySelectorAll('path'),
      (path) => path.getAttribute('stroke'),
    );
    expect(strokes).toEqual([TRENCH_STROKES[0].color, '#f59e0b']);
    view.rerender(<svg>{art(sand)}</svg>);
    expect(screen.queryByTestId('trench-line')).toBeNull();
  });
});

it('lies over the roofs of the 2D map, which would hide it', () => {
  const town = tile(TerrainType.Building, TerrainType.Trench);
  render(
    <svg>
      <TerrainArtLayer hex={hex} terrain={town} terrainLookup={lookup(town)} />
    </svg>,
  );
  const roofs = screen.getByTestId('terrain-secondary-0-0');
  expect(roofs.compareDocumentPosition(screen.getByTestId('trench-line'))).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

it('leaves the ground round the line its own colour', () => {
  expect(surfaceKindFor(dugInSand.features)).toEqual(
    surfaceKindFor(sand.features),
  );
  expect(surfaceKindFor(trench.features)).toEqual(surfaceKindFor([]));
  expect(getTerrainFill(trench)).toBe(TERRAIN_COLORS[TerrainType.Clear]);
  expect(getTerrainFill(dugInSand)).toBe(getTerrainFill(sand));
  // The line says it, so no code is written over the hex.
  expect(terrainCodeNeedsInscription(trench.features)).toBe(false);
});

it('is plain ground on the Orbit board, which does not draw it yet', () => {
  const middle = (terrain: IHexTerrain) => {
    const board = buildBoard3D(1, [terrain]);
    expect(buildRoadGeometry(board)).toEqual([]);
    const { terrain: _recorded, ...drawn } = board.hexes.find(
      ({ coordinate: { q, r } }) => q === 0 && r === 0,
    )!;
    return drawn;
  };
  expect(middle(dugInSand)).toEqual(middle(sand));
});

describe('the trench in the preview', () => {
  const drawn = (terrain: IHexTerrain) =>
    pictureOf(createGridFromHexTerrain(1, [terrain]));
  const middle = (terrain: IHexTerrain) =>
    drawn(terrain).hexes.find(({ q, r }) => q === 0 && r === 0)!;

  it('has its own mark and key entry beside those of the ground', () => {
    expect(middle(dugInSand)).toEqual({
      ...middle(sand),
      trench: true,
    });
    expect(drawn(dugInSand).key.map(({ label }) => label)).toEqual([
      'Clear',
      'Sand',
      'Trench',
    ]);
    expect(drawn(sand).key.map(({ label }) => label)).toEqual([
      'Clear',
      'Sand',
    ]);
  });

  it.each([
    [TerrainType.Road, 'Road'],
    [TerrainType.Pavement, 'Pavement'],
    [TerrainType.Bridge, 'Bridge'],
    [TerrainType.Building, 'Urban / Buildings'],
  ])('leaves the mark of %s beside its own', (type, label) => {
    const picture = drawn(tile(type, TerrainType.Trench));
    expect(hexName(middle(tile(type, TerrainType.Trench)))).toBe(
      `${label}, Trench`,
    );
    expect(picture.key.map((entry) => entry.label)).toEqual(
      expect.arrayContaining([label, 'Trench']),
    );
    render(<BattlefieldPicture picture={picture} label="Map" showLevels />);
    expect(screen.getByTestId(`mark-${type}`)).toBeInTheDocument();
    expect(screen.getByTestId('mark-trench')).toBeInTheDocument();
  });

  it('is drawn with a bunker and a rampart, each with its own name', () => {
    const bunker = {
      ...trench,
      features: [bunkerAt(0, 0), ...trench.features],
    };
    for (const [works, name, picture] of [
      ['bunker', 'Bunker', drawn(bunker)],
      [
        'rampart',
        'Rampart',
        pictureOf(createGridFromHexTerrain(1, [trench]), 'grass', [hex]),
      ],
    ] as const) {
      const dug = picture.hexes.find((h) => h.trench)!;
      expect(hexName(dug)).toBe(`${name}, Trench`);
      expect(picture.key.map(({ label }) => label)).toEqual(
        expect.arrayContaining([name, 'Trench']),
      );
      const view = render(<BattlefieldPicture picture={picture} label="Map" />);
      expect(screen.getByTestId(`mark-${works}`)).toBeInTheDocument();
      expect(screen.getByTestId('mark-trench')).toBeInTheDocument();
      view.unmount();
    }
  });

  it('is named, with the ground it is dug in', () => {
    expect(hexName(middle(trench))).toBe('Trench');
    expect(hexName(middle(dugInSand))).toBe('Sand, Trench');
    expect(hexName(middle(sand))).toBe('Sand');
  });

  it('is drawn on the map and in the key', () => {
    render(<BattlefieldPicture picture={drawn(trench)} label="Map" />);
    const [mark] = screen.getAllByTestId('mark-trench');
    expect(mark!.querySelectorAll('path')[1]).toHaveAttribute(
      'stroke',
      '#f59e0b',
    );
  });
});

it('says in the full and the compact tooltip what it does', () => {
  const text = 'Trench: Infantry +2 to Be Hit';
  const compact = (terrain: IHexTerrain) => (
    <CompactTerrainRows
      terrain={terrain}
      testIdPrefix="t"
      terrainTestId="t-terrain"
      showCover
    />
  );
  const view = render(<TerrainHoverTooltip terrain={trench} />);
  expect(screen.getByText(text)).toBeInTheDocument();
  view.rerender(compact(dugInSand));
  expect(screen.getByText(text)).toBeInTheDocument();
  view.rerender(compact(sand));
  expect(screen.queryByText(text)).toBeNull();
});
