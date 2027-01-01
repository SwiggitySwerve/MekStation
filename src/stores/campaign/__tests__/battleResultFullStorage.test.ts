/**
 * A battle result while the browser storage is full: it goes to the server, it
 * counts as taken only once one of the two has it, and it counts once.
 */
import 'fake-indexeddb/auto';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { toast as showToast } from '@/components/shared/Toast';
import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import { CAMPAIGN_SAVE_MAX_BYTES } from '@/lib/campaign/persistence/campaignSaveLimit';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import { applyOrTakeBack } from '@/stores/campaign/campaignApplyKeeping';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import {
  isResultOnServer,
  RESULT_ROOM,
  resultBeingSent,
  whyResultHasNoPlace,
} from '@/stores/campaign/campaignResultKeeping';
import { applyReviewedOutcome } from '@/stores/campaign/reviewedOutcome';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const toast = jest.mocked(showToast);

/** Lets the requests a publish started finish. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

const { setImmediate: nextTurn } =
  jest.requireActual<typeof import('timers')>('timers');

/** Turns the real event loop, also under fake timers, until `check` holds. */
async function until(check: () => boolean): Promise<void> {
  for (let turn = 0; turn < 1000 && !check(); turn += 1)
    await new Promise<void>((resolve) => {
      nextTurn(resolve);
    });
  expect(check()).toBe(true);
}

const MATCH = 'match-full';

const outcome: ICombatOutcome = {
  version: COMBAT_OUTCOME_VERSION,
  matchId: MATCH,
  contractId: 'contract-full',
  scenarioId: null,
  endReason: CombatEndReason.Destruction,
  report: {
    version: 1,
    matchId: MATCH,
    winner: GameSide.Player,
    reason: 'destruction',
    turnCount: 1,
    units: [],
    mvpUnitId: null,
    log: [],
  },
  unitDeltas: [],
  capturedAt: '3025-06-15T12:00:00Z',
};

interface IServer {
  record: SerializedCampaign | null;
  /** Requests get no answer. */
  down: boolean;
  puts: number;
}
let server: IServer;

const answer = (status: number, body: unknown): Response =>
  ({
    ok: status < 300,
    status,
    json: async () => structuredCloneOf(body),
  }) as Response;

const structuredCloneOf = (body: unknown): unknown =>
  JSON.parse(JSON.stringify(body));

/** The campaign record route with its version check. */
function serve(): void {
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (server.down) throw new TypeError('network down');
    if (!String(url).startsWith('/api/campaigns/')) return answer(404, {});
    if (init?.method !== 'PUT')
      return server.record ? answer(200, server.record) : answer(404, {});
    server.puts += 1;
    const { envelope, baseVersion } = JSON.parse(String(init.body)) as {
      envelope: SerializedCampaign;
      baseVersion: number;
    };
    const version = server.record?.version ?? 0;
    if (baseVersion !== version)
      return answer(409, {
        kind: 'conflict',
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: version,
        current: server.record,
      });
    server.record = { ...envelope, version: version + 1 };
    return answer(200, server.record);
  }) as unknown as typeof fetch;
}

/** Browser storage with room for `free` more characters. */
function limitStorage(free: number): jest.SpyInstance {
  const used = (): number =>
    Object.keys(localStorage).reduce(
      (sum, key) => sum + key.length + localStorage.getItem(key)!.length,
      0,
    );
  const room = used() + free;
  const write = Storage.prototype.setItem;
  return jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      const old = this.getItem(key);
      const freed = old === null ? 0 : key.length + old.length;
      if (used() - freed + key.length + value.length > room)
        throw new DOMException('exceeded the quota', 'QuotaExceededError');
      write.call(this, key, value);
    });
}

const persistence = () => useCampaignPersistenceStore.getState();
const campaignStore = () => getCampaignStore().getState();

/** A saved campaign, open on a page that saves it by itself. */
async function openSavedCampaign(): Promise<string> {
  const id = campaignStore().createCampaign('Full Storage Co.', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  installCampaignPersistenceWiring();
  await persistence().saveCampaign();
  campaignStore().updateCampaign({ name: 'Full Storage Company' });
  await persistence().saveCampaign();
  expect(server.record?.version).toBe(2);
  return id;
}

/** A new page of the same browser: only what is stored is left. */
function reload(): void {
  const stored = Object.keys(localStorage).map(
    (key) => [key, localStorage.getItem(key)!] as const,
  );
  uninstallCampaignPersistenceWiring();
  persistence().reset();
  resetCampaignStore();
  // The resets write too; a page that goes away does not.
  localStorage.clear();
  stored.forEach(([key, value]) => localStorage.setItem(key, value));
  getCampaignStore();
}

/**
 * 3.1 million characters that packing leaves as long. The browser stores a
 * waiting log packed, and this one still needs all of its room.
 */
const UNPACKABLE = (() => {
  let state = 1;
  const next = () => {
    state = (state * 48_271) % 2_147_483_647;
    return state.toString(36).slice(-5).padStart(5, '0');
  };
  return Array.from({ length: 620_000 }, next).join('');
})();

/** The result of a battle of twelve, as large as the browser stored one. */
function largeOutcome(matchId: string): ICombatOutcome {
  const { report } = outcome;
  const event = {
    id: 'filler',
    gameId: matchId,
    sequence: 0,
    timestamp: '',
    type: 'filler',
    turn: 1,
    phase: 'end',
    payload: { text: UNPACKABLE },
  };
  return {
    ...outcome,
    matchId,
    report: {
      ...report,
      matchId,
      log: [event] as unknown as typeof report.log,
    },
  };
}
const publishLarge = (matchId: string): boolean =>
  publishCombatOutcome({ matchId, outcome: largeOutcome(matchId) });

const publish = (): boolean =>
  publishCombatOutcome({ matchId: MATCH, outcome });
const matchIds = (results: readonly { matchId: string }[] = []): string[] =>
  results.map(({ matchId }) => matchId);
const onServer = (): string[] =>
  matchIds(server.record?.body.pendingBattleOutcomes);

const messages = (): string[] =>
  toast.mock.calls.map(([config]) => (config as { message: string }).message);

/** Without the ordinary notice that a save failed. */
const aboutStorage = (): string[] =>
  messages().filter((one) => !/save failed/.test(one));

beforeEach(() => {
  localStorage.clear();
  toast.mockClear();
  server = { record: null, down: false, puts: 0 };
  serve();
});
afterEach(() => {
  // The page also remembers unsaved edits. The next test must not keep them.
  localStorage.clear();
  reload();
  uninstallCampaignPersistenceWiring();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('saving and opening a campaign while the browser storage is full', () => {
  it('opens the newer campaign the server has, with the result in it', async () => {
    const id = await openSavedCampaign();
    limitStorage(100);
    publish();
    await persistence().saveCampaign();
    expect(onServer()).toEqual([MATCH]);

    reload();
    expect(campaignStore().pendingBattleOutcomes).toEqual([]);

    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(persistence().saveState).toBe('saved');
    expect(matchIds(campaignStore().pendingBattleOutcomes)).toEqual([MATCH]);
  });

  it('opens it without a false conflict when an edit was stored just before', async () => {
    const id = await openSavedCampaign();
    // Stored with the note that the server does not have it yet.
    campaignStore().updateCampaign({ name: 'Renamed Company' });
    limitStorage(100);
    publish();
    await persistence().saveCampaign();

    reload();

    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(persistence().saveState).toBe('saved');
    expect(campaignStore().campaign?.name).toBe('Renamed Company');
    expect(matchIds(campaignStore().pendingBattleOutcomes)).toEqual([MATCH]);
  });

  it('keeps the note of an unsaved edit while the server has not taken it', async () => {
    const id = await openSavedCampaign();
    campaignStore().updateCampaign({ name: 'Renamed Company' });
    limitStorage(100);
    server.down = true;
    publish();
    await persistence().saveCampaign();

    reload();
    server.down = false;

    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(campaignStore().campaign?.name).toBe('Renamed Company');
    expect(persistence().dirty).toBe(true);
  });
});

describe('a battle result offered while the browser storage is full', () => {
  it('reaches the server at once, and is taken when it is offered again', async () => {
    await openSavedCampaign();
    limitStorage(100);

    expect(publish()).toBe(false);
    await settled();

    expect(onServer()).toEqual([MATCH]);
    expect(messages()).toEqual([
      expect.stringMatching(/kept on the server.*storage is full.*make room/),
    ]);
    expect(publish()).toBe(true);
    expect(matchIds(campaignStore().pendingBattleOutcomes)).toEqual([MATCH]);
  });

  it('is not taken while neither has it, says so, and goes out when the server is back', async () => {
    await openSavedCampaign();
    limitStorage(100);
    server.down = true;

    expect(publish()).toBe(false);
    await settled();
    expect(publish()).toBe(false);
    await settled();
    expect(aboutStorage()).toEqual([
      expect.stringMatching(
        /not stored yet.*storage is full.*MekStation did not answer.*leave this page.*make room/,
      ),
    ]);

    server.down = false;
    expect(publish()).toBe(false);
    await settled();
    expect(onServer()).toEqual([MATCH]);
    expect(publish()).toBe(true);
  });

  it('is offered again on a battle page after a reload: it joins the newer campaign', async () => {
    await openSavedCampaign();
    limitStorage(100);
    // Another device renamed the company; this browser cannot store that.
    server.record = {
      ...server.record!,
      version: 3,
      body: { ...server.record!.body, name: 'Renamed Elsewhere' },
    };
    reload();

    expect(publish()).toBe(false);
    await settled();

    expect(onServer()).toEqual([MATCH]);
    expect(server.record?.body.name).toBe('Renamed Elsewhere');
    expect(publish()).toBe(true);
  });

  it('is not counted twice when the server has already applied it', async () => {
    await openSavedCampaign();
    limitStorage(100);
    server.record = {
      ...server.record!,
      version: 3,
      body: { ...server.record!.body, processedBattleIds: [MATCH] },
    };
    reload();

    publish();
    await settled();

    expect(onServer()).toEqual([]);
    expect(server.record?.body.processedBattleIds).toEqual([MATCH]);
    expect(campaignStore().pendingBattleOutcomes).toEqual([]);
    expect(messages()).toEqual([]);
    expect(publish()).toBe(true);
  });

  it('stays with a co-op host whose save was refused', async () => {
    await openSavedCampaign();
    const { campaign } = campaignStore();
    getCampaignStore().setState({
      campaign: {
        ...campaign!,
        coopSession: createHostCoopSession('ROOM13', 'match-room'),
      },
    });
    await persistence().saveCampaign();
    limitStorage(100);
    server.down = true;

    expect(publish()).toBe(false);
    await settled();
    expect(matchIds(campaignStore().pendingBattleOutcomes)).toEqual([MATCH]);

    server.down = false;
    publish();
    await settled();
    expect(onServer()).toEqual([MATCH]);
    expect(publish()).toBe(true);
  });
});

describe('battles of twelve units, whose results take 3.1 million characters', () => {
  /** What a browser holds. */
  const BROWSER = 5_200_000;

  it('are not fought while one waits and the server is away', async () => {
    await openSavedCampaign();
    limitStorage(BROWSER);
    expect(await whyResultHasNoPlace()).toBeNull();
    expect(publishLarge('first')).toBe(true);
    await persistence().saveCampaign();

    server.down = true;
    expect(await whyResultHasNoPlace()).toMatch(
      /was not fought.*MekStation did not answer.*First apply the battle results that wait for review/,
    );

    server.down = false;
    expect(await campaignStore().retryOutcomeApplication('first')).toBe(true);
    server.down = true;
    expect(await whyResultHasNoPlace()).toBeNull();
  });

  it('keep both results when the second does not fit in the browser', async () => {
    await openSavedCampaign();
    limitStorage(BROWSER);
    expect(publishLarge('first')).toBe(true);
    expect(await whyResultHasNoPlace()).toBeNull();
    expect(publishLarge('second')).toBe(false);
    expect(await resultBeingSent('second')).toBeNull();
    expect(onServer()).toEqual(['first', 'second']);
    expect(publishLarge('second')).toBe(true);
  });

  it.each([
    [1_000_000, 'browser'],
    [2_500_000, 'server'],
  ])(
    'keep the first result of a campaign of %i characters in the %s',
    async (size, place) => {
      await openSavedCampaign();
      campaignStore().updateCampaign({ description: 'x'.repeat(size) });
      await persistence().saveCampaign();
      const stored = localStorage.getItem('campaign-store')!.length;
      expect(stored).toBeGreaterThan(size);
      limitStorage(BROWSER - stored);

      expect(await whyResultHasNoPlace()).toBeNull();
      expect(publishLarge('first')).toBe(place === 'browser');
      // Null once the server has it, undefined when nothing had to be sent.
      expect(await resultBeingSent('first')).toBe(
        place === 'server' ? null : undefined,
      );
      if (place === 'server') expect(onServer()).toEqual(['first']);
      else expect(localStorage.getItem('campaign-store')).toContain('"first"');
    },
  );

  it('are not fought when the server could not take another result', async () => {
    const id = await openSavedCampaign();
    limitStorage(100);
    server.record = {
      ...server.record!,
      version: 3,
      body: {
        ...server.record!.body,
        description: 'x'.repeat(CAMPAIGN_SAVE_MAX_BYTES - RESULT_ROOM),
      },
    };
    await persistence().loadCampaign(id);
    expect(await whyResultHasNoPlace()).toMatch(
      /was not fought.*grown too large.*First apply the battle results/,
    );
  });

  it('never keep a guest from a battle: the host keeps its result', async () => {
    await openSavedCampaign();
    getCampaignStore().setState(({ campaign }) => ({
      campaign: {
        ...campaign!,
        coopSession: {
          ...createHostCoopSession('ROOM13', 'match-room'),
          mode: 'guest',
        },
      },
    }));
    limitStorage(100);
    server.down = true;
    expect(await whyResultHasNoPlace()).toBeNull();
  });
});

describe('applying a waiting result while the browser storage is full', () => {
  const applied = () => ({
    processed: server.record?.body.processedBattleIds ?? [],
    recent: matchIds(server.record?.body.recentlyAppliedOutcomes),
    waiting: onServer(),
  });

  /** A company with the result queued, stored in the browser and on the server. */
  async function openWithResult(coop: boolean): Promise<string> {
    const id = await openSavedCampaign();
    if (coop)
      getCampaignStore().setState(({ campaign }) => ({
        campaign: {
          ...campaign!,
          coopSession: createHostCoopSession('ROOM13', 'match-room'),
        },
      }));
    expect(publish()).toBe(true);
    await persistence().saveCampaign();
    expect(applied()).toEqual({ processed: [], recent: [], waiting: [MATCH] });
    return id;
  }

  it.each([
    ['single-player', false],
    ['co-op host', true],
  ])('%s: the server gets the applied battle', async (_name, coop) => {
    await openWithResult(coop);
    limitStorage(0);

    expect(await campaignStore().retryOutcomeApplication(MATCH)).toBe(true);

    expect(applied()).toEqual({
      processed: [MATCH],
      recent: [MATCH],
      waiting: [],
    });
    expect(aboutStorage()).toEqual([
      expect.stringMatching(/outcome was applied and is kept on the server/),
    ]);
  });

  it.each([
    ['single-player', false],
    ['co-op host', true],
  ])(
    '%s: nothing is applied when no save gets through, also after a reload',
    async (_name, coop) => {
      const id = await openWithResult(coop);
      limitStorage(0);
      server.down = true;

      expect(await campaignStore().retryOutcomeApplication(MATCH)).toBe(false);

      const state = campaignStore();
      expect(state.outcomeApplyErrors[MATCH]).toMatch(
        /outcome was not applied.*storage is full.*MekStation did not answer.*Nothing was changed/,
      );
      expect(aboutStorage()).toEqual([]);
      expect(state.processedBattleIds).toEqual([]);
      expect(state.campaign?.processedBattleIds ?? []).toEqual([]);
      expect(state.reviewReady(MATCH)).toBe(true);

      server.down = false;
      reload();
      expect(await persistence().loadCampaign(id)).toBe(true);
      expect(campaignStore().reviewReady(MATCH)).toBe(true);
      expect(await campaignStore().retryOutcomeApplication(MATCH)).toBe(true);
      expect(applied()).toEqual({
        processed: [MATCH],
        recent: [MATCH],
        waiting: [],
      });
    },
  );
});

describe('another campaign is opened while a result is on its way', () => {
  async function sendWhileFull(host = false) {
    const id = await openSavedCampaign();
    const other = 'campaign-other';
    const otherRecord = JSON.parse(
      JSON.stringify(server.record).split(id).join(other),
    ) as SerializedCampaign;
    if (host) {
      getCampaignStore().setState(({ campaign }) => ({
        campaign: {
          ...campaign!,
          coopSession: createHostCoopSession('ROOM13', 'match-room'),
        },
      }));
      expect((await persistence().saveCampaign()).status).toBe('saved');
    }
    const ownServer = global.fetch;
    let release!: (lost: boolean) => void;
    const sent: string[] = [];
    global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
      const isOther = String(url).endsWith(other);
      if (init?.method === 'PUT') sent.push(isOther ? other : id);
      if (isOther && init?.method !== 'PUT') return answer(200, otherRecord);
      if (isOther || init?.method !== 'PUT') return ownServer(url as string);
      if (await new Promise<boolean>((resolve) => (release = resolve)))
        throw new TypeError('network down');
      return ownServer(url as string, init);
    }) as unknown as typeof fetch;
    limitStorage(100);
    expect(publish()).toBe(false);
    await until(() => sent.length > 0);
    expect(sent).toEqual([id]);
    const sending = resultBeingSent(MATCH);
    expect(sending).toBeDefined();
    const releaseLatest = (lost: boolean) => release(lost);
    return { id, other, sent, release, releaseLatest, sending };
  }

  it('keeps the only host result when leaving would discard it before a refusal', async () => {
    const { id, other, sent, release, sending } = await sendWhileFull(true);
    const left = await persistence().loadCampaign(other);
    expect(left).toBe(false);
    release(true);
    expect(await sending).toBeTruthy();

    expect(campaignStore().campaign?.id).toBe(id);
    expect(matchIds(campaignStore().pendingBattleOutcomes)).toEqual([MATCH]);
    expect(onServer()).toEqual([]);
    expect(sent).toEqual([id]);
    expect(messages()).toContainEqual(expect.stringMatching(/not stored yet/));

    serve();
    expect(publish()).toBe(false);
    await until(() => isResultOnServer(MATCH));
    expect(onServer()).toEqual([MATCH]);
    expect(publish()).toBe(true);
  });

  it('counts a server receipt only for the campaign that sent the result', async () => {
    const { other, release, sending } = await sendWhileFull();
    release(false);
    expect(await sending).toBeNull();
    expect(isResultOnServer(MATCH)).toBe(true);

    expect(await persistence().loadCampaign(other)).toBe(true);
    expect(campaignStore().campaign?.id).toBe(other);
    expect(isResultOnServer(MATCH)).toBe(false);
  });

  it('shares one answer across offers until the server has the result', async () => {
    const { sent, release, sending } = await sendWhileFull();
    expect(publish()).toBe(false);
    expect(resultBeingSent(MATCH)).toBe(sending);
    expect(isResultOnServer(MATCH)).toBe(false);
    release(false);
    expect(await sending).toBeNull();
    expect(resultBeingSent(MATCH)).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(publish()).toBe(true);
  });

  it('keeps the new attempt when the earlier page gets a late refusal', async () => {
    const { id, sent, release, releaseLatest, sending } = await sendWhileFull();
    reload();
    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(publish()).toBe(false);
    await until(() => sent.length === 2);
    const retry = resultBeingSent(MATCH);
    expect(retry).toBeDefined();
    expect(retry).not.toBe(sending);

    release(true);
    await sending;
    const current = resultBeingSent(MATCH);
    const warnings = messages();
    releaseLatest(false);
    expect(await retry).toBeNull();
    expect(current).toBe(retry);
    expect(warnings).not.toContainEqual(
      expect.stringMatching(/not stored yet/),
    );
    expect(onServer()).toEqual([MATCH]);
    expect(publish()).toBe(true);
  });

  it('keeps the only result on this page until the server takes it', async () => {
    const { id, other, sent, release, sending } = await sendWhileFull();
    expect(await persistence().loadCampaign(other)).toBe(false);
    expect(persistence().errorMessage).toMatch(
      /Full Storage Company.*storage is full/,
    );
    expect(campaignStore().campaign?.id).toBe(id);
    expect(matchIds(campaignStore().pendingBattleOutcomes)).toEqual([MATCH]);
    expect(onServer()).toEqual([]);
    release(false);
    expect(await sending).toBeNull();
    expect(onServer()).toEqual([MATCH]);
    expect(await persistence().loadCampaign(other)).toBe(true);
    expect(campaignStore().campaign?.id).toBe(other);
    expect(campaignStore().pendingBattleOutcomes).toEqual([]);
    expect(sent).toEqual([id]);
  });

  it('gets nothing of it after the page is reloaded, and the player is told', async () => {
    const { id, other, sent, release, sending } = await sendWhileFull();
    // A forced reload can still take away the page's only copy. A late
    // answer belongs to that visit, never the next campaign.
    reload();
    expect(await persistence().loadCampaign(other)).toBe(true);
    release(true);
    await sending;

    expect(campaignStore().campaign?.id).toBe(other);
    expect(campaignStore().pendingBattleOutcomes).toEqual([]);
    expect(sent).toEqual([id]);
    expect(messages()).toContainEqual(
      expect.stringMatching(
        /does not have the result.*another campaign was opened/,
      ),
    );
  });
});

describe('a roster copy the browser had no room to renew', () => {
  const missions = () => useCampaignRosterStore.getState().missionCount;
  const missionsOnServer = () =>
    server.record?.body.rosterProjection?.missionCount;

  /** The server has a newer, longer roster; the browser stores the rest. */
  async function openWithOldRosterCopy(): Promise<{
    readonly id: string;
    readonly limit: jest.SpyInstance;
  }> {
    const id = await openSavedCampaign();
    const { body } = server.record!;
    server.record = {
      ...server.record!,
      version: 3,
      body: {
        ...body,
        name: 'Short',
        rosterProjection: {
          ...body.rosterProjection!,
          missionCount: 7,
          missions: [
            {
              id: 'mission-7',
              name: 'M'.repeat(600),
              deployedUnitIds: [],
              status: 'completed',
            },
          ] as never,
        },
      },
    };
    reload();
    const limit = limitStorage(300);
    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(missions()).toBe(7);
    return { id, limit };
  }

  async function reopen(id: string): Promise<void> {
    reload();
    await useCampaignRosterStore.persist.rehydrate();
    expect(missions()).toBe(0);
    expect(await persistence().loadCampaign(id)).toBe(true);
  }

  it('gives way to the roster of the server on the next page', async () => {
    const { id, limit } = await openWithOldRosterCopy();
    await reopen(id);
    limit.mockRestore();

    expect(missions()).toBe(7);
    campaignStore().updateCampaign({ name: 'Edit' });
    await persistence().saveCampaign();
    expect(missionsOnServer()).toBe(7);
  });

  it('gives way too when the page closed with an unsaved edit', async () => {
    const { id, limit } = await openWithOldRosterCopy();
    server.down = true;
    campaignStore().updateCampaign({ name: 'Edit' });
    server.down = false;
    await reopen(id);
    limit.mockRestore();

    await persistence().saveCampaign();
    expect(server.record?.body.name).toBe('Edit');
    expect(missionsOnServer()).toBe(7);
  });

  it('stands when it holds edits the server never got', async () => {
    const id = await openSavedCampaign();
    server.down = true;
    const roster = useCampaignRosterStore;
    roster.setState({ missionCount: 3 });
    campaignStore().updateCampaign({ name: 'Edit' });
    const limit = limitStorage(50);
    expect(() => roster.setState({ activeMissionId: 'm'.repeat(100) })).toThrow(
      /storage is full/,
    );
    campaignStore().updateCampaign({ name: 'Edits' });
    server.down = false;
    reload();
    await roster.persist.rehydrate();
    limit.mockRestore();

    expect(await persistence().loadCampaign(id)).toBe(true);
    await persistence().saveCampaign();
    expect(missionsOnServer()).toBe(3);
  });

  it('gives way after an applied battle whose pilots did not fit', async () => {
    const id = await openSavedCampaign();
    const write = Storage.prototype.setItem;
    const limit = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key === CAMPAIGN_ROSTER_STORE_NAME)
          throw new DOMException('exceeded the quota', 'QuotaExceededError');
        write.call(this, key, value);
      });
    const store = getCampaignStore();
    const applied = applyOrTakeBack(
      store.setState,
      store.getState,
      campaignStore().campaign!,
      MATCH,
      (keep) => {
        // Stands for what the battle did to the crews.
        keep(() => useCampaignRosterStore.setState({ missionCount: 9 }));
        keep(() =>
          store.setState(({ campaign }) => ({
            campaign: { ...campaign!, processedBattleIds: [MATCH] },
            processedBattleIds: [MATCH],
          })),
        );
      },
    );
    expect(await applied).toBeNull();
    expect(missionsOnServer()).toBe(9);
    limit.mockRestore();

    reload();
    await useCampaignRosterStore.persist.rehydrate();
    expect(missions()).toBe(0);
    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(missions()).toBe(9);
  });
});

describe('applying on a review page opened by its own address', () => {
  const applied = () => server.record?.body.processedBattleIds ?? [];
  const apply = async () => {
    const result = await applyReviewedOutcome(getCampaignStore(), outcome);
    await settled();
    return result;
  };

  /** The page has read the stored copy; nothing asked the server yet. */
  async function openReviewPage(): Promise<string> {
    const id = await openSavedCampaign();
    expect(publish()).toBe(true);
    await persistence().saveCampaign();
    expect(onServer()).toEqual([MATCH]);
    reload();
    await useCampaignRosterStore.persist.rehydrate();
    return id;
  }

  /** On the fake clock: the waiting save goes out after 2 seconds, not before. */
  async function goesOutByItself(): Promise<void> {
    jest.mocked(global.fetch).mockClear();
    await jest.advanceTimersByTimeAsync(1_999);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(applied()).toEqual([]);

    await jest.advanceTimersByTimeAsync(1);
    await until(() => !persistence().dirty);
    expect(applied()).toEqual([MATCH]);
  }

  /** Runs past the longest wait between two tries; nothing is left waiting. */
  async function waitsRunOut(): Promise<void> {
    await jest.advanceTimersByTimeAsync(61_000);
    await until(() => persistence().saveState !== 'saving');
    expect(jest.getTimerCount()).toBe(0);
    expect(applied()).toEqual([MATCH]);
  }

  it('reaches the server at once', async () => {
    await openReviewPage();

    expect(await apply()).toEqual({ applied: true });

    expect(applied()).toEqual([MATCH]);
    expect(onServer()).toEqual([]);
  });

  it('joins a newer campaign from another device', async () => {
    await openReviewPage();
    const { record } = server;
    server.record = {
      ...record!,
      version: record!.version + 1,
      body: { ...record!.body, name: 'Renamed Elsewhere' },
    };

    expect(await apply()).toEqual({ applied: true });

    expect(server.record?.body.name).toBe('Renamed Elsewhere');
    expect(applied()).toEqual([MATCH]);
  });

  it('is not applied again when another device has done so', async () => {
    await openReviewPage();
    const { record } = server;
    server.record = {
      ...record!,
      version: record!.version + 1,
      body: {
        ...record!.body,
        processedBattleIds: [MATCH],
        pendingBattleOutcomes: [],
      },
    };

    expect(await apply()).toEqual({ applied: false });
    expect(applied()).toEqual([MATCH]);
  });

  it('stands in the browser without a server, and goes out when it is back', async () => {
    const id = await openReviewPage();
    server.down = true;
    jest.useFakeTimers();

    expect(await applyReviewedOutcome(getCampaignStore(), outcome)).toEqual({
      applied: true,
    });
    await until(() =>
      messages().some((one) => /save failed: network down/.test(one)),
    );
    expect(campaignStore().processedBattleIds).toEqual([MATCH]);
    server.down = false;
    await goesOutByItself();
    expect(persistence().saveState).not.toBe('conflict');
    await waitsRunOut();
    expect(persistence().saveState).not.toBe('conflict');
    expect(applied()).toEqual([MATCH]);

    reload();
    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(campaignStore().processedBattleIds).toEqual([MATCH]);
  });

  it('goes out from the next page when this one closed without a server', async () => {
    const id = await openReviewPage();
    server.down = true;
    expect(await apply()).toEqual({ applied: true });
    reload();
    server.down = false;
    jest.useFakeTimers();

    expect(await persistence().loadCampaign(id)).toBe(true);
    const { puts } = server;
    // Without another edit.
    await goesOutByItself();
    await waitsRunOut();
    expect(server.puts).toBe(puts + 1);
  });
});

describe('saving on a page that never read the server record', () => {
  /** A page of the same browser with nothing but the stored copy. */
  async function openStoredPage(): Promise<void> {
    reload();
    await useCampaignRosterStore.persist.rehydrate();
    installCampaignPersistenceWiring();
    toast.mockClear();
  }
  const edit = (): void =>
    getCampaignStore().setState({
      campaign: { ...campaignStore().campaign!, name: 'Edited' },
    });

  it('says so when a co-op change is lost to a newer record', async () => {
    await openSavedCampaign();
    await campaignStore().updateCampaign({
      coopSession: createHostCoopSession('ROOM13', 'match-room'),
    });
    await openStoredPage();
    const record = server.record!;
    server.record = {
      ...record,
      version: record.version + 1,
      body: { ...record.body, updatedAt: '3000-01-01T00:00:00.000Z' },
    };

    edit();
    const { committed } = await campaignStore().saveCampaign();

    expect(committed).toBe(false);
    expect(messages()).toEqual([
      expect.stringContaining('Your local change was rolled back'),
    ]);
  });

  it('asks a server that is down ever more rarely', async () => {
    await openSavedCampaign();
    await openStoredPage();
    server.down = true;
    jest.useFakeTimers();
    jest.mocked(global.fetch).mockClear();

    edit();
    void persistence().saveCampaign();
    await jest.advanceTimersByTimeAsync(13_000);

    // At once, after 2 seconds and after 5 more.
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });
});
