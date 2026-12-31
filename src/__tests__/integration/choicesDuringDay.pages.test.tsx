/**
 * A choice made while the campaign day is being saved is refused, and the page
 * the player made it on says why.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISalvageCandidate } from '@/types/campaign/Salvage';

import FinancesPage from '@/pages/gameplay/campaigns/[id]/finances';
import RepairBayPage from '@/pages/gameplay/campaigns/[id]/repair-bay';
import SalvagePage from '@/pages/gameplay/campaigns/[id]/salvage';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { DamageLevel } from '@/types/campaign/Salvage';

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => {
  const mock = jest
    .requireActual('./campaignPageShell.test-helpers')
    .campaignPageShellMock();
  return {
    ...mock,
    useCampaignPageShell: () => ({ ...mock.useCampaignPageShell(), query: {} }),
    renderCampaignBaySaveError: () => null,
  };
});

const WAIT = 'Wait for the campaign clock to finish advancing.';
const live = (): ICampaign => campaignStore().getState().campaign!;

const ticket = (ticketId: string): IRepairTicket => ({
  ticketId,
  unitId: 'unit-1',
  kind: 'armor',
  location: 'CT',
  expectedHours: 6,
  partsRequired: [],
  source: 'combat',
  matchId: 'match-1',
  createdAt: '3025-01-01T00:00:00.000Z',
  status: 'queued',
});

const part: ISalvageCandidate = {
  source: 'part',
  unitId: 'enemy-1',
  designation: 'AC/20',
  destroyedFromBattle: 'match-1',
  finalStatus: 'destroyed',
  damageLevel: DamageLevel.Moderate,
  originalValue: 300_000,
  recoveredValue: 150_000,
  recoveryPercentage: 0.5,
  repairCostEstimate: 0,
  partId: 'ac20',
  location: 'RT',
  disposition: 'mercenary',
  status: 'pending',
};

beforeEach(() => {
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  const store = campaignStore();
  store.getState().createCampaign('Clock', 'mercenary');
  const award = { totalValue: 0, estimatedRepairCost: 0 };
  store.setState({
    campaign: {
      ...live(),
      options: { ...live().options, useLoanSystem: true, loanLimits: false },
      repairQueue: [ticket('a'), ticket('b')],
      salvageAllocations: {
        'match-1': {
          pool: {
            battleId: 'match-1',
            contractId: 'contract-1',
            candidates: [part],
            totalEstimatedValue: 150_000,
            hostileTerritory: false,
          },
          employerAward: { ...award, side: 'employer', candidates: [] },
          mercenaryAward: { ...award, side: 'mercenary', candidates: [part] },
          splitMethod: 'contract',
          processed: false,
        },
      },
    },
    dayAdvanceInFlight: true,
  });
});
afterEach(() => resetCampaignStore());

it.each([
  ['Finances', FinancesPage, /^take loan$/i],
  ['Repair Bay', RepairBayPage, /^lower .* priority$/i],
  ['Salvage', SalvagePage, /^accept/i],
])(
  'the %s page says why nothing changed, until it does',
  async (_name, Page, button) => {
    const before = live();
    render(<Page />);
    const press = async () => {
      const [first] = screen
        .getAllByRole('button', { name: button })
        .filter((one) => !one.hasAttribute('disabled'));
      await userEvent.click(first);
    };
    await press();
    expect(await screen.findByText(WAIT)).toBeInTheDocument();
    expect(live()).toBe(before);

    act(() => campaignStore().setState({ dayAdvanceInFlight: false }));
    await press();
    expect(live()).not.toBe(before);
    expect(screen.queryByText(WAIT)).not.toBeInTheDocument();
  },
);
