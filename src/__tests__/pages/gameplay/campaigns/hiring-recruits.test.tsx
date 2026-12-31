/**
 * Personnel & Hiring says where applicants come from, and waits for the star
 * map before it opens a market on a recorded system. Lives under src/__tests__
 * so Next does not treat the spec as a route.
 */
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import HiringPage from '@/pages/gameplay/campaigns/[id]/hiring';
import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

/** While set, the map counts as absent and arrives when this settles. */
let slow: Promise<void> | undefined;
jest.mock('@/lib/starmap/starMap', () => {
  const actual = jest.requireActual<typeof import('@/lib/starmap/starMap')>(
    '@/lib/starmap/starMap',
  );
  return {
    ...actual,
    isStarMapLoaded: () => !slow && actual.isStarMapLoaded(),
    loadStarMap: () => (slow ?? Promise.resolve()).then(actual.loadStarMap),
  };
});

const mockUpdateCampaign = jest.fn((_updates: unknown) => true);
let mockCampaign: ICampaign;

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => {
  const store = {
    getState: () => ({
      updateCampaign: mockUpdateCampaign,
      dayAdvanceInFlight: false,
    }),
  };
  return {
    ...jest.requireActual(
      '@/pages-modules/gameplay/campaigns/campaignPageShell',
    ),
    useCampaignPageShell: () => ({
      campaign: mockCampaign,
      breadcrumbs: [],
      isClient: true,
      isLoadingCampaign: false,
      store,
    }),
    renderPendingCampaignPage: () => null,
    getLoadedCampaign: () => mockCampaign,
    CampaignPageFrameFromShell: ({
      children,
    }: {
      children: React.ReactNode;
    }) => <>{children}</>,
  };
});

function campaignOf(
  patch: Partial<ICampaign>,
  limits = true,
  candidates = [{ ...SAMPLE_CANDIDATES[0], expirationDate: '3999-12-31' }],
): ICampaignWithCommand {
  const base = createCampaign('Gray Dawn', 'mercenary', {
    personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
    populationLimitsRecruits: limits,
  });
  return {
    ...base,
    currentDate: new Date('3025-06-15T00:00:00.000Z'),
    personnelMarket: candidates,
    ...patch,
  };
}

/** The page on `campaign`, once the star map has had its turn. */
async function open(campaign: ICampaign): Promise<void> {
  mockCampaign = campaign;
  resetCampaignStore();
  useCampaignStore().setState({ campaign: campaign as never });
  render(<HiringPage />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => mockUpdateCampaign.mockClear());

it.each([
  ['galatea', 'Applicants come from Galatea, 400 million people.'],
  [undefined, 'Applicants come from Terra, 8.9 billion people.'],
  ['brim', 'Few people live on Brim (7.3 million), so applicants are rare.'],
  [
    'alamagordo',
    'Few people live on Alamagordo (5,700), so applicants are rare.',
  ],
  ['aalzorg', 'Few people live on Aalzorg, so applicants are rare.'],
])('says where applicants come from on %s', async (currentSystemId, line) => {
  await open(campaignOf({ currentSystemId }));
  expect(await screen.findByText(line)).toBeInTheDocument();
});

it('says nothing with the option off', async () => {
  await open(campaignOf({ currentSystemId: 'galatea' }, false));
  expect(screen.queryByText(/Applicants|applicants/)).toBeNull();
});

it('says nobody applies on a journey, and the empty market agrees', async () => {
  await open(
    campaignOf(
      { currentSystemId: 'galatea', arrivesOn: '3025-06-20T00:00:00.000Z' },
      true,
      [],
    ),
  );
  expect(
    screen.getByText('Nobody applies while the company travels.'),
  ).toBeInTheDocument();
  expect(screen.getByTestId('command-empty')).toHaveTextContent(
    'New recruits arrive once the company lands.',
  );
  expect(screen.queryByText(/as days pass/)).toBeNull();
});

it('opens a market on a recorded system only once the map is there', async () => {
  let arrive = (): void => {};
  slow = new Promise((resolve) => {
    arrive = resolve;
  });
  const { personnelMarket: _none, ...unopened } = campaignOf({
    currentSystemId: 'brim',
  });
  await open(unopened);
  expect(mockUpdateCampaign).not.toHaveBeenCalled();
  slow = undefined;
  await act(async () => {
    arrive();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(mockUpdateCampaign).toHaveBeenCalledTimes(1);
});
