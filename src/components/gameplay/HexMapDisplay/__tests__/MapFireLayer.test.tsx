/** A burning hex and the smoke over a hex are marked on the board. */
import { render, screen } from '@testing-library/react';

import { TerrainType, type IHexTerrain } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { HexMapDisplay } from '../HexMapDisplay';

const board = (hexTerrain: readonly IHexTerrain[]) =>
  render(
    <HexMapDisplay
      size={hexagonOf(2)}
      tokens={[]}
      selectedHex={null}
      hexTerrain={hexTerrain}
    />,
  );

const woods = { type: TerrainType.LightWoods, level: 1 };

it('marks a burning wood, and light and heavy smoke', () => {
  board([
    {
      coordinate: { q: 1, r: 0 },
      elevation: 0,
      features: [woods, { type: TerrainType.Fire, level: 1 }],
    },
    {
      coordinate: { q: 0, r: 1 },
      elevation: 0,
      features: [{ type: TerrainType.Smoke, level: 1 }],
    },
    {
      coordinate: { q: 0, r: -1 },
      elevation: 0,
      features: [{ type: TerrainType.Smoke, level: 2 }],
    },
  ]);
  expect(
    screen
      .getByTestId('map-fire-1,0')
      .querySelector('[data-icon-name="flame"]'),
  ).not.toBeNull();
  expect(
    screen
      .getByTestId('map-smoke-0,1')
      .querySelector('[data-icon-name="smoke"]'),
  ).not.toBeNull();
  expect(
    screen.getByRole('img', { name: 'Light smoke at hex 0, 1' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('img', { name: 'Heavy smoke at hex 0, -1' }),
  ).toBeInTheDocument();
});

it('draws nothing over woods that do not burn', () => {
  board([{ coordinate: { q: 1, r: 0 }, elevation: 0, features: [woods] }]);
  expect(screen.queryByTestId('map-fire-layer')).toBeNull();
});
