/** The review belongs to one battle of the campaign that is open. */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import { ToastProvider } from '@/components/shared/Toast';
import { withIdentityManifest } from '@/lib/campaign/__tests__/identityBattleUnitManifest';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import * as battleHelpers from '@/lib/campaign/processors/postBattleProcessor.helpers';
import { useCampaignRouteLoader } from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import PostBattleReviewPage from '@/pages/gameplay/games/[id]/review';
import { uninstallCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  type ICombatOutcome,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

jest.mock('@/lib/campaign/processors/postBattleProcessor.helpers', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/processors/postBattleProcessor.helpers')
  >('@/lib/campaign/processors/postBattleProcessor.helpers');
  return { ...actual, applyUnitDelta: jest.fn(actual.applyUnitDelta) };
});

const routerPush = jest.fn();
let battleId: string;

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: battleId }, push: routerPush }),
}));

const PILOT = 'unit-1';

const battle = (matchId: string): ICombatOutcome =>
  withIdentityManifest({
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.ObjectiveMet,
    capturedAt: '2026-04-25T00:00:00.000Z',
    report: {
      version: 1,
      matchId,
      winner: GameSide.Player,
      reason: 'objective',
      turnCount: 1,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [
      {
        unitId: PILOT,
        side: GameSide.Player,
        destroyed: false,
        finalStatus: UnitFinalStatus.Intact,
        armorRemaining: {},
        internalsRemaining: {},
        destroyedLocations: [],
        destroyedComponents: [],
        heatEnd: 0,
        ammoRemaining: {},
        pilotState: {
          conscious: true,
          wounds: 0,
          killed: false,
          finalStatus: PilotFinalStatus.Active,
        },
      },
    ],
  });

const populated = buildPopulatedCampaign();
const RESULTS: Record<string, readonly ICombatOutcome[]> = {
  first: [battle('battle-1'), battle('battle-2')],
  second: [],
};

/** The server's record of a campaign, whose roster has the battle's pilot. */
const recordOf = (id: string) =>
  buildSerializedCampaign(
    {
      ...populated,
      id,
      processedBattleIds: [],
      pendingBattleOutcomes: RESULTS[id],
    } as typeof populated,
    'device',
    4,
    {
      campaignId: id,
      units: [],
      pilots: [
        {
          pilotId: PILOT,
          pilotName: 'Review Pilot',
          status: CampaignPilotStatus.Active,
          wounds: 0,
          recoveryTime: 0,
          xp: 0,
          campaignXpEarned: 0,
          campaignKills: 0,
          campaignMissions: 0,
          hireDate: '3020-01-01T00:00:00Z',
          primaryRole: CampaignPersonnelRole.PILOT,
          rankIndex: 0,
        },
      ],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
  );

/** Requests in order, and what one of them waits for before it is answered. */
let calls: string[];
let held: Record<string, Promise<void>>;
let rows: Record<string, { version: number; body: Record<string, unknown> }>;
const usualFetch = global.fetch;

/** Holds the answer to `call` until the function returned is called. */
function hold(call: string): () => void {
  let release!: () => void;
  held[call] = new Promise((resolve) => (release = resolve));
  return release;
}

const vaultPilot = {
  id: PILOT,
  name: 'Review Pilot',
  type: 'persistent',
  status: 'active',
  skills: { gunnery: 4, piloting: 5 },
  wounds: 0,
  abilities: [],
  awards: [],
  battleRecords: [],
  createdAt: '3025-01-01T00:00:00Z',
  updatedAt: '3025-01-01T00:00:00Z',
};

beforeEach(async () => {
  localStorage.clear();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  usePilotStore.setState({ pilots: [], error: null, vaultLoaded: false });
  routerPush.mockReset();
  battleId = 'battle-1';
  calls = [];
  held = {};
  rows = JSON.parse(
    JSON.stringify({ first: recordOf('first'), second: recordOf('second') }),
  );
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    const path = String(url).replace('/api/', '');
    const call = `${init?.method ?? 'GET'} ${path}`;
    calls.push(call);
    await held[call];
    const answer = (body: unknown) =>
      ({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => JSON.parse(JSON.stringify(body)),
      }) as Response;
    if (path === 'pilots') return answer({ pilots: [vaultPilot], count: 1 });
    const id = path.split('/')[1];
    if (!path.startsWith('campaigns/') || !rows[id])
      return answer({ success: true });
    if (init?.method === 'PUT') {
      const { envelope } = JSON.parse(String(init.body));
      rows[id] = { ...envelope, version: rows[id].version + 1 };
    }
    return answer(rows[id]);
  }) as unknown as typeof fetch;
  await useCampaignPersistenceStore.getState().loadCampaign('first');
  calls = [];
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  uninstallCampaignPersistenceWiring();
  useCampaignPersistenceStore.getState().reset();
  useCampaignRosterStore.getState().reset();
  resetCampaignStore();
  global.fetch = usualFetch;
});

/** What a campaign's own page does with the campaign in its address. */
function CampaignPage({ id }: { readonly id: string }): null {
  useCampaignRouteLoader({
    campaign: useCampaignStore().getState().campaign,
    isClient: true,
    router: { query: { id }, asPath: `/gameplay/campaigns/${id}` },
  });
  return null;
}

const review = (): React.ReactElement => (
  <ToastProvider>
    <PostBattleReviewPage />
  </ToastProvider>
);
const open = () => useCampaignStore().getState().campaign;
const missions = () =>
  useCampaignRosterStore.getState().pilots[0]?.campaignMissions;
const settled = () => act(() => new Promise((done) => setTimeout(done, 20)));

/** The page's button, which first fails for a retry. */
function start(action: 'apply' | 'retry'): void {
  const apply = screen.getByTestId('apply-outcome-cta');
  if (action === 'retry') {
    const { vaultLoaded } = usePilotStore.getState();
    usePilotStore.setState({ vaultLoaded: true });
    jest.mocked(battleHelpers.applyUnitDelta).mockImplementationOnce(() => {
      throw new Error('unit data unavailable');
    });
    fireEvent.click(apply);
    usePilotStore.setState({ vaultLoaded });
  }
  fireEvent.click(
    action === 'apply' ? apply : screen.getByTestId('retry-application-cta'),
  );
}

const fillStorage = (): void => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('exceeded the quota', 'QuotaExceededError');
  });
};

describe('another campaign opens under the review', () => {
  /** The player opens `second`, goes back to the review, then it is read. */
  async function secondOpensLate(): Promise<void> {
    const read = hold('GET campaigns/second');
    const page = render(<CampaignPage id="second" />);
    await waitFor(() => expect(calls).toContain('GET campaigns/second'));
    page.unmount();
    render(review());
    expect(open()?.id).toBe('first');
    expect(screen.getByTestId('apply-outcome-cta')).toBeTruthy();
    read();
    await waitFor(() => expect(open()?.id).toBe('second'));
    await settled();
  }

  it('never applies the result to that campaign', async () => {
    await secondOpensLate();
    const apply = screen.queryByTestId('apply-outcome-cta');
    if (apply) fireEvent.click(apply);
    await settled();

    expect(open()?.processedBattleIds ?? []).toEqual([]);
    expect(missions()).toBe(0);
    expect(calls).not.toContain('PUT campaigns/second');
    expect(routerPush).not.toHaveBeenCalled();
    expect(screen.getByTestId('review-no-outcome')).toBeTruthy();
    expect(rows.first.body.pendingBattleOutcomes).toHaveLength(2);
  });

  it('reviews the result again once its own campaign is open', async () => {
    await secondOpensLate();
    await act(async () => {
      await useCampaignPersistenceStore.getState().loadCampaign('first');
    });
    fireEvent.click(await screen.findByTestId('apply-outcome-cta'));

    await waitFor(() => expect(routerPush).toHaveBeenCalledTimes(1));
    expect(open()?.processedBattleIds).toEqual(['battle-1']);
    expect(missions()).toBe(1);
  });

  it.each(['apply', 'retry'] as const)(
    'says that a waiting %s was not carried out',
    async (action) => {
      const read = hold('GET pilots');
      render(review());
      start(action);
      await waitFor(() => expect(calls).toContain('GET pilots'));
      await act(async () => {
        await useCampaignPersistenceStore.getState().loadCampaign('second');
      });
      read();

      expect(
        await screen.findByText(/last action in the campaign you left was not/),
      ).toBeTruthy();
      expect(open()?.id).toBe('second');
      expect(open()?.processedBattleIds ?? []).toEqual([]);
      expect(missions()).toBe(0);
      expect(routerPush).not.toHaveBeenCalled();
    },
  );
});

describe('the player leaves the review while its result is saved', () => {
  it.each(['apply', 'retry'] as const)(
    'does not take them back after the %s',
    async (action) => {
      usePilotStore.setState({ vaultLoaded: true });
      const page = render(review());
      const save = hold('PUT campaigns/first');
      fillStorage();
      start(action);
      await waitFor(() => expect(calls).toContain('PUT campaigns/first'));
      page.unmount();
      save();
      await waitFor(() =>
        expect(rows.first.body.processedBattleIds).toEqual(['battle-1']),
      );
      await settled();

      expect(routerPush).not.toHaveBeenCalled();
      expect(open()?.processedBattleIds).toEqual(['battle-1']);
    },
  );

  it('leaves the review of another battle as it is', async () => {
    usePilotStore.setState({ vaultLoaded: true });
    const page = render(review());
    const save = hold('PUT campaigns/first');
    fillStorage();
    start('apply');
    await waitFor(() => expect(calls).toContain('PUT campaigns/first'));
    battleId = 'battle-2';
    page.rerender(review());
    save();
    await waitFor(() =>
      expect(rows.first.body.processedBattleIds).toEqual(['battle-1']),
    );
    await settled();

    expect(routerPush).not.toHaveBeenCalled();
    expect(screen.getByTestId('apply-outcome-cta').textContent).toBe(
      'Apply Outcome',
    );
    expect(screen.getByTestId('apply-outcome-cta')).toHaveProperty(
      'disabled',
      false,
    );
  });
});

describe('the review still opens and applies as before', () => {
  it.each(['apply', 'retry'] as const)(
    'returns to the campaign in the click of the %s',
    (action) => {
      usePilotStore.setState({ vaultLoaded: true });
      render(review());
      start(action);
      expect(routerPush.mock.calls).toEqual([
        ['/gameplay/campaigns/first?pendingBattle=battle-1'],
      ]);
    },
  );

  it('opens by its own address and applies to the campaign of the server', async () => {
    const kept = localStorage.getItem('campaign-store')!;
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    localStorage.setItem('campaign-store', kept);
    render(review());
    fireEvent.click(await screen.findByTestId('apply-outcome-cta'));

    await waitFor(() => expect(routerPush).toHaveBeenCalledTimes(1));
    expect(calls.filter((call) => call === 'GET campaigns/first')).toHaveLength(
      1,
    );
    expect(open()?.processedBattleIds).toEqual(['battle-1']);
    expect(missions()).toBe(1);
  });

  it('asks the server once for a result an older copy does not have', async () => {
    const stored = JSON.parse(localStorage.getItem('campaign-store')!);
    stored.state.campaign.pendingBattleOutcomes = [];
    stored.state.cachedCampaignKey.revision -= 1;
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    localStorage.setItem('campaign-store', JSON.stringify(stored));
    render(review());

    expect(await screen.findByTestId('apply-outcome-cta')).toBeTruthy();
    expect(calls.filter((call) => call === 'GET campaigns/first')).toHaveLength(
      1,
    );
  });
});
