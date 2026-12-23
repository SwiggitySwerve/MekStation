/**
 * The advance buttons ask before days that would cost the player something.
 * Real dashboard, real store and real day step.
 */
import {
  act,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

import { CampaignDashboard } from '@/components/campaign/dashboard/CampaignDashboard';
import { openBattles } from '@/lib/campaign/contracts/contractBattles';
import { useCampaignDashboardSummary } from '@/lib/campaign/hooks/useCampaignDashboardSummary';
import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { acceptContractOffer } from '@/stores/campaign/campaignCommandActions';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { assignForceRole } from '@/stores/campaign/contractBattleActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

jest.mock('@/lib/campaign/hooks/useCampaignActivityFeed', () => ({
  ...jest.requireActual('@/lib/campaign/hooks/useCampaignActivityFeed'),
  useCampaignActivityFeed: () => ({
    source: 'authoritative',
    status: 'ready',
    entries: [],
    viewerSeat: 'gm',
  }),
}));

const CONTRACT = 'contract-1';
const state = () => campaignStore().getState();
const contract = () => state().campaign!.missions.get(CONTRACT) as IContract;
const today = () => state().campaign!.currentDate.toISOString().slice(0, 10);

/** A new campaign that signed a 60-day contract and pays no daily bills. */
function sign(): void {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  state().createCampaign('Gray Dawn', 'mercenary', {
    ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    payForSalaries: false,
    payForMaintenance: false,
    useRoleBasedSalaries: false,
    useTurnover: false,
  });
  const campaign = state().campaign!;
  const root = campaign.forces.get(campaign.rootForceId)!;
  const start = new Date('3025-01-01T00:00:00.000Z');
  state().switchCampaign({
    ...campaign,
    rngSeed: 7,
    currentDate: start,
    forces: new Map([[root.id, { ...root, unitIds: ['unit-1'] }]]),
    contractMarket: {
      offers: [
        createContract({
          id: CONTRACT,
          name: 'Border Raid',
          employerId: 'Davion',
          targetId: 'Kurita',
          status: MissionStatus.PENDING,
          startDate: start.toISOString(),
          endDate: '3025-03-02T00:00:00.000Z',
          paymentTerms: createPaymentTerms({
            basePayment: new Money(1000),
            successPayment: new Money(1000),
            partialPayment: new Money(500),
            failurePayment: new Money(0),
          }),
        }),
      ],
      declinedOfferIds: [],
    },
  } as ICampaignWithCommand);
  expect(acceptContractOffer(CONTRACT)).toEqual({ applied: true });
  assignForceRole(root.id, CombatRole.PATROL);
}

/** Advances to the last day of the first battle the contract offers. */
function untilLastBattleDay(): string {
  for (let day = 0; day < 28 && !openBattles(contract()).length; day += 1)
    state().advanceDay();
  const { dueOn } = openBattles(contract())[0];
  while (today() < dueOn) state().advanceDay();
  return dueOn;
}

const press = (testId: string) => userEvent.click(screen.getByTestId(testId));
const dialog = () => screen.queryByRole('dialog');

beforeEach(() => {
  registerBuiltinProcessors(campaignDayStores);
  act(() => sign());
});

afterEach(() => {
  resetCampaignStore();
});

it('advances at once when nothing needs a warning', async () => {
  render(<CampaignDashboard />);
  await press('day-advance-one-day');
  expect(dialog()).toBeNull();
  expect(today()).toBe('3025-01-02');
});

it('asks before the last day of a battle passes, and advances once', async () => {
  act(() => void untilLastBattleDay());
  const due = today();
  render(<CampaignDashboard />);

  await press('day-advance-one-day');
  expect(dialog()).toHaveTextContent('Before You Advance');
  expect(dialog()).toHaveTextContent('Border Raid');
  expect(
    within(dialog()!).getByRole('link', { name: 'Open Missions' }),
  ).toHaveAttribute(
    'href',
    `/gameplay/campaigns/${state().campaign!.id}/missions`,
  );
  expect(today()).toBe(due);

  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(dialog()).toBeNull();
  expect(today()).toBe(due);

  await press('day-advance-one-day');
  await userEvent.dblClick(
    screen.getByRole('button', { name: 'Advance Anyway' }),
  );
  expect(dialog()).toBeNull();
  const next = new Date(`${due}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  expect(today()).toBe(next.toISOString().slice(0, 10));
});

it('lists the open battle and its last day with the operations', () => {
  act(() => {
    for (let day = 0; day < 28 && !openBattles(contract()).length; day += 1)
      state().advanceDay();
  });
  const { result } = renderHook(() => useCampaignDashboardSummary());
  const item = result.current!.operations.items.find(
    ({ id }) => id === 'contract-battle',
  );
  expect(item?.href).toMatch(/\/missions$/);
  expect(item?.detail).toContain('Border Raid');
  expect(item?.detail).toContain(openBattles(contract())[0].dueOn);
});
