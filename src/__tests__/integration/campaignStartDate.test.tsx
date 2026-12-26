/**
 * A campaign begins on the date the player chose, and what is made with it
 * follows that date: hire dates, contracts, their factions and the markets.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ICampaign } from '@/types/campaign/Campaign';

import { ToastProvider } from '@/components/shared/Toast';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import {
  EMPLOYER_FACTIONS,
  employersOn,
} from '@/lib/campaign/contracts/contractMarketConstants';
import { generateUnitOffers } from '@/lib/campaign/markets/unitMarket';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { factionCodesOf } from '@/lib/starmap/factionNames';
import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import CreateCampaignPage from '@/pages-modules/gameplay/campaigns/create/CreateCampaignPage';
import { resetCampaignCreationSubmitState } from '@/pages-modules/gameplay/campaigns/create/CreateCampaignPage.submit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { campaignDateFrom } from '@/types/campaign/campaignStart';
import { CampaignType } from '@/types/campaign/CampaignType';

jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn().mockResolvedValue(true), query: {} }),
}));
jest.mock('@/services/units/listCampaignSavedDesigns', () => ({
  listCampaignSavedDesigns: jest.fn().mockResolvedValue([]),
}));

const press = (name: string | RegExp) =>
  userEvent.click(screen.getByRole('button', { name }));
const live = () => campaignStore().getState().campaign!;
const startOn = (
  day: string,
  type: CampaignType = CampaignType.MERCENARY,
): ICampaign =>
  createCampaign('Start', type, undefined, type, campaignDateFrom(day));

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignCreationSubmitState();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  jest
    .spyOn(usePilotStore.getState(), 'createPilots')
    .mockImplementation(async (list) => list.map((_, i) => `vault-${i + 1}`));
});

afterEach(() => jest.restoreAllMocks());

it('begins in the year picked on the first step', async () => {
  render(<CreateCampaignPage />, { wrapper: ToastProvider });
  expect(screen.getByLabelText('Start Date')).toHaveValue('3025-01-01');
  await userEvent.type(screen.getByLabelText(/Campaign Name/), 'Invasion');
  await press('3050 Clan Invasion');
  await press('Continue');
  await userEvent.click(screen.getByRole('button', { name: /Clan Touman/ }));
  await press('Continue');
  await press('Continue');
  await press('Add Pilot');
  await press('Continue');
  expect(screen.getByText(formatCampaignDate('3050-01-01'))).toBeVisible();
  await press('Create Campaign');

  const start = campaignDateFrom('3050-01-01');
  expect(live().currentDate).toEqual(start);
  expect(live().campaignStartDate).toEqual(start);
  expect(live().campaignType).toBe(CampaignType.CLAN);
  expect(useCampaignRosterStore.getState().pilots[0]?.hireDate).toEqual(start);
});

it('stops at a date no data covers and at a type that does not exist then', async () => {
  render(<CreateCampaignPage />, { wrapper: ToastProvider });
  await userEvent.type(screen.getByLabelText(/Campaign Name/), 'Early');
  const date = screen.getByLabelText('Start Date');
  await userEvent.clear(date);
  await press('Continue');
  expect(screen.getByText('Choose a start date.')).toBeVisible();

  await press('2781 Early Succession Wars');
  await press('Continue');
  await userEvent.click(screen.getByRole('button', { name: /Clan Touman/ }));
  await press('Continue');
  expect(screen.getByText(/The Clans do not exist before 2807/)).toBeVisible();
});

it.each(['3000-01-01', '3025-01-01', '3110-01-01', '3150-01-01'])(
  'has no contracts in %s with factions of another time',
  async (day) => {
    await loadStarMap();
    const campaign = startOn(day);
    const random = createKeyedRandom({ ...campaign, rngSeed: 7 }, 'contracts');
    const contracts = generateAtBContracts(campaign, 60, 0, 0, random);
    expect(contracts.length).toBeGreaterThan(0);
    const names = contracts.flatMap(({ employerId, targetId }) => [
      employerId,
      targetId,
    ]);
    // The mercenary commands hold no realm; their years are ours.
    const known = employersOn(campaign.currentDate);
    for (const name of new Set(names)) {
      const codes = factionCodesOf(name);
      expect([
        name,
        codes.length === 0
          ? known.includes(name)
          : codes.some((code) =>
              starMap().isFactionActive(code, campaign.currentDate),
            ),
      ]).toEqual([name, true]);
    }
  },
);

it('keeps every faction for the Clan Invasion and for a campaign on the real calendar', () => {
  expect(employersOn(campaignDateFrom('3050-01-01'))).toEqual(
    EMPLOYER_FACTIONS,
  );
  expect(employersOn(campaignDateFrom('2026-12-24'))).toEqual(
    EMPLOYER_FACTIONS,
  );
});

it.each([
  ['2781-01-01', CampaignType.MERCENARY],
  ['3025-01-01', CampaignType.MERCENARY],
  ['3025-01-01', CampaignType.CLAN],
  ['3152-01-01', CampaignType.HOUSE_COMMAND],
])('sells units of its time on %s to a %s company', (day, type) => {
  const campaign = { ...startOn(day, type), rngSeed: 7 };
  const offers = generateUnitOffers(
    campaign,
    createKeyedRandom(campaign, 'units'),
  );
  expect(offers.length).toBeGreaterThan(0);
  const year = Number(day.slice(0, 4));
  for (const { unitId } of offers) {
    const design = UNIT_MARKET_DESIGNS.find(({ id }) => id === unitId)!;
    expect(design.year).toBeLessThanOrEqual(year);
  }
});
