/**
 * Defaulting on an overdue loan on the Finances page, through the live campaign
 * and roster stores. Only the save is replaced.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import FinancesPage from '@/pages/gameplay/campaigns/[id]/finances';
import { defaultOnLoan } from '@/stores/campaign/loanDefaultActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums';
import { Money } from '@/types/campaign/Money';

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    return { campaign: store().campaign, store, isClient: true };
  },
  useCampaignLoadStatus: () => ({}),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: (shell: { campaign: unknown }) => shell.campaign,
  CampaignPageFrameFromShell: ({ children }: React.PropsWithChildren) => (
    <div>{children}</div>
  ),
  CampaignCommandBody: ({
    actionError,
    children,
  }: React.PropsWithChildren<{ actionError?: string | null }>) => (
    <>
      {actionError && <p data-testid="action-error">{actionError}</p>}
      {children}
    </>
  ),
}));

const live = (): ICampaignWithCommand => campaignStore().getState().campaign!;
const roster = () => useCampaignRosterStore.getState();
const lastEntry = () => campaignStore().getState().activityLog.at(-1)?.message;
const START = 1_000;
let save: jest.SpyInstance;

/** Two Locusts worth 500,000 C-bills each, the first with a pilot. */
function own(
  loan: Partial<ICampaignLoan> = {},
  updates: Partial<ICampaignWithCommand> = {},
): void {
  const store = campaignStore();
  const id = store.getState().createCampaign('Default', 'mercenary');
  roster().initRoster(id);
  const forces = store.getState().getForcesStore()!.getState();
  const root = live().forces.get(live().rootForceId)!;
  forces.addForce({ ...root, unitIds: ['unit-1', 'unit-2'] });
  const force = forces.getForce(root.id)!;
  store.getState().updateCampaign({
    currentDate: new Date('3025-01-02T00:00:00.000Z'),
    finances: { transactions: [], balance: new Money(START) },
    forces: new Map([[root.id, force]]),
    loans: [
      {
        id: 'loan-1',
        principal: 1_000_000,
        interestRate: 0.1,
        termDays: 100,
        dailyRepayment: 11_000,
        remainingBalance: 400_000,
        takenOnDate: '3025-01-01',
        status: 'active',
        overdue: true,
        collateral: 450_000,
        ...loan,
      } as ICampaignLoan,
    ],
    unitMaxStates: Object.fromEntries(
      ['unit-1', 'unit-2'].map((unitId) => [
        unitId,
        {
          unitId,
          maxArmorPerLocation: {},
          maxStructurePerLocation: {},
          maxAmmoPerBin: {},
          newPrice: { cBills: 1_000_000 },
        },
      ]),
    ) as never,
    ...updates,
  } as Partial<ICampaignWithCommand>);
  for (const n of [1, 2])
    roster().addUnit({
      unitId: `unit-${n}`,
      unitRef: 'locust-lct-1v',
      unitSource: 'canonical',
      unitName: `Locust ${n}`,
      chassisVariant: 'LCT-1V',
      readiness: 'Ready',
    });
  roster().addPilot({
    pilotId: 'pilot-1',
    pilotName: 'Ace',
    hireDate: new Date('3025-01-01'),
    rankIndex: 0,
    status: CampaignPilotStatus.Active,
    primaryRole: CampaignPersonnelRole.PILOT,
  } as ICampaignRosterEntry);
  roster().assignPilot('unit-1', 'pilot-1');
}

async function open(): Promise<HTMLElement> {
  render(<FinancesPage />);
  await userEvent.click(screen.getByTestId('loan-default-loan-1'));
  return screen.findByTestId('loan-default');
}
const inForces = () =>
  Array.from(live().forces.values()).flatMap(({ unitIds }) => unitIds);

beforeEach(() => {
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  save = jest
    .spyOn(useCampaignPersistenceStore.getState(), 'saveCampaign')
    .mockResolvedValue({ status: 'saved' } as never);
});
afterEach(() => jest.restoreAllMocks());

it('hands over a unit once: named before, gone after, and nothing owed', async () => {
  own();
  const dialog = await open();
  const next = within(dialog).getByTestId('loan-default-hand-over');
  expect(next).toBeDisabled();
  await userEvent.click(within(dialog).getByLabelText(/Locust 1/));
  expect(screen.getByTestId('loan-default-chosen')).toHaveTextContent(
    'Chosen: 500,000 C-bills of 450,000 C-bills',
  );
  await userEvent.click(next);
  expect(screen.getByTestId('loan-default-list')).toHaveTextContent(
    /^Locust 1$/,
  );
  await userEvent.dblClick(screen.getByTestId('loan-default-confirm'));
  await waitFor(() => expect(screen.queryByTestId('loan-default')).toBeNull());

  expect(roster().units.map(({ unitId }) => unitId)).toEqual(['unit-2']);
  expect(roster().pilots).toHaveLength(1);
  expect(roster().pilots[0].assignedUnitId).toBeUndefined();
  expect(inForces()).toEqual(['unit-2']);
  expect(live().loans![0]).toMatchObject({
    status: 'defaulted',
    remainingBalance: 0,
  });
  expect(live().loans![0]).not.toHaveProperty('collateralRefused');
  expect(live().finances.balance.amount).toBe(START);
  expect(live().finances.transactions).toEqual([]);
  expect(lastEntry()).toBe(
    'Defaulted on a loan of 1,000,000 C-bills: handed over Locust 1',
  );
  expect(save).toHaveBeenCalled();
  expect(screen.queryByTestId('loan-default-loan-1')).toBeNull();

  // The same default again, as from a second device, takes no second unit.
  expect(
    await defaultOnLoan('loan-1', { unitIds: ['unit-2'], parts: [] }),
  ).toEqual({ applied: false, reason: 'This loan is already closed.' });
  expect(roster().units).toHaveLength(1);
});

it('says what refusing costs before the click, and then takes nothing', async () => {
  own();
  const dialog = await open();
  await userEvent.click(within(dialog).getByTestId('loan-default-refuse'));
  // Everybody starts at 1. The open loan costs a point, a refusal three.
  expect(dialog).toHaveTextContent(
    'Reputation Now0After Handing Over1After Refusing−2',
  );
  expect(live().loans![0].status).toBe('active');
  await userEvent.click(screen.getByTestId('loan-default-confirm'));
  await waitFor(() => expect(screen.queryByTestId('loan-default')).toBeNull());
  expect(live().loans![0]).toMatchObject({
    status: 'defaulted',
    collateralRefused: true,
  });
  expect(roster().units).toHaveLength(2);
  expect(lastEntry()).toBe(
    'Defaulted on a loan of 1,000,000 C-bills: collateral refused',
  );
});

it('offers only to refuse when an older loan pledges nothing', async () => {
  own({ collateral: undefined });
  const dialog = await open();
  expect(dialog).toHaveTextContent('This loan pledges nothing');
  expect(dialog).toHaveTextContent('Reputation Now0After Refusing−2');
  expect(screen.queryByTestId('loan-default-hand-over')).toBeNull();
  expect(screen.getByTestId('loan-default-refuse')).toBeEnabled();
});

it('takes everything when that is worth less than the collateral', async () => {
  own({ collateral: 5_000_000 });
  await open();
  await userEvent.click(screen.getByRole('button', { name: 'Choose All' }));
  await userEvent.click(screen.getByTestId('loan-default-hand-over'));
  await userEvent.click(screen.getByTestId('loan-default-confirm'));
  await waitFor(() => expect(roster().units).toEqual([]));
  expect(live().loans![0].status).toBe('defaulted');
});

it('hands over parts by number', async () => {
  own(
    { collateral: 1 },
    {
      partsInventory: [
        { partId: 'standard-armor-pt', partName: 'Armor', quantity: 5 },
      ] as never,
    },
  );
  await open();
  const field = screen.getByLabelText(/up to 5/);
  await userEvent.clear(field);
  await userEvent.type(field, '3');
  await userEvent.click(screen.getByTestId('loan-default-hand-over'));
  expect(screen.getByTestId('loan-default-list')).toHaveTextContent('3 ×');
  await userEvent.click(screen.getByTestId('loan-default-confirm'));
  await waitFor(() => expect(live().loans![0].status).toBe('defaulted'));
  expect(live().partsInventory).toMatchObject([{ quantity: 2 }]);
  expect(roster().units).toHaveLength(2);
});

it('does not let a unit in refit be ticked, and says why', async () => {
  own(
    {},
    { refitOrders: [{ unitId: 'unit-1', status: 'in-progress' }] as never },
  );
  const dialog = await open();
  expect(within(dialog).getByLabelText(/Locust 1/)).toBeDisabled();
  expect(dialog).toHaveTextContent('Cancel the refit of this unit first.');
  expect(within(dialog).getByLabelText(/Locust 2/)).toBeEnabled();
  expect(
    await defaultOnLoan('loan-1', { unitIds: ['unit-1'], parts: [] }),
  ).toMatchObject({ applied: false });
});

it('takes everything back when it cannot be saved', async () => {
  own();
  save.mockResolvedValue({ status: 'error', errorMessage: 'No connection' });
  await open();
  await userEvent.click(screen.getByLabelText(/Locust 1/));
  await userEvent.click(screen.getByTestId('loan-default-hand-over'));
  await userEvent.click(screen.getByTestId('loan-default-confirm'));
  expect(await screen.findByTestId('action-error')).toHaveTextContent(
    'No connection',
  );
  expect(live().loans![0]).toMatchObject({ status: 'active', overdue: true });
  expect(roster().units).toHaveLength(2);
  expect(roster().pilots[0].assignedUnitId).toBe('unit-1');
});

it('refuses a company that sold its units and kept the money', async () => {
  own(
    { collateral: 5_000_000 },
    { finances: { transactions: [], balance: new Money(50_000_000) } },
  );
  render(<FinancesPage />);
  expect(screen.queryByTestId('loan-default-loan-1')).toBeNull();
  expect(screen.getByTestId('loan-row-loan-1')).toHaveTextContent(
    'There is money for the missed payment. Advance the day to pay it.',
  );
  const all = { unitIds: ['unit-1', 'unit-2'], parts: [] };
  for (const choice of [all, undefined])
    expect(await defaultOnLoan('loan-1', choice)).toMatchObject({
      applied: false,
    });
  expect(live().loans![0].status).toBe('active');
  expect(roster().units).toHaveLength(2);
});

it('offers nothing for a loan that is paid on time, or to a guest', async () => {
  own({ overdue: undefined });
  const { unmount } = render(<FinancesPage />);
  expect(screen.queryByTestId('loan-default-loan-1')).toBeNull();
  unmount();
  own({}, { coopSession: { mode: 'guest' } } as never);
  render(<FinancesPage />);
  expect(screen.queryByTestId('loan-default-loan-1')).toBeNull();
  expect(await defaultOnLoan('loan-1')).toMatchObject({ applied: false });
  expect(live().loans![0].status).toBe('active');
});
