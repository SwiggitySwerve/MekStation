import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import { PlanetTravelWarning } from '../PlanetTravelWarning';

const RARE = 'Few people live here, so applicants are rare.';

beforeAll(loadStarMap);

function show(
  systemId: string,
  options: Partial<ICampaign['options']> = {},
): void {
  const base = createCampaign('Gray Dawn', 'mercenary', {
    planetAffectsRepairs: true,
    populationLimitsRecruits: true,
    personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
  });
  render(
    <PlanetTravelWarning
      campaign={{
        ...base,
        currentDate: new Date('3050-06-15T00:00:00.000Z'),
        options: { ...base.options, ...options },
      }}
      systemId={systemId}
    />,
  );
}

const warning = () =>
  screen.queryByTestId('planet-travel-warning')?.textContent ?? null;

it.each([
  ['colmar', 'Repairs here take 1.5 times as long.'],
  [
    'trelleborg',
    `Repairs here take 1.5 times as long, in the open 2.25 times.${RARE}`,
  ],
  ['atria', 'Repairs in the open take 1.25 times as long here.'],
  ['aalzorg', RARE],
  // Heavy, but 7.3 million keeps nearly everyone.
  ['brim', 'Repairs here take 2 times as long, in the open 2.5 times.'],
  // Galatea is above 50 °C.
  ['galatea', 'Repairs in the open take 1.25 times as long here.'],
  ['andurien', null],
])('warns of %s: %s', (systemId, text) => {
  show(systemId);
  expect(warning()).toBe(text);
});

it('leaves repairs out with their option off', () => {
  show('trelleborg', { planetAffectsRepairs: false });
  expect(warning()).toBe(RARE);
});

it.each([
  { populationLimitsRecruits: false },
  { personnelMarketStyle: PersonnelMarketStyle.DISABLED },
])('leaves applicants out with %o', (options) => {
  show('aalzorg', options);
  expect(warning()).toBeNull();
});
