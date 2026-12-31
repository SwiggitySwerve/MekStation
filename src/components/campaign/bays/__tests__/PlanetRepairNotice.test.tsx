import { render, screen } from '@testing-library/react';
import React from 'react';

import type * as repairSites from '@/lib/campaign/maintenance/repairSite';
import type { ICampaign } from '@/types/campaign/Campaign';

import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';

import { PlanetRepairNotice } from '../PlanetRepairNotice';

/** Sites by unit, to stand two units in different places. */
const mockSites: Record<string, number> = {};
jest.mock('@/lib/campaign/maintenance/repairSite', () => {
  const actual = jest.requireActual<typeof repairSites>(
    '@/lib/campaign/maintenance/repairSite',
  );
  return {
    ...actual,
    repairSite: (campaign: ICampaign, unitId: string) =>
      unitId in mockSites
        ? { name: 'Site', modifier: mockSites[unitId] }
        : actual.repairSite(campaign, unitId),
  };
});

const units = [
  { unitId: 'atlas', unitName: 'Atlas' },
  { unitId: 'locust', unitName: 'Locust' },
];

function company(currentSystemId: string, option = true): ICampaign {
  const base = createCampaign('Gray Dawn', 'mercenary');
  return {
    ...base,
    currentDate: new Date('3050-06-15T00:00:00.000Z'),
    currentSystemId,
    options: {
      ...base.options,
      planetAffectsRepairs: option,
      checkMaintenance: true,
    },
  };
}

const line = () => screen.queryByTestId('planet-repair-notice');

beforeAll(loadStarMap);

it('says what the planet costs', () => {
  render(<PlanetRepairNotice campaign={company('colmar')} units={units} />);
  expect(line()).toHaveTextContent(
    'Repairs on Colmar take 1.5 times as long: high gravity. Maintenance rolls need 2 higher.',
  );
});

it('leaves maintenance out while nobody checks it', () => {
  const campaign = company('colmar');
  render(
    <PlanetRepairNotice
      campaign={{
        ...campaign,
        options: { ...campaign.options, checkMaintenance: false },
      }}
      units={units}
    />,
  );
  expect(line()).toHaveTextContent(
    /^Repairs on Colmar take 1.5 times as long: high gravity\.$/,
  );
});

it.each([
  ['nothing applies', company('andurien'), units],
  ['the option is off', company('colmar', false), units],
  ['there is no unit', company('colmar'), []],
])('says nothing when %s', (_name, campaign, roster) => {
  render(<PlanetRepairNotice campaign={campaign} units={roster} />);
  expect(line()).toBeNull();
});

it('says which units each line is for when their places differ', () => {
  Object.assign(mockSites, { atlas: 1, locust: 0 });
  render(<PlanetRepairNotice campaign={company('trelleborg')} units={units} />);
  expect(line()).toHaveTextContent(
    'Repairs for Atlas on Trelleborg take 2.25 times as long: high gravity, toxic air, very high pressure and extreme cold. Maintenance rolls need 6 higher.',
  );
  expect(line()).toHaveTextContent(
    'Repairs for Locust on Trelleborg take 1.5 times as long: high gravity. Maintenance rolls need 2 higher.',
  );
});

it('says it once for every unit in the same place', () => {
  Object.assign(mockSites, { atlas: 1, locust: 1 });
  render(<PlanetRepairNotice campaign={company('trelleborg')} units={units} />);
  expect(line()).toHaveTextContent(
    /^Repairs on Trelleborg take 2.25 times as long: high gravity, toxic air, very high pressure and extreme cold\. Maintenance rolls need 6 higher\.$/,
  );
});
