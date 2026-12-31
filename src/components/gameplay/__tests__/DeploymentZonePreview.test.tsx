/** @spec docs/features/playing-a-battle.md */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IImportedBoard } from '@/types/encounter';

import { TerrainPreset } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createGridFromTerrainPreset } from '@/utils/gameplay/sessionTerrain';
import { getPrimaryTerrainFeatureFromTerrainTag } from '@/utils/gameplay/terrainMovementCost';

import { DeploymentZonePreview } from '../DeploymentZonePreview';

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

  it('shows the inspected hex above the map and clears it on leaving', () => {
    preview();
    expect(screen.queryByTestId('deployment-zone-tooltip')).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId('hex-0-0'));
    const line = screen.getByTestId('deployment-zone-tooltip');
    expect(line).toHaveTextContent('Heavy Woods · Level 2 · Hex (0, 0)');
    expect(
      line.compareDocumentPosition(screen.getByTestId('deployment-zone-svg')),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.mouseLeave(screen.getByTestId('hex-0-0'));
    expect(screen.queryByTestId('deployment-zone-tooltip')).toBeNull();
  });

  it('shows the level of each hex when the Levels button is on', () => {
    preview();
    const button = screen.getByRole('button', { name: 'Levels' });
    const onHill = () =>
      within(screen.getByTestId('deployment-zone-svg')).queryByText('2');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(onHill()).toBeNull();
    expect(screen.queryByTestId('legend-levels')).toBeNull();

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(onHill()).toBeInTheDocument();
    expect(screen.getByTestId('legend-levels')).toHaveTextContent('02');
  });

  it('draws one edge for each step down and keys what is on the map', () => {
    preview();
    expect(screen.getAllByTestId('edge-2')).toHaveLength(6);
    expect(screen.queryByTestId('edge-1')).toBeNull();
    expect(screen.getByTestId('legend-edge-2')).toHaveTextContent(
      '2 Levels: No Vehicles',
    );
    expect(screen.getByTestId('legend-terrain-water-2')).toHaveTextContent(
      'Water, Depth 2',
    );
    expect(screen.queryByTestId('legend-edge-1')).toBeNull();
    expect(screen.queryByTestId('legend-ford')).toBeNull();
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
