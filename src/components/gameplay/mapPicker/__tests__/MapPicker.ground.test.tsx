import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { Landform, SiteWater } from '@/types/battlefield/SiteProfile';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import {
  battlefieldOf,
  GENERATOR_VERSION,
} from '@/utils/gameplay/battlefield/generate';

import { MapPicker } from '../MapPicker';

const AIR = 'The battle is fought in normal air.';

const show = (landform: Landform, water: SiteWater) => {
  const recipe = {
    site: trialSite(landform, water, { woods: 'usual', hills: 'usual' }),
    seed: 1,
    radius: 8,
    generatorVersion: GENERATOR_VERSION,
  } as const;
  const result = battlefieldOf(recipe, undefined);
  if (!result.ok) throw new Error('no map');
  render(
    <MapPicker
      value={{ recipe }}
      battlefield={{
        result,
        shown: result.battlefield,
        drawing: false,
        rewind: jest.fn(),
        retry: jest.fn(),
      }}
      onChange={jest.fn()}
      open
      onOpen={jest.fn()}
    />,
  );
  return screen
    .getByTestId(`legend-terrain-${TerrainType.Clear}`)
    .querySelector('polygon')!
    .getAttribute('fill');
};

it('draws a crater field as rock and says which air the battle has', () => {
  expect(show('crater_field', 'none')).not.toBe(
    TERRAIN_COLORS[TerrainType.Clear],
  );
  expect(screen.getByText(AIR)).toBeInTheDocument();
});

it('draws a plain as grass and says nothing of air', () => {
  expect(show('plain', 'none')).toBe(TERRAIN_COLORS[TerrainType.Clear]);
  expect(screen.queryByText(AIR)).toBeNull();
});
