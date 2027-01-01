/**
 * Tests: HexCell on the tabletop board. The whole cell rides the lifted
 * offset, the tile art draws around the local origin under one affine,
 * the native top polygon stays the hit path, side walls select their
 * upper tile, and legacy modes render as before.
 */

import { fireEvent, render, within } from '@testing-library/react';
import * as React from 'react';

import type { IHexTerrain, MapProjectionMode } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { HexCell } from '../HexCell';
import { generateHexesInRadius, hexPath, hexToPixel } from '../renderHelpers';
import {
  TabletopOccupiedContext,
  TabletopProjectionContext,
} from '../TabletopContext';
import { createTabletopProjection } from '../tabletopProjection';

const hexes = generateHexesInRadius(2);
const upper: IHexTerrain = {
  coordinate: { q: 0, r: 0 },
  elevation: 2,
  features: [{ type: TerrainType.LightWoods, level: 1 }],
};
const lookup = new Map([[coordToKey(upper.coordinate), upper]]);

function renderCell({
  projectionMode = 'tabletop',
  withProjection = true,
  showElevationBadge = true,
  onClick = jest.fn(),
}: {
  projectionMode?: MapProjectionMode;
  withProjection?: boolean;
  showElevationBadge?: boolean;
  onClick?: jest.Mock;
} = {}) {
  const projection = createTabletopProjection(hexes, lookup, 1);
  const cell = (
    <svg>
      <HexCell
        hex={upper.coordinate}
        terrain={upper}
        terrainLookup={lookup}
        isSelected={false}
        isHovered={false}
        isInAttackRange={false}
        isInPath={false}
        showCoordinate
        showElevationBadge={showElevationBadge}
        projectionMode={projectionMode}
        onClick={onClick}
        onMouseEnter={jest.fn()}
        onMouseLeave={jest.fn()}
      />
    </svg>
  );
  const view = render(
    withProjection ? (
      <TabletopProjectionContext.Provider value={projection}>
        <TabletopOccupiedContext.Provider value={new Set(['0,0'])}>
          {cell}
        </TabletopOccupiedContext.Provider>
      </TabletopProjectionContext.Provider>
    ) : (
      cell
    ),
  );
  return { ...view, projection, onClick };
}

describe('HexCell tabletop integration', () => {
  it('translates the entire cell by the lifted offset and draws the tile around the axial centre', () => {
    const { getByTestId, projection } = renderCell();
    const root = getByTestId('hex-0-0');
    const offset = projection.offset(upper.coordinate);
    expect(root.getAttribute('transform')).toBe(
      `translate(${offset.x} ${offset.y})`,
    );
    const tile = getByTestId('tabletop-tile-0-0');
    const { x, y } = hexToPixel(upper.coordinate);
    const ground = tile.querySelector('path[fill^="url(#ground-"]')!;
    expect(ground).toHaveAttribute('d', hexPath(x, y));
    expect(ground.closest('[transform]')).toBe(root);
    expect(tile).toHaveAttribute('data-tabletop-occupied', 'true');
    const scenery = within(tile).getByTestId('tabletop-scenery');
    expect(scenery.parentElement).toHaveAttribute(
      'transform',
      `translate(${x} ${y})`,
    );
    expect(scenery).toHaveAttribute('pointer-events', 'none');
    expect(scenery).toHaveAttribute('aria-hidden', 'true');
    expect(scenery.firstElementChild?.getAttribute('transform')).toBe(
      projection.upright,
    );
    expect(
      scenery.querySelector('use[href^="#tabletop-scenery-tree-"]'),
    ).not.toBeNull();
  });

  it('keeps the native top polygon as the hit path and lets walls select the upper tile', () => {
    const { getByTestId, onClick, container } = renderCell();
    const root = getByTestId('hex-0-0');
    const hitPath = root.querySelector('path[data-terrain]');
    expect(hitPath).toHaveAttribute('pointer-events', 'all');
    const tile = getByTestId('tabletop-tile-0-0');
    expect(tile).toHaveAttribute('pointer-events', 'none');
    const walls = getByTestId('tabletop-tile-walls');
    expect(walls).toHaveAttribute('pointer-events', 'visiblePainted');
    fireEvent.click(walls.querySelector('path') as Element);
    expect(onClick).toHaveBeenCalledWith(upper.coordinate);
    expect(container.querySelector('[data-testid^="terrain-art"]')).toBeNull();
  });

  it('shows the signed elevation label upright when the elevation toggle is on', () => {
    const { getByTestId, projection } = renderCell();
    const label = getByTestId('hex-elevation-label-0-0');
    expect(label).toHaveAttribute('data-elevation-label', '+2');
    expect(label).toHaveAttribute('data-projection-mode', 'tabletop');
    expect(
      label.closest('g[transform*="scale"]')?.getAttribute('transform'),
    ).toContain(projection.upright);
    expect(getByTestId('hex-terrain-label-0-0')).toBeInTheDocument();
  });

  it('omits the elevation label when the toggle is off', () => {
    const { queryByTestId } = renderCell({ showElevationBadge: false });
    expect(queryByTestId('hex-elevation-label-0-0')).toBeNull();
  });

  it('renders legacy top-down cells without tabletop art or offset', () => {
    const { getByTestId, queryByTestId } = renderCell({
      projectionMode: 'topDown',
      withProjection: false,
    });
    expect(getByTestId('hex-0-0').getAttribute('transform')).toBeNull();
    expect(queryByTestId('tabletop-tile-0-0')).toBeNull();
    expect(queryByTestId('tabletop-scenery')).toBeNull();
  });
});
