/**
 * A choice made while the campaign day is being saved is refused, as is one the
 * server does not save, and the page the player made it on says why.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { ISalvageCandidate } from '@/types/campaign/Salvage';

import FinancesPage from '@/pages/gameplay/campaigns/[id]/finances';
import RepairBayPage from '@/pages/gameplay/campaigns/[id]/repair-bay';
import SalvagePage from '@/pages/gameplay/campaigns/[id]/salvage';
import { orderUnitParts } from '@/stores/campaign/unitPartsOrderActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { Money } from '@/types/campaign/Money';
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

jest.mock('@/stores/campaign/unitPartsOrderActions', () => ({
  orderUnitParts: jest.fn(),
}));

const WAIT = 'Wait for the campaign clock to finish advancing.';
const live = (): ICampaign => campaignStore().getState().campaign!;

const ticket = (ticketId: string, location = 'CT'): IRepairTicket => ({
  ticketId,
  unitId: 'unit-1',
  kind: 'armor',
  location,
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

const PAGES = [
  ['Finances', FinancesPage, /^take loan$/i],
  ['Repair Bay', RepairBayPage, /^lower .* priority$/i],
  ['Salvage', SalvagePage, /^accept/i],
] as const;

/** Presses the first button of that name that can be pressed. */
async function press(name: RegExp): Promise<void> {
  const [first] = screen
    .getAllByRole('button', { name })
    .filter((one) => !one.hasAttribute('disabled'));
  await userEvent.click(first);
}

it.each(PAGES)(
  'the %s page says why nothing changed, until it does',
  async (_name, Page, button) => {
    const before = live();
    render(<Page />);
    await press(button);
    expect(await screen.findByText(WAIT)).toBeInTheDocument();
    expect(live()).toBe(before);

    act(() => campaignStore().setState({ dayAdvanceInFlight: false }));
    await press(button);
    expect(live()).not.toBe(before);
    expect(screen.queryByText(WAIT)).not.toBeInTheDocument();
  },
);

describe.each(PAGES)(
  'the %s page, when the save fails',
  (_name, Page, button) => {
    const REFUSAL = 'MekStation answered with error 500';
    /** The choice pressed, and how its save ends. */
    async function pressed() {
      let fail = () => {};
      campaignStore().setState({
        dayAdvanceInFlight: false,
        updateCampaign: () =>
          new Promise((resolve) => {
            fail = () => resolve({ committed: false, reason: REFUSAL });
          }),
      });
      render(<Page />);
      await press(button);
      return () => act(async () => fail());
    }

    it('says why', async () => {
      const fail = await pressed();
      expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument();
      await fail();
      expect(screen.getByText(REFUSAL)).toBeInTheDocument();
    });

    it('does not say it about another campaign', async () => {
      const fail = await pressed();
      act(() => {
        const { campaign } = campaignStore().getState();
        campaignStore().setState({ campaign: { ...campaign!, id: 'another' } });
      });
      await fail();
      expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument();
    });
  },
);

describe('a repair priority refused by a running day', () => {
  const scrolledTo = jest.fn();
  const scrollIntoView = Element.prototype.scrollIntoView;
  const settle = (dayAdvanceInFlight: boolean) =>
    act(() => campaignStore().setState({ dayAdvanceInFlight }));
  const pressOn = (testId: string) =>
    userEvent.click(screen.getByTestId(testId));

  beforeEach(() => {
    scrolledTo.mockClear();
    Element.prototype.scrollIntoView = function (this: Element, how) {
      scrolledTo(this.textContent, how);
    };
    campaignStore().setState({
      campaign: {
        ...live(),
        finances: { ...live().finances, balance: new Money(1_000_000) },
        repairQueue: [
          ticket('a'),
          ticket('b'),
          ticket('c', 'LL'),
          {
            ...ticket('d', 'RL'),
            kind: 'component',
            componentName: 'Medium Laser',
            partsRequired: [
              { partId: 'Medium Laser', quantity: 1, matched: false },
            ],
            status: 'parts-needed',
          },
        ],
      },
    });
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  it('is explained once, at the row pressed last, and kept in view', async () => {
    render(<RepairBayPage />);
    const before = live();

    await pressOn('repair-location-up-RL');
    const place = screen.getByTestId('repair-location-RL');
    expect(within(place).getByRole('alert')).toHaveTextContent(WAIT);
    // The arrows stay where they were pressed: the reason comes after them.
    expect(
      screen
        .getByTestId('repair-location-down-RL')
        .compareDocumentPosition(screen.getByRole('alert')),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(scrolledTo.mock.calls).toEqual([[WAIT, { block: 'nearest' }]]);

    // A second press shows it again to a player who has scrolled on.
    await pressOn('repair-location-up-RL');
    expect(scrolledTo).toHaveBeenCalledTimes(2);

    await pressOn('repair-ticket-up-b');
    expect(screen.getByRole('alert').closest('li')).toBe(
      screen.getByTestId('repair-ticket-b').nextElementSibling,
    );
    expect(scrolledTo).toHaveBeenCalledTimes(3);
    expect(live()).toBe(before);
  });

  it('is no longer explained once that day is over, also on a later day', async () => {
    render(<RepairBayPage />);
    const before = live();
    await pressOn('repair-location-up-RL');
    expect(screen.getByRole('alert')).toHaveTextContent(WAIT);

    settle(false);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    settle(true);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(live()).toBe(before);
  });

  it('takes the same reason off a parts order once that day is over', async () => {
    jest
      .mocked(orderUnitParts)
      .mockResolvedValue({ applied: false, reason: WAIT });
    render(<RepairBayPage />);
    await pressOn('repair-order-parts-unit-1');
    expect(await screen.findByRole('alert')).toHaveTextContent(WAIT);

    settle(false);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('leaves the answer to a parts order alone', async () => {
    jest
      .mocked(orderUnitParts)
      .mockResolvedValue({ applied: false, reason: 'The order was refused.' });
    render(<RepairBayPage />);
    settle(false);
    await pressOn('repair-order-parts-unit-1');
    expect(await screen.findByText('The order was refused.')).toBeVisible();

    settle(true);
    await pressOn('repair-location-up-RL');
    expect(screen.getAllByRole('alert').map((one) => one.textContent)).toEqual([
      'The order was refused.',
      WAIT,
    ]);

    settle(false);
    await pressOn('repair-location-up-RL');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The order was refused.',
    );
  });

  it('keeps a failed save at its row when a later day begins', async () => {
    settle(false);
    campaignStore().setState({
      updateCampaign: async () => ({
        committed: false,
        reason: 'MekStation answered with error 500',
      }),
    });
    render(<RepairBayPage />);
    await pressOn('repair-location-up-RL');
    settle(true);
    settle(false);
    expect(
      within(screen.getByTestId('repair-location-RL')).getByRole('alert'),
    ).toHaveTextContent('MekStation answered with error 500');
  });
});
