/** The rampart in every picture of a map, and its words.
 * @spec docs/features/playing-a-battle.md
 */
import { render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type { IHexTerrain } from '@/types/gameplay';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';

import { hexName, pictureOf } from '../../battlefieldPicture.model';
import { buildBoard3D } from '../../BattleView3D/battleView3d.model';
import { stackArtFor } from '../../HexMapDisplay/HexMapDisplay.boardSurround';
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

const hex = { q: 0, r: 0 };
const tile = (...types: TerrainType[]): IHexTerrain => ({
  coordinate: hex,
  elevation: 1,
  features: types.map((type) => ({
    type,
    level: type === TerrainType.Clear ? 0 : 1,
  })),
});
const bank = tile(TerrainType.Rampart);
const clear = tile(TerrainType.Clear);
const lookup = (terrain: IHexTerrain) => new Map([['0,0', terrain]]);

const flat = (terrain: IHexTerrain) => (
  <TerrainArtLayer
    hex={hex}
    terrain={terrain}
    terrainLookup={lookup(terrain)}
  />
);
const tabletop = (terrain: IHexTerrain) => (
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
);

describe.each([
  ['2D map', flat],
  ['Tabletop', tabletop],
])('the rampart on the %s', (_label, art) => {
  it('is the bank of the preview, and the hex is else as clear ground', () => {
    const view = render(<svg>{art(bank)}</svg>);
    const mark = screen.getByTestId('rampart-bank');
    expect(mark.querySelector('path')).toHaveAttribute('fill', '#f59e0b');
    mark.remove();
    const drawn = view.container.innerHTML;
    view.unmount();
    const plain = render(<svg>{art(clear)}</svg>);
    expect(screen.queryByTestId('rampart-bank')).toBeNull();
    expect(drawn).toBe(plain.container.innerHTML);
  });

  it('stays when the hex burns, smokes or is broken up', () => {
    for (const more of [
      TerrainType.Fire,
      TerrainType.Smoke,
      TerrainType.Rough,
      TerrainType.Mud,
    ]) {
      const view = render(<svg>{art(tile(TerrainType.Rampart, more))}</svg>);
      expect(screen.getByTestId('rampart-bank')).toBeInTheDocument();
      view.unmount();
    }
  });

  it('lies under the line of a trench', () => {
    render(<svg>{art(tile(TerrainType.Rampart, TerrainType.Trench))}</svg>);
    expect(
      screen
        .getByTestId('rampart-bank')
        .compareDocumentPosition(screen.getByTestId('trench-line')),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

it('leaves the ground round the bank, and beyond the board, its own', () => {
  expect(surfaceKindFor(bank.features)).toEqual(surfaceKindFor(clear.features));
  expect(getTerrainFill(bank)).toBe(TERRAIN_COLORS[TerrainType.Clear]);
  expect(stackArtFor(bank)).toEqual(stackArtFor(clear));
  // The bank says it, so no code is written over the hex.
  expect(terrainCodeNeedsInscription(bank.features)).toBe(false);
});

it('is plain ground on the Orbit board, which does not draw it yet', () => {
  const middle = (terrain: IHexTerrain) => {
    const {
      terrain: _recorded,
      terrainType,
      ...drawn
    } = buildBoard3D(1, [terrain]).hexes.find(
      ({ coordinate: { q, r } }) => q === 0 && r === 0,
    )!;
    return { drawn, terrainType };
  };
  expect(middle(bank).drawn).toEqual(middle(clear).drawn);
});

it('is named in the preview and in the tooltip', () => {
  const [middle] = pictureOf(createGridFromHexTerrain(1, [bank])).hexes.filter(
    ({ q, r }) => q === 0 && r === 0,
  );
  expect(hexName(middle!)).toBe('Rampart');
  // Its height is that of the hex, drawn as on clear ground.
  const [bare] = pictureOf(createGridFromHexTerrain(1, [clear])).hexes.filter(
    ({ q, r }) => q === 0 && r === 0,
  );
  expect(middle).toEqual({ ...bare, works: 'rampart' });
  const view = render(
    <CompactTerrainRows
      terrain={bank}
      testIdPrefix="t"
      terrainTestId="t-terrain"
      showCover
    />,
  );
  expect(screen.getByTestId('t-terrain')).toHaveTextContent(
    'Rampart · Elevation +1',
  );
  const named = view.container.textContent;
  // And it is only a name: the rows under it are those of clear ground.
  view.rerender(
    <CompactTerrainRows
      terrain={clear}
      testIdPrefix="t"
      terrainTestId="t-terrain"
      showCover
    />,
  );
  expect(named).toBe(view.container.textContent!.replace('Clear', 'Rampart'));
  view.rerender(<TerrainHoverTooltip terrain={bank} />);
  expect(screen.getByText(/rampart/)).toHaveTextContent('Terrain: rampart');
});
