/**
 * Personnel & Hiring says where applicants come from, and waits for the star
 * map before it opens a market on a recorded system. Lives under src/__tests__
 * so Next does not treat the spec as a route.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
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

const MORE = 'Travel to a bigger world to find more.';
/** The line above the market, its link included. */
const originText = (): string | null =>
  screen.queryByTestId('recruit-origin')?.textContent ?? null;

it.each([
  ['galatea', 'Applicants come from Galatea, 400 million people.'],
  [undefined, 'Applicants come from Terra, 8.9 billion people.'],
  // 670,000 on Simpson Desert itself, the rest on Keats's Harvest.
  [
    'simpson-desert',
    'Applicants come from Simpson Desert, 250 million people.',
  ],
  // 7.3 million keeps nearly everyone.
  ['brim', 'Applicants come from Brim, 7.3 million people.'],
  [
    'alamagordo',
    `Few people live on Alamagordo (5,700), so applicants are rare. ${MORE}`,
  ],
  ['aalzorg', `Aalzorg is abandoned, so applicants are very rare. ${MORE}`],
  // A held world with no count on file is not an empty one.
  [
    'appian',
    `No population is recorded for Appian, so applicants are very rare. ${MORE}`,
  ],
])('says where applicants come from on %s', async (currentSystemId, line) => {
  await open(campaignOf({ currentSystemId }));
  expect(originText()).toBe(line);
});

it('leads from a world with few people to the star map', async () => {
  const campaign = campaignOf({ currentSystemId: 'aalzorg' });
  await open(campaign);
  const link = screen.getByRole('link', { name: MORE });
  expect(link).toHaveAttribute(
    'href',
    `/gameplay/campaigns/${campaign.id}/starmap`,
  );
  // As the dashboard's links look.
  expect(link).toHaveClass('text-sky-400', 'hover:text-sky-200');
  expect(link.className).not.toContain('underline');
});

it('makes the star map the next step where nobody lives', async () => {
  const campaign = campaignOf({ currentSystemId: 'aalzorg' }, true, []);
  await open(campaign);
  expect(
    screen.getByRole('link', { name: 'Go to the Starmap' }),
  ).toHaveAttribute('href', `/gameplay/campaigns/${campaign.id}/starmap`);
  expect(screen.queryByRole('link', { name: MORE })).toBeNull();
  expect(
    screen.queryByRole('link', { name: 'Go to the Dashboard' }),
  ).toBeNull();
});

it('keeps both ways on a world of few people', async () => {
  await open(campaignOf({ currentSystemId: 'alamagordo' }, true, []));
  expect(screen.getByRole('link', { name: MORE })).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Go to the Dashboard' }),
  ).toBeInTheDocument();
});

it('keeps the candidates of an opened market under the failed map', async () => {
  slow = Promise.reject(new Error('offline'));
  slow.catch(() => {});
  await open(campaignOf({ currentSystemId: 'brim' }));
  expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument();
  expect(screen.getByTestId('hiring-panel-grid')).toBeInTheDocument();
  slow = undefined;
});

it('hides the empty market of an opened one under the failed map', async () => {
  slow = Promise.reject(new Error('offline'));
  slow.catch(() => {});
  await open(campaignOf({ currentSystemId: 'brim' }, true, []));
  expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument();
  expect(screen.queryByTestId('command-empty')).toBeNull();
  slow = undefined;
});

it.each([
  ['aalzorg', MORE],
  ['alamagordo', 'New recruits are rare here.'],
  ['brim', 'New recruits arrive as days pass.'],
])('words the empty market on %s', async (currentSystemId, text) => {
  await open(campaignOf({ currentSystemId }, true, []));
  expect(screen.getByTestId('command-empty')).toHaveTextContent(text);
});

it('keeps the line off the first group', async () => {
  await open(campaignOf({ currentSystemId: 'galatea' }));
  expect(screen.getByTestId('recruit-origin')).toHaveClass('mb-3', 'pb-2');
});

it('says nothing about applicants while hiring is off', async () => {
  const campaign = campaignOf({ currentSystemId: 'galatea' }, true, []);
  const options = {
    ...(campaign.options as object),
    personnelMarketStyle: PersonnelMarketStyle.DISABLED,
  };
  await open({ ...campaign, options } as typeof campaign);
  expect(screen.getByText('Hiring Is Off')).toBeInTheDocument();
  expect(originText()).toBeNull();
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
    screen.getByText('No new applicants while the company travels.'),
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

it('says recruits arrive as days pass on a journey with the option off', async () => {
  await open(
    campaignOf(
      { currentSystemId: 'galatea', arrivesOn: '3025-06-20T00:00:00.000Z' },
      false,
      [],
    ),
  );
  expect(screen.getByTestId('command-empty')).toHaveTextContent(
    'New recruits arrive as days pass.',
  );
});

it('says the star map failed instead of an empty market, and tries again', async () => {
  slow = Promise.reject(new Error('offline'));
  slow.catch(() => {});
  const { personnelMarket: _none, ...unopened } = campaignOf({
    currentSystemId: 'brim',
  });
  await open(unopened);
  expect(
    screen.getByText(/The star map could not be loaded/),
  ).toBeInTheDocument();
  expect(screen.queryByTestId('command-empty')).toBeNull();
  expect(mockUpdateCampaign).not.toHaveBeenCalled();
  slow = undefined;
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(screen.queryByText(/could not be loaded/)).toBeNull();
  expect(mockUpdateCampaign).toHaveBeenCalledTimes(1);
});

it('says hiring is off, not that the map failed, with the market off', async () => {
  slow = Promise.reject(new Error('offline'));
  slow.catch(() => {});
  const { personnelMarket: _none, ...unopened } = campaignOf({
    currentSystemId: 'brim',
  });
  await open({
    ...unopened,
    options: {
      ...unopened.options,
      personnelMarketStyle: PersonnelMarketStyle.DISABLED,
    },
  });
  expect(screen.getByText('Hiring Is Off')).toBeInTheDocument();
  slow = undefined;
});
