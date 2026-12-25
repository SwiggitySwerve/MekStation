/**
 * The event log of a battle result that waits for review, in the browser's
 * storage: it takes little room there and is the whole log everywhere else.
 */
import 'fake-indexeddb/auto';
import type { IElectronAPI } from '@/components/settings/useElectron';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { sendPageData } from '@/components/settings/pageData';
import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import {
  readBrowserSnapshot,
  replaceBrowserStores,
} from '@/services/persistence/cutover/browser';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import * as textPacking from '@/utils/textPacking';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/utils/textPacking', () => ({
  __esModule: true,
  ...jest.requireActual<object>('@/utils/textPacking'),
}));

/** What a browser holds. */
const BROWSER = 5_200_000;
const STORE = 'campaign-store';

/** A result whose log is like the one of twelve units against seventeen. */
function largeOutcome(matchId: string): ICombatOutcome {
  const dice = new SeededRandom(matchId.length);
  const random = () => dice.next();
  const hex = () => Math.floor(random() * 2 ** 32).toString(16);
  const log = Array.from({ length: 5000 }, (_, sequence) => ({
    id: `${hex()}-${hex()}-${hex()}-${hex()}`,
    gameId: matchId,
    sequence,
    timestamp: '2026-12-25T17:28:36.583Z',
    type: 'attack_declared',
    turn: 1 + Math.floor(sequence / 500),
    phase: 'weapon_attack',
    visibility: 'actor-only',
    payload: {
      attackerId: `player-${Math.floor(random() * 12)}-hunchback-hbk-4g`,
      targetId: `opponent-${Math.floor(random() * 17)}-phoenix-hawk-pxh-1d`,
      toHitNumber: 2 + Math.floor(random() * 11),
      modifiers: [
        'Gunnery Skill',
        'Range (short)',
        'Target Movement (TMM)',
      ].map((name) => ({
        name,
        value: Math.floor(random() * 5),
        description: `"${name}" of the pilot`,
      })),
    },
  }));
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: 'contract-large',
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 10,
      units: [],
      mvpUnitId: null,
      log: log as unknown as ICombatOutcome['report']['log'],
    },
    unitDeltas: [],
    capturedAt: '3025-06-15T12:00:00Z',
  };
}

const FIRST = largeOutcome('first');
const SECOND = largeOutcome('second-battle');
/** Small enough for the save of a closing page. */
const SMALL: ICombatOutcome = {
  ...FIRST,
  report: { ...FIRST.report, log: FIRST.report.log.slice(0, 40) },
};

let record: SerializedCampaign | null;

/** The campaign record route, which takes every save. */
function serve(): void {
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    const ok = String(url).startsWith('/api/campaigns/');
    if (ok && init?.method === 'PUT') {
      const { envelope } = JSON.parse(String(init.body)) as {
        envelope: SerializedCampaign;
      };
      record = { ...envelope, version: (record?.version ?? 0) + 1 };
    }
    const found = ok && record !== null;
    return {
      ok: found,
      status: found ? 200 : 404,
      json: async () => JSON.parse(JSON.stringify(found ? record : {})),
    } as Response;
  }) as unknown as typeof fetch;
}

/** A browser that refuses what does not fit. */
function limitStorage(): void {
  const write = Storage.prototype.setItem;
  jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      const others = Object.keys(localStorage)
        .filter((other) => other !== key)
        .reduce((sum, other) => sum + localStorage.getItem(other)!.length, 0);
      if (others + value.length > BROWSER)
        throw new DOMException('exceeded the quota', 'QuotaExceededError');
      write.call(this, key, value);
    });
}

const persistence = () => useCampaignPersistenceStore.getState();
const campaignStore = () => getCampaignStore().getState();
const publish = (outcome: ICombatOutcome): boolean =>
  publishCombatOutcome({ matchId: outcome.matchId, outcome });

async function openCampaign(): Promise<string> {
  const id = campaignStore().createCampaign('Waiting Co.', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  installCampaignPersistenceWiring();
  await persistence().saveCampaign();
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
  localStorage.clear();
  stored.forEach(([key, value]) => localStorage.setItem(key, value));
  getCampaignStore();
}

/** What Export Data hands the desktop app, joined. */
async function exportedText(): Promise<string> {
  const parts: string[] = [];
  const api = {
    beginPageData: async () => ({ success: true }),
    addPageData: async (part: string) => {
      parts.push(part);
      return { success: true };
    },
  };
  await sendPageData(api as unknown as IElectronAPI, () => {});
  return parts.join('');
}

/** An export file as an import reads it, in parts. */
function fileOf(text: string) {
  const bytes = new TextEncoder().encode(text);
  return async (at: number) => bytes.slice(at, at + 1_000_000);
}

/** Fails with one line, not with thousands of events. */
const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The logs as they are stored, by battle. */
function storedLogs(text = localStorage.getItem(STORE)!): unknown[] {
  const { state } = JSON.parse(text) as {
    state: { campaign: { pendingBattleOutcomes: ICombatOutcome[] } };
  };
  return state.campaign.pendingBattleOutcomes.map(({ report }) => report.log);
}

beforeEach(() => {
  localStorage.clear();
  record = null;
  serve();
  limitStorage();
});
afterEach(() => {
  uninstallCampaignPersistenceWiring();
  persistence().reset();
  resetCampaignStore();
  jest.restoreAllMocks();
});

describe('the log of a waiting battle result', () => {
  it('leaves room for the next large result, and comes back whole', async () => {
    await openCampaign();

    expect(publish(FIRST)).toBe(true);
    expect(publish(SECOND)).toBe(true);
    reload();

    expect(same(campaignStore().pendingBattleOutcomes, [FIRST, SECOND])).toBe(
      true,
    );
  });

  it('is the plain list for the server and in an export', async () => {
    await openCampaign();
    publish(FIRST);
    await persistence().saveCampaign();

    expect(same(record?.body.pendingBattleOutcomes, [FIRST])).toBe(true);
    expect(localStorage.getItem(STORE)).toContain('packed-text');
    const text = await exportedText();
    expect(text.includes('packed-text')).toBe(false);
    const { snapshot } = await readBrowserSnapshot(fileOf(text));
    const store = snapshot.localStorage.entries.find(
      ({ key }) => key === STORE,
    )!.value;
    expect(same(storedLogs(store), [FIRST.report.log])).toBe(true);
  });

  it('fits again when an export with two large results is imported', async () => {
    await openCampaign();
    publish(FIRST);
    publish(SECOND);
    const exported = fileOf(await exportedText());
    localStorage.clear();

    await replaceBrowserStores(exported, { localStorage, indexedDB });
    reload();

    expect(same(campaignStore().pendingBattleOutcomes, [FIRST, SECOND])).toBe(
      true,
    );
  });

  /** Stores the first result with `log` in place of what was written. */
  function storeLog(log: unknown): void {
    const stored = JSON.parse(localStorage.getItem(STORE)!);
    stored.state.campaign.pendingBattleOutcomes[0].report.log = log;
    localStorage.setItem(STORE, JSON.stringify(stored));
  }

  it('stays plain where an earlier version stored it plain', async () => {
    await openCampaign();
    publish(FIRST);
    storeLog(FIRST.report.log);
    reload();
    publish(SECOND);

    const [first, second] = storedLogs();
    expect(same(first, FIRST.report.log)).toBe(true);
    expect(typeof second).toBe('string');
  });

  it('is stored plain when the packed one does not read back the same', async () => {
    await openCampaign();
    jest
      .spyOn(textPacking, 'unpackText')
      .mockImplementation(() => JSON.stringify(FIRST.report.log.slice(1)));
    publish(FIRST);

    expect(same(storedLogs(), [FIRST.report.log])).toBe(true);
  });

  it('is said to be missing, and kept, when it cannot be read', async () => {
    await openCampaign();
    publish(FIRST);
    const damaged = String(storedLogs()[0]).slice(0, -10);
    storeLog(damaged);
    reload();

    expect(await campaignStore().retryOutcomeApplication('first')).toBe(false);
    expect(campaignStore().outcomeApplyErrors.first).toMatch(
      /event log of this battle could not be read/,
    );
    expect(campaignStore().processedBattleIds).toEqual([]);
    expect(same(storedLogs(), [damaged])).toBe(true);
  });

  /** The page's stored log can no longer be read; the server's is whole. */
  async function damageAndReload(edit: () => void = () => {}): Promise<string> {
    const id = await openCampaign();
    publish(SMALL);
    await persistence().saveCampaign();
    edit();
    storeLog(String(storedLogs()[0]).slice(0, -10));
    reload();
    expect(campaignStore().pendingBattleOutcomes[0].unreadableLog).toBeTruthy();
    installCampaignPersistenceWiring();
    return id;
  }

  const rename = () => campaignStore().updateCampaign({ name: 'New Name' });
  const settled = () => new Promise((done) => setTimeout(done, 0));

  /** The server and this page have the whole result, and the edit is saved. */
  function expectWhole(name?: string): void {
    expect(same(record?.body.pendingBattleOutcomes, [SMALL])).toBe(true);
    expect(same(campaignStore().pendingBattleOutcomes, [SMALL])).toBe(true);
    if (name) expect(record?.body.name).toBe(name);
  }

  it("comes back from the server's record, which the next save keeps", async () => {
    const id = await damageAndReload();

    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(persistence().dirty).toBe(false);
    expect(same(campaignStore().campaign?.pendingBattleOutcomes, [SMALL])).toBe(
      true,
    );
    rename();
    await persistence().saveCampaign();

    expectWhole('New Name');
    reload();
    expect(same(campaignStore().pendingBattleOutcomes, [SMALL])).toBe(true);
  });

  it('comes back when the reloaded page still owes the server an edit', async () => {
    const id = await damageAndReload(rename);

    expect(await persistence().loadCampaign(id)).toBe(true);
    expect(persistence().dirty).toBe(true);
    await persistence().saveCampaign();

    expectWhole('New Name');
  });

  it('comes back when an edit is saved before the campaign was read', async () => {
    await damageAndReload();

    rename();
    await persistence().saveCampaign();

    expectWhole('New Name');
  });

  it('stays whole on the server when the page closes at once', async () => {
    const id = await damageAndReload();
    await persistence().loadCampaign(id);

    rename();
    persistence().flushPendingMutations();
    await settled();

    expectWhole('New Name');
  });
});
