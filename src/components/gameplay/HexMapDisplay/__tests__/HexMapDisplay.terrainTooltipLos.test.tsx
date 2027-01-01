/** The hover tooltips state what a hex does to sight, as the LOS trace counts it. */
import { render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import {
  CompactTerrainRows,
  TerrainHoverTooltip,
} from '../HexMapDisplay.terrainTooltip';

const hex = (...features: [TerrainType, number][]) => ({
  coordinate: { q: 0, r: 0 },
  elevation: 0,
  features: features.map(([type, level]) => ({ type, level })),
});

describe('terrain tooltip line of sight', () => {
  it.each([
    [[[TerrainType.Clear, 0]], 'LOS: clear'],
    [[[TerrainType.LightWoods, 1]], 'LOS: +1 woods/smoke (blocks at 3)'],
    [[[TerrainType.HeavyWoods, 1]], 'LOS: +2 woods/smoke (blocks at 3)'],
    [[[TerrainType.Jungle, 3]], 'LOS: +3 woods/smoke (blocks at 3)'],
    [
      [
        [TerrainType.LightWoods, 1],
        [TerrainType.Smoke, 2],
      ],
      'LOS: +3 woods/smoke (blocks at 3)',
    ],
    [
      [[TerrainType.HeavyIndustrial, 1]],
      'LOS: +1 heavy industry (blocks at 3)',
    ],
    [[[TerrainType.PlantedField, 1]], 'LOS: +1 planted fields (blocks at 6)'],
    [
      [[TerrainType.Building, 2]],
      'LOS: building may block, depending on height',
    ],
  ] as [[TerrainType, number][], string][])(
    'reads %j as %s',
    (features, text) => {
      render(<TerrainHoverTooltip terrain={hex(...features)} />);
      expect(screen.getByTestId('hex-terrain-tooltip-los').textContent).toBe(
        text,
      );
    },
  );

  it('does not say one heavy woods hex blocks sight in the compact tooltip', () => {
    render(
      <CompactTerrainRows
        terrain={hex([TerrainType.HeavyWoods, 1])}
        testIdPrefix="t"
        terrainTestId="t-terrain"
        showCover
      />,
    );
    expect(screen.getByTestId('t-cover')).toHaveTextContent(
      'LOS: +2 woods/smoke (blocks at 3)',
    );
    expect(screen.queryByText(/Blocks LOS/)).not.toBeInTheDocument();
  });
});

it('calls a bunker a bunker, with its level and strength', () => {
  const bunker = {
    ...hex(),
    features: [
      {
        type: TerrainType.Building,
        level: 1,
        constructionFactor: 120,
        buildingId: 'bunker-0-0',
      },
    ],
  };
  const view = render(<TerrainHoverTooltip terrain={bunker} />);
  expect(
    screen.getByTestId('hex-terrain-tooltip-building-id'),
  ).toHaveTextContent(/^Bunker: level 1, CF 120$/);
  view.unmount();
  render(
    <CompactTerrainRows
      terrain={bunker}
      testIdPrefix="t"
      terrainTestId="t-terrain"
      showCover={false}
    />,
  );
  expect(screen.getByTestId('t-building-context')).toHaveTextContent(
    /^Bunker: level 1, CF 120$/,
  );
});
