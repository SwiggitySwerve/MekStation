/**
 * A counted battle is corrected from the browser and counts again at once.
 * The stores, the campaign, pilot and correction routes and SQLite are the
 * real ones.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import campaignHandler from '@/pages/api/campaigns/[id]';
import correctionHandler from '@/pages/api/campaigns/[id]/battle-corrections';
import {
  answer,
  drain,
  flush,
  jsonResponse,
  serverPilot,
  vaultPilot,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { GameSide } from '@/types/gameplay';

import {
  resetCampaignPilotRecordsForTests,
  syncCampaignPilotRecords,
} from '../campaignPilotRecords';
import {
  correctCountedBattle,
  loadCorrectableBattles,
} from '../correctCountedBattle';
import {
  BATTLE,
  buildBattleWorld,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

beforeEach(resetDayWorld);
afterEach(resetDayWorld);

/** The world with real campaign routes, and pilot requests answered at once. */
async function countedBattle() {
  const world = await buildBattleWorld('single');
  const pilotFetch = global.fetch;
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    const path = String(url);
    const [, id, rest] = /^\/api\/campaigns\/([^/]+)(\/.*)?$/.exec(path) ?? [];
    if (!id) {
      const response = pilotFetch(path, init);
      const request = world.held.at(-1);
      if (request && !request.done) void answer(request);
      return response;
    }
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: (init?.method ?? 'GET') as RequestMethod,
      query: { id },
      ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
    });
    const handler: NextApiHandler = rest ? correctionHandler : campaignHandler;
    await handler(req, res);
    return jsonResponse(res._getStatusCode(), res._getJSONData());
  }) as unknown as typeof fetch;

  const { store } = world;
  const save = async () => {
    useCampaignPersistenceStore.getState().markDirty();
    expect(
      await useCampaignPersistenceStore.getState().saveCampaign(),
    ).toMatchObject({ status: 'saved' });
    await drain(world.held);
  };
  await save();
  expect(await store.getState().retryOutcomeApplication(BATTLE)).toBe(true);
  await save();
  return { ...world, save, id: store.getState().campaign!.id };
}

const pilotEntry = (pilotId: string) =>
  useCampaignRosterStore.getState().pilots.find((p) => p.pilotId === pilotId)!;

it('shows the server who hosts an open co-op session', async () => {
  const { store, id } = await countedBattle();
  const campaign = store.getState().campaign!;
  store.setState({
    campaign: {
      ...campaign,
      coopSession: createHostCoopSession('ROOM', 'session-1'),
    },
  });
  storeCoopCampaignToken({
    matchId: 'session-1',
    playerId: 'gm',
    wireToken: 'the-wire-token',
    displayName: 'Game Master',
  });
  await loadCorrectableBattles(id);
  expect(global.fetch).toHaveBeenCalledWith(
    `/api/campaigns/${id}/battle-corrections`,
    expect.objectContaining({
      headers: { Authorization: 'Bearer the-wire-token' },
    }),
  );
});

// 1 for the battle and 2 for the kills, whoever won; the dead get only the 2.
it.each([
  { correction: { winner: 'draw' as const }, xp: 3 },
  { correction: { pilotHits: { 'unit-alpha': 1 } }, xp: 3 },
  { correction: { pilotHits: { 'unit-alpha': 6 } }, xp: 2 },
])(
  'counts the result corrected by $correction once, for the campaign and the pilot',
  async ({ correction, xp }) => {
    const { store, held, id, pilotId, save } = await countedBattle();
    expect(serverPilot(pilotId)!.career!.xp).toBe(3);
    store.getState().appendActivityLogEntry({
      id: 'lost-day',
      category: 'medical',
      timestamp: new Date().toISOString(),
      campaignDay: 9,
      campaignDate: '3025-06-19',
      message: 'Alpha recovered',
    } as Parameters<
      ReturnType<typeof store.getState>['appendActivityLogEntry']
    >[0]);

    const { version, battles } = await loadCorrectableBattles(id);
    expect(battles.map(({ matchId }) => matchId)).toEqual([BATTLE]);
    expect(
      await correctCountedBattle(id, {
        matchId: BATTLE,
        baseVersion: version,
        reason: 'The objective was theirs.',
        correction,
      }),
    ).toBeNull();
    await drain(held);
    await save();

    const { campaign, pendingBattleOutcomes, activityLog } = store.getState();
    expect(pendingBattleOutcomes).toEqual([]);
    expect(campaign!.processedBattleIds).toEqual([BATTLE]);
    expect(campaign!.battleCorrections).toHaveLength(1);
    expect(campaign!.battleCorrections![0]).toMatchObject({
      before: { winner: GameSide.Player },
      after: { winner: correction.winner ?? GameSide.Player },
    });
    expect(activityLog.map((entry) => entry.id)).not.toContain('lost-day');
    expect(pilotEntry(pilotId).campaignXpEarned).toBe(xp);
    expect(serverPilot(pilotId)!.career!.xp).toBe(xp);
    expect(vaultPilot(pilotId)!.career!.xp).toBe(xp);
    expect(
      serverPilot(pilotId)!.battleRecords!.filter((r) => r.matchId === BATTLE),
    ).toHaveLength(1);
  },
);

it('says the campaign may have gone back when the answer is lost', async () => {
  const { id } = await countedBattle();
  const { version } = await loadCorrectableBattles(id);
  const answered = global.fetch;
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    const response = await answered(String(url), init);
    if (String(url).endsWith('/battle-corrections'))
      throw new TypeError('gone');
    return response;
  }) as unknown as typeof fetch;
  await expect(
    correctCountedBattle(id, {
      matchId: BATTLE,
      baseVersion: version,
      reason: 'The line dropped.',
      correction: { winner: 'draw' },
    }),
  ).rejects.toThrow('may have gone back already');
});

it('changes nothing when the campaign was saved since the game master looked', async () => {
  const { store, id, save } = await countedBattle();
  const { version } = await loadCorrectableBattles(id);
  await save();
  const before = store.getState().campaign;
  await expect(
    correctCountedBattle(id, {
      matchId: BATTLE,
      baseVersion: version,
      reason: 'Too late.',
      correction: { winner: 'draw' },
    }),
  ).rejects.toThrow('The campaign has changed since');
  expect(store.getState().campaign).toBe(before);
});

describe('a page left open from before a correction', () => {
  /** Another window corrects the battle; this one keeps what it had. */
  async function leftOpen() {
    const world = await countedBattle();
    const { store, id, pilotId, held, save } = world;
    const stores = [
      store,
      useCampaignRosterStore,
      useCampaignPersistenceStore,
      usePilotStore,
    ];
    const old = stores.map((each) => each.getState());
    const { version } = await loadCorrectableBattles(id);
    await correctCountedBattle(id, {
      matchId: BATTLE,
      baseVersion: version,
      reason: 'It never took place like that.',
      correction: { pilotHits: { 'unit-alpha': 6 } },
    });
    await drain(held);
    await save();
    expect(serverPilot(pilotId)!.career!.xp).toBe(2);
    stores.forEach((each, index) =>
      (each.setState as (state: unknown) => void)(old[index]),
    );
    resetCampaignPilotRecordsForTests();
    expect(pilotEntry(pilotId).campaignXpEarned).toBe(3);
    expect(store.getState().campaign!.battleCorrections).toBeUndefined();
    return world;
  }

  it('does not add the old experience, and takes the corrected campaign', async () => {
    const { store, held, pilotId } = await leftOpen();
    expect(await syncCampaignPilotRecords()).toBe(false);
    await flush();
    await drain(held);
    expect(serverPilot(pilotId)!.career!.xp).toBe(2);
    expect(store.getState().campaign!.battleCorrections).toHaveLength(1);
    expect(pilotEntry(pilotId).campaignXpEarned).toBe(2);
    expect(vaultPilot(pilotId)!.career!.xp).toBe(2);
    // From here on it is a page like any other.
    expect(await syncCampaignPilotRecords()).toBe(true);
    expect(serverPilot(pilotId)!.career!.xp).toBe(2);
  });

  it('keeps an unsaved change for the player to decide on', async () => {
    const { store, held, pilotId } = await leftOpen();
    const campaign = store.getState().campaign!;
    store.setState({ campaign: { ...campaign, name: 'My new name' } });
    useCampaignPersistenceStore.getState().markDirty();
    expect(await syncCampaignPilotRecords()).toBe(false);
    await flush();
    await drain(held);
    expect(serverPilot(pilotId)!.career!.xp).toBe(2);
    expect(store.getState().campaign!.name).toBe('My new name');
    expect(useCampaignPersistenceStore.getState()).toMatchObject({
      saveState: 'conflict',
      dirty: true,
    });
    // Asked again, it still decides nothing for the player.
    expect(await syncCampaignPilotRecords()).toBe(false);
    await flush();
    expect(store.getState().campaign!.name).toBe('My new name');
  });

  it('is served without the lost experience when it runs an older version of the app', async () => {
    const { pilotId, id } = await leftOpen();
    const response = await fetch('/api/pilots/campaign-roster', {
      method: 'POST',
      body: JSON.stringify(
        campaignPilotRecords(id, useCampaignRosterStore.getState().pilots),
      ),
    });
    expect(response.status).toBe(200);
    expect(serverPilot(pilotId)!.career!.xp).toBe(2);
  });
});
