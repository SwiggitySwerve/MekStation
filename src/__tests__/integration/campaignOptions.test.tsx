/**
 * Options changed on the Options page change what the campaign charges and
 * does, through the live store and its day step.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { CampaignOptionsPanel } from '@/components/campaign/command/CampaignOptionsPanel';
import { refitPrice } from '@/lib/campaign/repair/supplyPrice';
import { loadStarMap } from '@/lib/starmap/starMap';
import ContractMarketPage from '@/pages/gameplay/campaigns/[id]/contract-market';
import { changeCampaignOption } from '@/stores/campaign/campaignOptionActions';
import { takeLoan } from '@/stores/campaign/loanActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { CAMPAIGN_OPTION_SECTIONS } from '@/types/campaign/options/campaignOptionSectionList';

const live = (): ICampaign => campaignStore().getState().campaign!;

beforeAll(loadStarMap);

beforeEach(() => {
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({ vaultLoaded: true });
  campaignStore().getState().createCampaign('Options', 'mercenary');
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: campaignStore().getState().campaign?.id },
    isReady: true,
    push: jest.fn(),
    replace: jest.fn(),
    pathname: '/gameplay/campaigns/[id]/contract-market',
    asPath: '/gameplay/campaigns/x/contract-market',
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

const LOAN = { principal: 1000, interestRate: 0.05, termDays: 10 };

it.each([
  [1, 4],
  [2, 8],
  [0.5, 2],
  [1.5, 6],
])('heals wounded pilots at speed %s', (speed, days) => {
  useCampaignRosterStore.setState({
    pilots: [
      {
        pilotId: 'p1',
        pilotName: 'Ari',
        status: CampaignPilotStatus.Wounded,
        primaryRole: CampaignPersonnelRole.PILOT,
        rankIndex: 0,
        wounds: 1,
        recoveryTime: 20,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        hireDate: live().currentDate,
      },
    ],
  });
  if (speed !== 1)
    expect(changeCampaignOption('healingRateMultiplier', speed)).toEqual({
      applied: true,
    });
  for (let day = 0; day < 4; day += 1)
    expect(campaignStore().getState().advanceDay()).not.toBeNull();
  expect(useCampaignRosterStore.getState().pilots[0].recoveryTime).toBe(
    20 - days,
  );
});

it('charges refits by their own multiplier', () => {
  changeCampaignOption('acquisitionCostMultiplier', 3);
  expect(refitPrice(live().options, 1000, 1)).toBe(1000);
  changeCampaignOption('repairCostMultiplier', 0.5);
  expect(refitPrice(live().options, 1000, 1)).toBe(500);
});

it('refuses a loan while loans are off', () => {
  changeCampaignOption('loanLimits', false);
  changeCampaignOption('useLoanSystem', false);
  expect(takeLoan(LOAN)).toMatchObject({ applied: false });
  expect(live().finances.transactions).toEqual([]);
  changeCampaignOption('useLoanSystem', true);
  expect(takeLoan(LOAN)).toMatchObject({ applied: true });
});

it('refuses a value out of range, an option that does nothing and a guest', () => {
  const before = live().options;
  for (const [key, value] of [
    ['salaryMultiplier', -1],
    ['salaryMultiplier', Number.NaN],
    ['scenarioXP', 1.5],
    ['turnoverCheckFrequency', 'hourly'],
    ['payForSalaries', 'yes'],
    ['limitByYear', false],
    // Taxes only exist with salaries by role.
    ['taxRate', 5],
  ] as const)
    expect(changeCampaignOption(key, value)).toMatchObject({ applied: false });
  campaignStore()
    .getState()
    .updateCampaign({ coopSession: createGuestCoopSession('s', 'ROOM') });
  expect(changeCampaignOption('payForSalaries', false)).toEqual({
    applied: false,
    reason: 'Only the host can change the options.',
  });
  expect(live().options).toEqual(before);
});

describe('events of the calendar', () => {
  const goTo = (date: string) =>
    campaignStore()
      .getState()
      .updateCampaign({ currentDate: new Date(date) });
  const news = async () =>
    (await campaignStore().getState().advanceDay())?.news ?? [];

  it('tells of a holiday only while they are on', async () => {
    goTo('3025-12-25T00:00:00Z');
    expect(await news()).toEqual([]);
    changeCampaignOption('useRandomEvents', true);
    goTo('3025-12-25T00:00:00Z');
    expect(await news()).toEqual([expect.stringContaining('Winter Holiday')]);
    changeCampaignOption('useLifeEvents', false);
    goTo('3025-12-25T00:00:00Z');
    expect(await news()).toEqual([]);
  });

  it('takes the money of a company on Gray Monday, and says so', async () => {
    changeCampaignOption('useRandomEvents', true);
    changeCampaignOption('simulateGrayMonday', true);
    goTo('3132-08-09T00:00:00Z');
    campaignStore()
      .getState()
      .updateCampaign({
        finances: { transactions: [], balance: new Money(1_000_000) },
      });
    expect(await news()).toEqual([expect.stringContaining('99%')]);
    expect(live().finances.balance.amount).toBeLessThanOrEqual(10_000);
  });
});

it('names ranks by the rank system chosen', () => {
  expect(changeCampaignOption('rankSystemCode', 'NAVY')).toMatchObject({
    applied: false,
  });
  expect(changeCampaignOption('rankSystemCode', 'CLAN')).toEqual({
    applied: true,
  });
  expect(live().options.rankSystemCode).toBe('CLAN');
});

it('brings no contracts while the contract market is off', async () => {
  changeCampaignOption('contractMarketMethod', 'none');
  campaignStore()
    .getState()
    .updateCampaign({ currentDate: new Date('3025-02-01T00:00:00Z') });
  await campaignStore().getState().advanceDay();
  expect((live() as ICampaignWithCommand).contractMarket?.offers ?? []).toEqual(
    [],
  );
  render(<ContractMarketPage />);
  expect(screen.getByText('The Contract Market Is Off')).toBeInTheDocument();
  expect((live() as ICampaignWithCommand).contractMarket?.offers ?? []).toEqual(
    [],
  );
});

describe('the page', () => {
  function Page(): React.ReactElement {
    const campaign = useStore(campaignStore(), (state) => state.campaign);
    return (
      <CampaignOptionsPanel
        options={campaign!.options}
        onChange={(key, value) => changeCampaignOption(key, value)}
      />
    );
  }

  /** A section has nothing on the page until it is opened. */
  const open = (...titles: string[]) => {
    // Found once: a search by label is slow in jsdom on a full page.
    const jump = screen.getByLabelText('Go To Section');
    for (const title of titles)
      fireEvent.change(jump, { target: { value: title } });
  };

  it('leaves an option off while it does nothing, and says what it needs', () => {
    render(<Page />);
    open('Pay And Upkeep');
    const rate = screen.getByLabelText('Tax Rate (%)');
    expect(rate).toBeDisabled();
    expect(rate).toHaveAccessibleDescription(
      /Turn on Salaries By Role first\./,
    );
    fireEvent.click(screen.getByLabelText('Salaries By Role'));
    expect(rate).toBeEnabled();
    expect(rate).toHaveValue(10);
    fireEvent.click(screen.getByLabelText('Taxes'));
    expect(rate).toBeDisabled();
    expect(live().options).toMatchObject({
      useRoleBasedSalaries: true,
      useTaxes: false,
    });
    // No section offers ammunition tracking.
    open(...CAMPAIGN_OPTION_SECTIONS.map(({ title }) => title));
    expect(screen.queryByText(/Track Ammunition/i)).toBeNull();
  });

  it('saves a number when its field is left, and explains a refused one', () => {
    render(<Page />);
    open('Pay And Upkeep');
    const field = screen.getByLabelText('Salary Multiplier');
    fireEvent.change(field, { target: { value: '99' } });
    fireEvent.blur(field);
    expect(
      screen.getByText('Salary Multiplier must be a number from 0 to 10.'),
    ).toBeInTheDocument();
    expect(live().options.salaryMultiplier).toBe(1);
    fireEvent.change(field, { target: { value: '1.5' } });
    fireEvent.blur(field);
    expect(live().options.salaryMultiplier).toBe(1.5);
    expect(field).toHaveValue(1.5);
  });

  it('turns the hiring market on in a campaign that began without it', () => {
    campaignStore()
      .getState()
      .updateCampaign({
        options: { ...live().options, personnelMarketStyle: undefined },
      });
    render(<Page />);
    open('Personnel');
    const field = screen.getByLabelText('Hiring Market');
    expect(field).toHaveValue('disabled');
    fireEvent.change(field, { target: { value: 'mekhq' } });
    expect(live().options.personnelMarketStyle).toBe('mekhq');
  });
});
