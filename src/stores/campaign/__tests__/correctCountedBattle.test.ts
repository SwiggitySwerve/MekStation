/**
 * A counted battle is corrected from the browser and counts again at once.
 * The stores, the campaign, pilot and correction routes and SQLite are the
 * real ones.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import type { ICampaign } from '@/types/campaign/Campaign';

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

import { installCampaignPersistenceWiring } from '../campaignPersistenceWiring';
import {
  resetCampaignPilotRecordsForTests,
  syncCampaignPilotRecords,
} from '../campaignPilotRecords';
import { hearCampaignSave } from '../campaignSaveAnnouncements';
import {
  correctCountedBattle,
  loadCorrectableBattles,
} from '../correctCountedBattle';
import {
  BATTLE,
  buildBattleWorld,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';
import { countCopies, oldSalvage } from './unreadCampaignCopies.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

beforeEach(resetDayWorld);
afterEach(resetDayWorld);

/** The world with real campaign routes, and pilot requests answered at once. */
async function countedBattle(earlier: Partial<ICampaign> = {}) {
  const world = await buildBattleWorld('single');
  // The saved launch maps Alpha's damage to this roster unit.
  useCampaignRosterStore.getState().addUnit({
    unitId: 'unit-alpha',
    unitRef: 'locust-lct-1v',
    unitSource: 'canonical',
    unitName: 'Alpha',
    chassisVariant: 'Locust LCT-1V',
    readiness: 'Ready',
    pilotId: world.pilotId,
  });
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
  await store.getState().updateCampaign(earlier);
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

it('counts a corrected battle again after the copies older versions left are gone', async () => {
  const earlier = oldSalvage(['earlier']);
  const { store, held, id, save } = await countedBattle(earlier);
  const salvageOf = (of: ICampaign) => ({
    copies: countCopies(of),
    award: of.salvageAllocations!.earlier.mercenaryAward,
  });
  const light = {
    copies: 0,
    award: earlier.salvageAllocations.earlier.mercenaryAward,
  };
  expect(salvageOf(store.getState().campaign!)).toEqual(light);

  const { version } = await loadCorrectableBattles(id);
  expect(
    await correctCountedBattle(id, {
      matchId: BATTLE,
      baseVersion: version,
      reason: 'The objective was theirs.',
      correction: { winner: 'draw' },
    }),
  ).toBeNull();
  await drain(held);
  await save();
  const campaign = store.getState().campaign!;
  expect(campaign.processedBattleIds).toEqual([BATTLE]);
  expect(campaign.battleCorrections).toHaveLength(1);
  expect(salvageOf(campaign)).toEqual(light);
});

it('opens the campaign over no other one the player went to meanwhile', async () => {
  const { store, id } = await countedBattle();
  const { version } = await loadCorrectableBattles(id);
  const answered = global.fetch;
  let other = '';
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    const response = await answered(String(url), init);
    if (String(url).endsWith('/battle-corrections'))
      other = store.getState().createCampaign('Other', 'davion') as string;
    return response;
  }) as unknown as typeof fetch;
  await expect(
    correctCountedBattle(id, {
      matchId: BATTLE,
      baseVersion: version,
      reason: 'The objective was theirs.',
      correction: { winner: 'draw' },
    }),
  ).resolves.toMatch(/could not load it/);
  expect(store.getState().campaign!.id).toBe(other);
});

it('lets another campaign open that was asked for meanwhile', async () => {
  const { store, id } = await countedBattle();
  const persistence = useCampaignPersistenceStore.getState();
  const other = store.getState().createCampaign('Other', 'davion') as string;
  await persistence.saveCampaign();
  await persistence.loadCampaign(id);
  const { version } = await loadCorrectableBattles(id);
  const answered = global.fetch;
  let arrive!: () => void;
  const held = new Promise<void>((resolve) => (arrive = resolve));
  let opening: Promise<boolean> | undefined;
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (String(url).endsWith('/battle-corrections'))
      opening = persistence.loadCampaign(other);
    if (String(url).endsWith(other)) await held;
    return answered(String(url), init);
  }) as unknown as typeof fetch;
  await expect(
    correctCountedBattle(id, {
      matchId: BATTLE,
      baseVersion: version,
      reason: 'The objective was theirs.',
      correction: { winner: 'draw' },
    }),
  ).resolves.toMatch(/could not load it/);
  arrive();
  expect(await opening).toBe(true);
  expect(store.getState().campaign!.id).toBe(other);
});

it('never counts the next campaign’s battle when the pilots arrive after a correction', async () => {
  const { store, id, outcome } = await countedBattle();
  const { version } = await loadCorrectableBattles(id);
  const answered = global.fetch;
  const apply = jest.fn(() => true);
  let other = '';
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    const response = await answered(String(url), init);
    if (
      String(url) === '/api/pilots' &&
      store.getState().campaign?.battleCorrections?.length
    ) {
      other = store.getState().createCampaign('Other', 'davion') as string;
      store.setState({
        pendingBattleOutcomes: [{ ...outcome, matchId: 'another-battle' }],
        retryOutcomeApplication: apply,
      });
    }
    return response;
  }) as unknown as typeof fetch;
  const result = await correctCountedBattle(id, {
    matchId: BATTLE,
    baseVersion: version,
    reason: 'The objective was theirs.',
    correction: { winner: 'draw' },
  });
  expect(other).not.toBe('');
  expect(store.getState().campaign!.id).toBe(other);
  expect(apply).not.toHaveBeenCalled();
  expect(result).toMatch(/could not load it/);
});

it.each(['before', 'after'])(
  'loads the campaign again when it was left and opened again %s the server went back',
  async (when) => {
    const { store, id, held, save } = await countedBattle();
    const persistence = useCampaignPersistenceStore.getState();
    const other = store.getState().createCampaign('Other', 'davion') as string;
    await persistence.saveCampaign();
    await persistence.loadCampaign(id);
    const { version } = await loadCorrectableBattles(id);
    const answered = global.fetch;
    global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
      const corrects = String(url).endsWith('/battle-corrections');
      const comeBack = async () => {
        await persistence.loadCampaign(other);
        await persistence.loadCampaign(id);
      };
      if (corrects && when === 'before') await comeBack();
      const response = await answered(String(url), init);
      if (corrects && when === 'after') await comeBack();
      return response;
    }) as unknown as typeof fetch;
    await expect(
      correctCountedBattle(id, {
        matchId: BATTLE,
        baseVersion: version,
        reason: 'The objective was theirs.',
        correction: { winner: 'draw' },
      }),
    ).resolves.toBeNull();
    await drain(held);
    expect(store.getState().campaign).toMatchObject({ id });
    expect(store.getState().campaign!.battleCorrections).toHaveLength(1);
    // The next change is saved: the page is at the version the server has.
    await store.getState().updateCampaign({ description: 'and on' });
    await save();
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
    installCampaignPersistenceWiring();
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

  /** The matches on a pilot's record, and whether they lived through each. */
  const fought = (pilot: ReturnType<typeof vaultPilot> | null) =>
    pilot?.battleRecords?.map(({ matchId, survived }) => [matchId, survived]);
  const CORRECTED = [[BATTLE, false]];
  const save = (pilotId: string) =>
    usePilotStore.getState().savePilotAwards(pilotId);
  /** This page also counted a battle that the correction took back. */
  const countLostBattle = (pilotId: string) =>
    usePilotStore.setState(({ pilots }) => ({
      pilots: pilots.map((pilot) =>
        pilot.id === pilotId
          ? {
              ...pilot,
              battleRecords: [
                ...pilot.battleRecords!,
                { ...pilot.battleRecords![0], matchId: 'lost-battle' },
              ],
            }
          : pilot,
      ),
    }));

  it('does not write its battle records and awards over the corrected ones', async () => {
    const { held, pilotId } = await leftOpen();
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
    expect(fought(vaultPilot(pilotId))).toEqual([[BATTLE, true]]);
    countLostBattle(pilotId);
    expect(await save(pilotId)).toBe(false);
    await flush();
    await drain(held);
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
    expect(fought(vaultPilot(pilotId))).toEqual(CORRECTED);
    expect(pilotEntry(pilotId).campaignXpEarned).toBe(2);
    expect(await save(pilotId)).toBe(true);
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
  });

  it('writes nothing for a campaign it says too little about', async () => {
    const { pilotId, id } = await leftOpen();
    const response = await fetch(`/api/pilots/${pilotId}`, {
      method: 'PUT',
      body: JSON.stringify({
        battleRecords: [],
        campaign: { campaignId: id },
      }),
    });
    expect(response.status).toBe(400);
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
  });

  it('does not bring them back later from a save that was cut off', async () => {
    const { held, pilotId } = await leftOpen();
    countLostBattle(pilotId);
    const answered = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new TypeError('offline'));
    expect(await save(pilotId)).toBe(false);
    global.fetch = answered;
    expect(localStorage.getItem(`mekstation:unsaved-pilot:${pilotId}`)).toMatch(
      'lost-battle',
    );
    // The page takes the corrected campaign and reads the pilots again.
    await syncCampaignPilotRecords();
    await flush();
    await drain(held);
    await flush();
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
    expect(fought(vaultPilot(pilotId))).toEqual(CORRECTED);
    expect(
      localStorage.getItem(`mekstation:unsaved-pilot:${pilotId}`),
    ).toBeNull();
  });

  const arrival = async (id: string) => {
    const row = await (await fetch(`/api/campaigns/${id}`)).json();
    hearCampaignSave({
      campaignId: id,
      version: (row as { version: number }).version,
    });
  };

  it('reads the pilots again when it takes the corrected campaign from another window', async () => {
    const { store, held, pilotId, id } = await leftOpen();
    await arrival(id);
    await flush();
    await drain(held);
    expect(store.getState().campaign!.battleCorrections).toHaveLength(1);
    expect(fought(vaultPilot(pilotId))).toEqual(CORRECTED);
  });

  it('writes no old records when the pilots cannot be read after the corrected campaign arrives', async () => {
    const { store, held, pilotId, id } = await leftOpen();
    const answered = global.fetch;
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/api/pilots')
        ? Promise.reject(new TypeError('offline'))
        : answered(input, init),
    ) as typeof fetch;
    await arrival(id);
    await flush();
    await drain(held);
    global.fetch = answered;
    expect(store.getState().campaign!.battleCorrections).toHaveLength(1);
    expect(await save(pilotId)).toBe(false);
    await drain(held);
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
    // The page shows no pilots, and a finished battle waits for them.
    expect(usePilotStore.getState()).toMatchObject({
      pilots: [],
      vaultLoaded: false,
    });
    await usePilotStore.getState().loadPilots();
    expect(fought(vaultPilot(pilotId))).toEqual(CORRECTED);
    expect(await save(pilotId)).toBe(true);
  });

  it('writes no old records while the pilots are being read', async () => {
    const { store, held, pilotId, id } = await leftOpen();
    let asked: Promise<boolean> | undefined;
    const stop = store.subscribe(({ campaign }) => {
      if (campaign?.battleCorrections?.length)
        asked ??= Promise.resolve().then(() => save(pilotId));
    });
    await arrival(id);
    await flush();
    await drain(held);
    stop();
    expect(await asked).toBe(false);
    await flush();
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
    expect(fought(vaultPilot(pilotId))).toEqual(CORRECTED);
  });

  it('writes no old records after the campaign was closed and opened again', async () => {
    const { store, held, pilotId, id } = await leftOpen();
    store.setState({ campaign: null });
    expect(await useCampaignPersistenceStore.getState().loadCampaign(id)).toBe(
      true,
    );
    await flush();
    await drain(held);
    expect(store.getState().campaign!.battleCorrections).toHaveLength(1);
    await save(pilotId);
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
  });

  it('drops what an earlier save left when the campaign was corrected since', async () => {
    const { held, pilotId, id } = await leftOpen();
    countLostBattle(pilotId);
    const answered = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new TypeError('offline'));
    expect(await save(pilotId)).toBe(false);
    global.fetch = answered;
    // Saves whatever the page shows, as soon as it shows it.
    const shown: unknown[] = [];
    const stop = usePilotStore.subscribe(({ pilots }) => {
      const records = fought(pilots.find(({ id: own }) => own === pilotId));
      if (!records || shown.length > 3) return;
      shown.push(records);
      void save(pilotId);
    });
    await arrival(id);
    await flush();
    await drain(held);
    stop();
    await flush();
    expect(shown.length).toBeGreaterThan(0);
    for (const records of shown) expect(records).toEqual(CORRECTED);
    expect(fought(vaultPilot(pilotId))).toEqual(CORRECTED);
    expect(fought(serverPilot(pilotId))).toEqual(CORRECTED);
    expect(
      localStorage.getItem(`mekstation:unsaved-pilot:${pilotId}`),
    ).toBeNull();
  });
});
