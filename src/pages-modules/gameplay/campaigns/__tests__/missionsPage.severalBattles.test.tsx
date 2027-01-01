/** Several hosted battles of one contract can wait on the Missions page. */
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { ToastProvider } from '@/components/shared/Toast';
import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import MissionsPage from '@/pages/gameplay/campaigns/[id]/missions';
import { recordCoopBattle } from '@/stores/campaign/coopMissionOutcomes';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

const ID = 'campaign-several';
const MATCH = 'match-several';
const CONTRACT = 'contract-s1';

jest.mock('next/router', () => ({
  useRouter: () => ({
    isReady: true,
    query: { id: 'campaign-several' },
    push: jest.fn(),
    replace: jest.fn(),
  }),
}));
jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => null,
}));
jest.mock(
  '@/components/campaign/coop/CampaignCoopRouteSurfaceConnected',
  () => ({ CampaignCoopRouteSurfaceConnected: () => null }),
);
jest.mock('@/pages-modules/gameplay/games/useUnfinishedBattles', () => ({
  useUnfinishedBattles: () => ({
    battles: [],
    incomplete: false,
    retry: jest.fn(),
  }),
}));
jest.mock('@/stores/campaign/coopMissionOutcomes', () => ({
  recordCoopBattle: jest.fn(async () => 'recorded'),
}));

let mockBattles: readonly CoopBattle[] = [];
const mockRefresh = jest.fn(async () => undefined);
jest.mock('@/components/campaign/coop/useCoopBattles', () => ({
  useCoopBattles: () => ({
    battles: mockBattles,
    unchecked: false,
    refresh: mockRefresh,
  }),
}));

const offered = (id: string, scenarioType: string): IContractBattle => ({
  id,
  forceId: 'force',
  role: CombatRole.FRONTLINE,
  enemy: 'Liao',
  scenarioType,
  conditions: {},
  strengthPercent: 100,
  offeredOn: '3025-01-06',
  dueOn: '3025-01-12',
});
const launched = (
  number: number,
  state: CoopBattle['state'] = 'fighting',
): CoopBattle => ({
  matchId: `match-${number}`,
  missionId: CONTRACT,
  scenarioId: `scn-${number}`,
  encounterId: `enc-${number}`,
  state,
});

async function open(
  role: 'host' | 'guest',
  battles: readonly CoopBattle[],
): Promise<void> {
  mockBattles = battles;
  const contract: IContract = {
    ...stagedContract(),
    battles: [
      offered('scn-0', 'probe'),
      offered('scn-1', 'standup'),
      offered('scn-2', 'standup'),
    ],
  };
  campaignStore().setState({
    campaign: {
      ...createCampaign('Several', 'mercenary'),
      id: ID,
      currentDate: new Date('3025-01-07T00:00:00.000Z'),
      missions: new Map([[contract.id, contract]]),
      coopSession:
        role === 'host'
          ? createHostCoopSession('ABC234', MATCH)
          : createGuestCoopSession(MATCH, 'ABC234'),
    },
  });
  await act(async () => render(<MissionsPage />, { wrapper: ToastProvider }));
}

beforeEach(() => {
  resetCampaignStore();
  jest.clearAllMocks();
});

const openLinks = () =>
  screen
    .getAllByRole('link', { name: 'Open Battle' })
    .map((link) => link.getAttribute('href'));

it('leads a guest into each running battle and names it', async () => {
  await open('guest', [launched(1), launched(0)]);
  expect(openLinks()).toEqual([
    expect.stringContaining('/enc-1?'),
    expect.stringContaining('/enc-0?'),
  ]);
  expect(screen.getByText('Standup: Battle in Progress')).toBeVisible();
  expect(screen.getByText('Probe: Battle in Progress')).toBeVisible();
});

it('does not name the only battle', async () => {
  await open('guest', [launched(1)]);
  expect(screen.getByText('Battle in Progress')).toBeVisible();
});

it('records the result the host picks, and then the other one', async () => {
  await open('host', [
    launched(2, 'result-pending'),
    launched(0, 'result-pending'),
  ]);
  const buttons = screen.getAllByRole('button', { name: 'Record Result' });
  expect(buttons).toHaveLength(2);
  const recorded = () =>
    jest.mocked(recordCoopBattle).mock.calls.map(([, one]) => one.matchId);
  await act(async () => fireEvent.click(buttons[1]));
  expect(recorded()).toEqual(['match-0']);
  await act(async () => fireEvent.click(buttons[0]));
  expect(recorded()).toEqual(['match-0', 'match-2']);
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

it('keeps the contract while any of its battles waits', async () => {
  await open('host', [launched(0, 'no-result'), launched(1, 'result-pending')]);
  expect(screen.getByText('Probe: Battle Without a Result')).toBeVisible();
  expect(screen.getByText('Standup: Battle Result Pending')).toBeVisible();
  expect(screen.getByRole('button', { name: 'End Contract' })).toBeDisabled();
});

it('lets the host end a contract whose only battle left no result', async () => {
  await open('host', [launched(0, 'no-result')]);
  expect(screen.getByRole('button', { name: 'End Contract' })).toBeEnabled();
});
