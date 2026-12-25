/**
 * Changing a pilot does not load the pilot list again, so a list that cannot
 * be loaded cannot make a stored change look failed. The screens, the stores,
 * the pilot routes and SQLite are the real ones.
 */
import type { NextRouter } from 'next/router';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  resetCampaignCreationSubmitState,
  submitCampaignCreation,
} from '@/pages-modules/gameplay/campaigns/create/CreateCampaignPage.submit';
import PilotDetailPage from '@/pages/gameplay/pilots/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import {
  answer,
  createVaultPilot,
  flush,
  holdPilotRequests,
  serverPilot,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { resetPilotRequestsForTests } from '@/stores/usePilotStore.api';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

let pilotId = '';
jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: pilotId },
    asPath: '/',
    push: jest.fn(),
    replace: jest.fn(),
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  toast: jest.fn(),
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/stores/campaign/campaignUnitMaxStates', () => ({
  ensureCampaignUnitMaxStates: jest.fn(async () => undefined),
}));

const originalFetch = global.fetch;
let requests: string[];
let listFails: boolean;

/** Answer pilot requests from the real routes; the list fails on demand. */
function connect(): void {
  const held = holdPilotRequests();
  const send = global.fetch;
  global.fetch = async (url, init) => {
    const request = `${init?.method ?? 'GET'} ${String(url)}`;
    requests.push(request);
    if (listFails && request === 'GET /api/pilots')
      throw new TypeError('Failed to fetch');
    const before = held.length;
    const response = send(url, init);
    if (held.length > before) await answer(held[before]);
    return response;
  };
}

beforeEach(() => {
  requests = [];
  listFails = false;
  localStorage.clear();
  resetSQLiteService();
  resetPilotRepository();
  resetPilotService();
  resetPilotRequestsForTests();
  usePilotStore.setState({ pilots: [], vaultLoaded: false, error: null });
  resetCampaignCreationSubmitState();
  useCampaignPersistenceStore.getState().reset();
  useCampaignRosterStore.getState().reset();
  resetCampaignStore();
  getSQLiteService({ path: ':memory:' }).initialize();
  connect();
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  resetSQLiteService();
  global.fetch = originalFetch;
});

it('buys a skill step on the pilot page with one request, each at its own price', async () => {
  pilotId = createVaultPilot('Alpha');
  getPilotRepository().update(pilotId, { skills: { gunnery: 6, piloting: 6 } });
  getPilotRepository().addXp(pilotId, 1000);
  render(<PilotDetailPage />);
  await screen.findByTestId('pilot-progression-panel');
  listFails = true;
  requests.length = 0;

  const upgrade = async () => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Upgrade' })[0]);
    for (let i = 0; i < 4; i += 1) await act(flush);
  };
  for (const rating of [5, 4]) {
    await upgrade();
    expect(serverPilot(pilotId)?.skills.gunnery).toBe(rating);
    // The next step is priced from what the server stored.
    expect(screen.getByTestId('pilot-progression-panel').textContent).toContain(
      `${serverPilot(pilotId)?.career?.xp} XP available`,
    );
    expect(screen.queryByText(/could not be/)).toBeNull();
  }
  expect(requests).toEqual(
    Array(2).fill(`POST /api/pilots/${pilotId}/improve-gunnery`),
  );
});

it('creates a campaign although the pilot list cannot be loaded, with no extra pilots', async () => {
  listFails = true;
  createVaultPilot('Older');
  const showToast = jest.fn();
  const setLocalError = jest.fn();
  await submitCampaignCreation({
    campaignType: CampaignType.MERCENARY,
    description: '',
    startDate: '3025-01-01',
    name: 'No List Co.',
    pilotAssignments: {},
    router: { push: jest.fn(async () => true) } as unknown as NextRouter,
    selectedPilots: ['a', 'b', 'c'].map((id) => ({ id, name: id })),
    selectedPreset: CampaignPreset.STANDARD,
    selectedUnits: [],
    setIsSubmitting: jest.fn(),
    setLocalError,
    showToast,
    store: useCampaignStore(),
  });

  expect(setLocalError).not.toHaveBeenCalledWith(
    expect.stringContaining('Failed'),
  );
  expect(showToast).toHaveBeenCalledWith(
    expect.objectContaining({ variant: 'success' }),
  );
  expect(useCampaignRosterStore.getState().pilots).toHaveLength(3);
  expect(getPilotRepository().list()).toHaveLength(4);
});

it('asks for the list once while a campaign with three pilots is created', async () => {
  for (const name of ['a', 'b', 'c'])
    await usePilotStore.getState().createRandom({ name });
  await flush();

  expect(requests.filter((r) => r === 'GET /api/pilots')).toHaveLength(1);
  expect(usePilotStore.getState()).toMatchObject({
    vaultLoaded: true,
    isLoading: false,
  });
});
