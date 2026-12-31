import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { bayRefusal } from '@/lib/campaign/facilities/repairBays';
import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import {
  AtBContractType,
  CONTRACT_TYPE_DEFINITIONS,
} from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';
import { createContract } from '@/types/campaign/Mission';

import { PlanetTravelWarning } from '../PlanetTravelWarning';

const RARE = 'Few people live here, so applicants are rare.';

beforeAll(loadStarMap);

function show(
  systemId: string,
  options: Partial<ICampaign['options']> = {},
  date = '3050-06-15',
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
        currentDate: new Date(`${date}T00:00:00.000Z`),
        options: { ...base.options, ...options },
      }}
      systemId={systemId}
    />,
  );
}

const warning = () =>
  screen.queryByTestId('planet-travel-warning')?.textContent ?? null;

const OPEN = 'on raids and guerrilla contracts';

it.each([
  ['colmar', 'Repairs here take 1.5 times as long.'],
  [
    'trelleborg',
    `Repairs here take 1.5 times as long, 2.25 times ${OPEN}.${RARE}`,
  ],
  ['atria', `Repairs here take 1.25 times as long ${OPEN}.`],
  ['aalzorg', 'Aalzorg is abandoned, so applicants are very rare.'],
  // A held world with no count on file.
  [
    'appian',
    'No population is recorded for Appian, so applicants are very rare.',
  ],
  ['alamagordo', RARE],
  // Heavy, but 7.3 million keeps nearly everyone.
  ['brim', `Repairs here take 2 times as long, 2.5 times ${OPEN}.`],
  ['galatea', `Repairs here take 1.25 times as long ${OPEN}.`],
  ['andurien', null],
])('warns of %s: %s', (systemId, text) => {
  show(systemId);
  expect(warning()).toBe(text);
});

/** Why the sentences name no rented bay: none is for rent in the open. */
it.each(
  Object.values(AtBContractType).filter((type) =>
    ['raid', 'guerrilla'].includes(CONTRACT_TYPE_DEFINITIONS[type].group),
  ),
)('rents no repair bay on %s', (atbContractType) => {
  const base = createCampaign('Gray Dawn', 'mercenary', {
    rentedRepairBayPrice: 1000,
  });
  const contract = createContract({
    id: 'c',
    name: 'c',
    employerId: 'Davion',
    targetId: 'Kurita',
    status: MissionStatus.ACTIVE,
  });
  expect(
    bayRefusal({
      ...base,
      missions: new Map([['c', { ...contract, atbContractType }]]),
    }),
  ).toMatch(/only without a contract or on garrison/);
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

/** 670,000 live on Simpson Desert itself, 232 million on Keats's Harvest. */
it('calls no applicants rare where the rest of the system is full', () => {
  show('simpson-desert', {}, '3025-06-15');
  expect(warning()).toBeNull();
});

const FULL = 'Enough people live here, so applicants are not rare.';
const recruits = () =>
  screen.queryByTestId('planet-recruits')?.textContent ?? null;

it.each(['galatea', 'andurien'])(
  'says that %s has people enough to hire from',
  (systemId) => {
    show(systemId);
    expect(recruits()).toBe(FULL);
  },
);

it.each(['aalzorg', 'appian', 'alamagordo'])(
  'does not say it of %s, where applicants are rare',
  (systemId) => {
    show(systemId);
    expect(recruits()).toBeNull();
  },
);

it('says nothing of applicants where population does not limit them', () => {
  show('galatea', { populationLimitsRecruits: false });
  expect(recruits()).toBeNull();
});
