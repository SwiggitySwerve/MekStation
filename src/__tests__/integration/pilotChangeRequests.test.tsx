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
import { ensureCampaignUnitMaxStates } from '@/stores/campaign/campaignUnitMaxStates';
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

import { skipPauses } from './storeApi.test-helpers';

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

describe('creating a campaign', () => {
  const setLocalError = jest.fn();
  const showToast = jest.fn();

  /** Submits the wizard with the people of these ids on the page. */
  const create = (ids: readonly string[]) =>
    submitCampaignCreation({
      campaignType: CampaignType.MERCENARY,
      description: '',
      startDate: '3025-01-01',
      name: 'No List Co.',
      pilotAssignments: {},
      router: { push: jest.fn(async () => true) } as unknown as NextRouter,
      selectedPilots: ids.map((id) => ({ id, name: id })),
      selectedPreset: CampaignPreset.STANDARD,
      selectedUnits: [],
      setIsSubmitting: jest.fn(),
      setLocalError,
      showToast,
      store: useCampaignStore(),
    });
  const succeeded = () =>
    showToast.mock.calls.some(([{ variant }]) => variant === 'success');
  const stored = () =>
    getPilotRepository()
      .list()
      .map(({ id, name }) => ({ id, name }));
  const onRoster = () =>
    useCampaignRosterStore
      .getState()
      .pilots.map(({ pilotId: id, pilotName: name }) => ({ id, name }));
  const sent = (method: string) =>
    requests.filter((request) => request.startsWith(`${method} /api/pilots`));

  /** Fails the next `method` request; the server handles it first if `works`. */
  function breakNext(method: string, works: boolean, status?: number): void {
    const send = global.fetch;
    let broken = false;
    global.fetch = async (url, init) => {
      if (broken || init?.method !== method || !/pilots/.test(String(url)))
        return send(url, init);
      broken = true;
      if (works) await send(url, init);
      else requests.push(`${method} ${String(url)}`);
      if (!status) throw new TypeError('Failed to fetch');
      return {
        ok: false,
        status,
        json: async () => ({ success: false, error: 'disk full' }),
      } as Response;
    };
  }

  beforeEach(() => {
    setLocalError.mockClear();
    showToast.mockClear();
  });
  afterEach(() => jest.restoreAllMocks());

  it('works although the pilot list cannot be loaded, with no extra pilots', async () => {
    listFails = true;
    createVaultPilot('Older');
    await create(['a', 'b', 'c']);

    expect(setLocalError).not.toHaveBeenCalledWith(
      expect.stringContaining('Failed'),
    );
    expect(succeeded()).toBe(true);
    expect(useCampaignRosterStore.getState().pilots).toHaveLength(3);
    expect(getPilotRepository().list()).toHaveLength(4);
  });

  it('enters its pilots with one request, in the order of the page', async () => {
    await create(['a', 'b', 'c']);

    expect(sent('POST')).toEqual(['POST /api/pilots']);
    expect(succeeded()).toBe(true);
    expect(stored()).toHaveLength(3);
    expect(onRoster()).toEqual(stored());
    expect(usePilotStore.getState().selectedPilotId).toBe(stored()[2].id);
  });

  it('goes on when the answer is lost but the server stored the pilots', async () => {
    skipPauses();
    breakNext('POST', true);
    await create(['a', 'b', 'c']);

    expect(succeeded()).toBe(true);
    expect(sent('POST')).toHaveLength(1);
    expect(stored()).toHaveLength(3);
    expect(onRoster()).toEqual(stored());
    expect(usePilotStore.getState().pilots).toHaveLength(3);
  });

  it.each<[string, number | undefined]>([
    ['never arrived', undefined],
    ['was refused', 500],
  ])(
    'has each pilot once after a retry when the request %s',
    async (_what, status) => {
      skipPauses();
      breakNext('POST', false, status);
      await create(['a', 'b']);
      expect(succeeded()).toBe(false);
      expect(stored()).toEqual([]);

      await create(['a', 'b']);
      expect(succeeded()).toBe(true);
      expect(stored()).toHaveLength(2);
      expect(onRoster()).toEqual(stored());
    },
  );

  it('has each pilot once after a retry with others renamed, removed and added', async () => {
    jest
      .mocked(ensureCampaignUnitMaxStates)
      .mockRejectedValueOnce(new Error('Preparation failed'));
    await create(['a', 'b', 'c']);
    expect(succeeded()).toBe(false);
    const [, b, c] = stored();

    // The rename of the second and the deletion are done when adding fails.
    skipPauses();
    breakNext('POST', false);
    await create(['b', 'c', 'd', 'e']);
    expect(succeeded()).toBe(false);
    expect(stored().map(({ id }) => id)).toEqual([b.id, c.id]);

    await create(['c', 'd', 'b']);
    expect(succeeded()).toBe(true);
    expect(stored()).toHaveLength(3);
    expect(onRoster()).toEqual(stored());
    expect(onRoster()[0].id).toBe(c.id);
    expect(onRoster()[2].id).toBe(b.id);
  });

  it('enters a pilot again whom another window deleted before the retry', async () => {
    jest
      .mocked(ensureCampaignUnitMaxStates)
      .mockRejectedValueOnce(new Error('Preparation failed'));
    await create(['a', 'b']);
    getPilotRepository().delete(stored()[1].id);

    await create(['b', 'a']);
    expect(succeeded()).toBe(true);
    expect(stored()).toHaveLength(2);
    expect(onRoster()).toEqual(stored());
  });

  it('enters nobody twice when the store does not hold the pilots to rename', async () => {
    jest
      .mocked(ensureCampaignUnitMaxStates)
      .mockRejectedValueOnce(new Error('Preparation failed'));
    await create(['a', 'b']);
    usePilotStore.setState({ pilots: [] });
    breakNext('PUT', false, 500);
    await create(['b', 'a']);
    expect(succeeded()).toBe(false);
    expect(stored()).toHaveLength(2);

    await create(['b', 'a']);
    expect(succeeded()).toBe(true);
    expect(onRoster()).toEqual(stored());
  });

  it.each([
    ['delete', 'DELETE', ['b']],
    ['rename', 'PUT', ['b', 'a']],
  ])(
    'tries again to %s a pilot the server kept as they were',
    async (_what, method, next) => {
      jest
        .mocked(ensureCampaignUnitMaxStates)
        .mockRejectedValueOnce(new Error('Preparation failed'));
      await create(['a', 'b']);
      breakNext(method, false, 500);
      await create(next);
      expect(succeeded()).toBe(false);
      expect(setLocalError).toHaveBeenLastCalledWith(
        expect.stringContaining('disk full'),
      );

      await create(next);
      expect(succeeded()).toBe(true);
      expect(stored()).toHaveLength(next.length);
      expect(onRoster()).toEqual(stored());
    },
  );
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
