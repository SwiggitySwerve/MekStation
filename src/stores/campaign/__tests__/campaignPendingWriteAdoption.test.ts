/**
 * A reloaded document decides what it owes the server (the section 3 table at
 * the load path).
 *
 * Whatever lost the edit - a request the browser dropped, a crash, an offline
 * PUT - the browser keeps a copy NEWER than the server's, and `dirty` is gone
 * because it was a fact about the old document. These rows reload a document
 * over that copy and its marker and pin the only three outcomes there are:
 * push at the marker's token, adopt a flush that provably landed, or raise a
 * conflict. There is no row in which the local copy is replaced, or pushed at
 * the server's version, without the player choosing.
 *
 * The "reload" is: persistence state back to initial (a new document), while
 * the campaign store keeps what localStorage would keep - the copy, its cache
 * key and its marker.
 */

import type { StoreApi } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { sourceCampaignAuthority } from '@/lib/campaign/authority/campaignAuthority';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { LIFECYCLE_UNSUPPORTED_CODE } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { makeRosterPilot } from '@/lib/campaign/processors/__tests__/rosterPilot.test-helpers';
import { CAMPAIGN_DAMAGED_HEADER } from '@/types/campaign/CampaignRepair';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';

import { useCampaignDamageStore } from '../campaignRepair';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  CAMPAIGN_BLOCKED,
  getLocalConflictBackup,
  useCampaignPersistenceStore,
  __resetCampaignPersistenceCoordinationForTests,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  jsonResponse,
  type MarkedStubCampaignStore,
  registerMarkedStubCampaignStore,
} from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const HOST = 'instance-host-a';
const OTHER_HOST = 'instance-host-b';
const BASE = 7;

interface FakeServer {
  headers?: Headers;
  getStatus: number;
  /** `undefined` makes the read reject, as an offline browser's does. */
  record: SerializedCampaign | null | undefined;
}

interface Captured {
  readonly method: string;
  readonly init: RequestInit;
}

const persistence = () => useCampaignPersistenceStore.getState();

describe('a reloaded document that owes the server edits', () => {
  let remote: ICampaign;
  let local: ICampaign;
  let store: StoreApi<MarkedStubCampaignStore>;
  let server: FakeServer;
  let requests: Captured[];
  const switched: ICampaign[] = [];

  const puts = () => requests.filter((r) => r.method === 'PUT');
  const gets = () => requests.filter((r) => r.method === 'GET');
  const marker = () => store.getState().pendingWrite;
  const putBody = (index: number) =>
    JSON.parse(String(puts()[index].init.body)) as {
      envelope: SerializedCampaign;
      baseVersion: number;
    };

  /** The row the server holds for a campaign at (instance, version). */
  function row(
    campaign: ICampaign,
    version: number,
    instanceId = HOST,
  ): SerializedCampaign {
    return {
      ...buildSerializedCampaign(campaign, 'device-server', version),
      instanceId,
      authority: sourceCampaignAuthority(),
    };
  }

  /** What the server stores when a captured PUT lands. */
  function landed(put: Captured, withRules = true): SerializedCampaign {
    const { envelope, baseVersion } = JSON.parse(String(put.init.body)) as {
      envelope: SerializedCampaign;
      baseVersion: number;
    };
    return {
      ...envelope,
      body: withRules
        ? {
            ...envelope.body,
            houseRules: { ...DEFAULT_HOUSE_RULES_DRAFT, revision: 1 },
          }
        : envelope.body,
      version: baseVersion + 1,
      instanceId: HOST,
      authority: sourceCampaignAuthority(),
    };
  }

  function installStore(held: ICampaign): void {
    store = registerMarkedStubCampaignStore(held, {
      rehydratedCampaignId: held.id,
      cachedCampaignKey: { instanceId: HOST, revision: BASE },
      switchCampaign: (next) => {
        switched.push(next);
        store.setState({ campaign: next });
      },
    });
  }

  /** The old document: a copy built on `BASE`, edited once. */
  function editInOldDocument(held: ICampaign = local): void {
    installStore(held);
    useCampaignPersistenceStore.setState({
      campaignId: held.id,
      baseVersion: BASE,
    });
    persistence().markDirty();
  }

  /** The browser keeps the copy and its marker; the document is replaced. */
  function reloadDocument(): void {
    const carried = marker();
    useCampaignPersistenceStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    store.getState().setPendingWrite(carried);
  }

  function pagehide(): void {
    persistence().flushPendingMutations();
  }

  /** The next save finds this earlier write already at the server. */
  function answerConflict(accepted: SerializedCampaign): void {
    jest
      .mocked(globalThis.fetch)
      .mockImplementationOnce(async (_url, init = {}) => {
        requests.push({ method: init.method ?? 'GET', init });
        return jsonResponse(409, accepted);
      });
  }

  async function tickDebounce(): Promise<void> {
    jest.advanceTimersByTime(AUTO_SAVE_DEBOUNCE_MS);
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  }

  beforeEach(() => {
    jest.useFakeTimers();
    useCampaignDamageStore.setState({ damaged: {} });
    requests = [];
    switched.length = 0;
    remote = { ...buildPopulatedCampaign(), name: 'What The Server Holds' };
    local = { ...remote, name: 'What The Player Typed' };
    server = { getStatus: 200, record: row(remote, BASE) };
    useCampaignPersistenceStore.getState().reset();
    useCampaignRosterStore.getState().reset();
    __resetCampaignPersistenceCoordinationForTests();
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => {
        const method = String(init?.method ?? 'GET').toUpperCase();
        requests.push({ method, init: init ?? {} });
        if (method === 'GET') {
          if (server.record === undefined) {
            return Promise.reject(new TypeError('Failed to fetch'));
          }
          return Promise.resolve({
            ok: server.getStatus >= 200 && server.getStatus < 300,
            status: server.getStatus,
            headers: server.headers,
            json: async () => server.record,
          } as Response);
        }
        // An accepted write lands one past the token it carried.
        const body = JSON.parse(String(init?.body)) as {
          envelope: SerializedCampaign;
          baseVersion: number;
        };
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            ...body.envelope,
            version: body.baseVersion + 1,
            instanceId: HOST,
            authority: sourceCampaignAuthority(),
          }),
        } as Response);
      });
  });

  afterEach(() => {
    useCampaignPersistenceStore.getState().reset();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  describe('the server opens a read-only campaign with local edits', () => {
    beforeEach(() => {
      editInOldDocument();
      reloadDocument();
      server.headers = new Headers({ [CAMPAIGN_DAMAGED_HEADER]: 'history' });
    });

    it.each([BASE, BASE + 1])(
      'recognizes read-only status before resolving edits at server version %i',
      async (version) => {
        server.record = row(remote, version);
        const before = marker();
        const pendingStates: boolean[] = [];
        const unsubscribe = useCampaignPersistenceStore.subscribe((state) => {
          if (state.dirty)
            pendingStates.push(
              !!useCampaignDamageStore.getState().damaged[local.id],
            );
        });
        try {
          await persistence().loadCampaign(local.id);
        } finally {
          unsubscribe();
        }
        expect(pendingStates).toEqual([true]);
        expect(persistence()).toMatchObject({
          dirty: true,
          saveState: version === BASE ? 'idle' : 'conflict',
        });
        await tickDebounce();
        expect(requests.map((r) => r.method)).toEqual(['GET']);
        expect(await persistence().resolveConflictTakeServer()).toBe(false);
        expect(store.getState().campaign).toBe(local);
        expect(marker()).toEqual(before);
      },
    );

    it('sends no autosave, page-hide flush or retry and saves on a later healthy read', async () => {
      const before = marker();
      const timers = jest.getTimerCount();
      await persistence().loadCampaign(local.id);
      expect(jest.getTimerCount()).toBe(timers);
      await tickDebounce();
      pagehide();
      persistence().reconcileAfterDiscardFlush();
      expect(jest.getTimerCount()).toBe(timers);
      await jest.advanceTimersByTimeAsync(10000);
      expect(requests.map((r) => r.method)).toEqual(['GET']);
      expect(store.getState().campaign).toBe(local);
      expect(marker()).toEqual(before);
      server.headers = new Headers();
      await persistence().loadCampaign(local.id);
      await tickDebounce();
      expect(requests.map((r) => r.method)).toEqual(['GET', 'GET', 'PUT']);
      expect(putBody(0).envelope.body.name).toBe(local.name);
      expect(marker()).toBeNull();
    });

    it('a queued save cannot bypass the read-only answer it waited for', async () => {
      const loading = persistence().loadCampaign(local.id);
      const saving = persistence().saveCampaign();
      await loading;
      // Campaign actions treat a skipped save as committed.
      expect(await saving).toMatchObject({
        status: 'error',
        refusal: { code: CAMPAIGN_BLOCKED },
      });
      expect(puts()).toHaveLength(0);
      expect(marker()).not.toBeNull();
      expect(persistence().dirty).toBe(true);
    });
  });

  describe('the server is still where the edits were built', () => {
    beforeEach(() => {
      editInOldDocument();
      reloadDocument();
    });

    it.each([null, 'other-campaign', 'local'] as const)(
      'keeps the verified base roster only when its browser copy is missing (%s)',
      async (rosterKey) => {
        const base = row(remote, BASE);
        const roster = {
          campaignId: local.id,
          units: [],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: 4,
        };
        server.record = {
          ...base,
          body: { ...base.body, rosterProjection: roster },
        };
        if (rosterKey !== null) {
          useCampaignRosterStore
            .getState()
            .initRoster(rosterKey === 'local' ? local.id : rosterKey);
          useCampaignRosterStore.setState({
            missionCount: rosterKey === 'local' ? 0 : 9,
          });
        }

        await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);
        await tickDebounce();

        expect(puts()).toHaveLength(1);
        expect(putBody(0).baseVersion).toBe(BASE);
        expect(putBody(0).envelope.body.name).toBe(local.name);
        expect(putBody(0).envelope.body.rosterProjection).toEqual({
          ...roster,
          missionCount: rosterKey === 'local' ? 0 : 4,
        });
      },
    );

    it('keeps the local copy, comes up dirty and recovered, and replaces nothing', async () => {
      const held = store.getState().campaign;

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);

      expect(store.getState().campaign).toBe(held);
      expect(switched).toHaveLength(0);
      expect(persistence()).toMatchObject({
        dirty: true,
        saveState: 'idle',
        recoveredPendingWrite: true,
        baseVersion: BASE,
        editSeq: 1,
      });
      expect(puts()).toHaveLength(0);
    });

    it('arms the ordinary save, which carries the marker token and the LOCAL state', async () => {
      await persistence().loadCampaign(local.id);

      await tickDebounce();

      expect(puts()).toHaveLength(1);
      expect(putBody(0).baseVersion).toBe(BASE);
      expect(putBody(0).envelope.body.name).toBe('What The Player Typed');
      expect(puts()[0].init.keepalive).toBeUndefined();
      expect(persistence()).toMatchObject({
        saveState: 'saved',
        dirty: false,
        recoveredPendingWrite: false,
        baseVersion: BASE + 1,
      });
      expect(marker()).toBeNull();
    });

    it('keeps the claim until the save is acknowledged, so a second reload decides again', async () => {
      await persistence().loadCampaign(local.id);
      expect(marker()).toEqual({
        campaignId: local.id,
        baseVersion: BASE,
        editSeq: 1,
      });

      reloadDocument();
      await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);
      expect(persistence().dirty).toBe(true);
      expect(puts()).toHaveLength(0);
    });

    it('survives a reload that cannot reach the server, then adopts when it can', async () => {
      server.record = undefined;
      await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);
      expect(persistence().saveState).toBe('error');
      expect(marker()).not.toBeNull();

      reloadDocument();
      server.record = row(remote, BASE);
      await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);
      expect(persistence().recoveredPendingWrite).toBe(true);
    });
  });

  // S1b reader gate x #3371 adoption. A 426 means this copy cannot read the
  // server's record, so it has no row to adopt the claim against: the load is
  // refused, and the claim, the copy and the token all stay exactly as they were.
  describe('the server refuses the read (newer contract rules, 426)', () => {
    const refusalBody = {
      kind: 'refused',
      code: LIFECYCLE_UNSUPPORTED_CODE,
      reason: 'lifecycle-rules-unsupported',
      error: 'This campaign uses contract rules newer than this copy reads.',
    };

    beforeEach(() => {
      editInOldDocument();
      reloadDocument();
      server.getStatus = 426;
      server.record = refusalBody as unknown as SerializedCampaign;
    });

    it('never adopts the pending write: no recovery, no token, no push, nothing replaced', async () => {
      const held = store.getState().campaign;
      const claim = marker();
      expect(claim).not.toBeNull();

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);

      expect(persistence()).toMatchObject({
        saveState: 'error',
        dirty: false,
        recoveredPendingWrite: false,
        baseVersion: 0,
        editSeq: 0,
        errorMessage: refusalBody.error,
      });
      expect(persistence().saveRefusal?.code).toBe(LIFECYCLE_UNSUPPORTED_CODE);
      expect(store.getState().campaign).toBe(held);
      expect(switched).toHaveLength(0);
      expect(store.getState().cachedCampaignKey).toEqual({
        instanceId: HOST,
        revision: BASE,
      });
      expect(marker()).toEqual(claim);

      await tickDebounce();
      expect(puts()).toHaveLength(0);
    });

    it('keeps the claim intact, so a build that can read the record adopts it then', async () => {
      await persistence().loadCampaign(local.id);

      reloadDocument();
      server.getStatus = 200;
      server.record = row(remote, BASE);
      await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);

      expect(persistence()).toMatchObject({
        dirty: true,
        recoveredPendingWrite: true,
        baseVersion: BASE,
        editSeq: 1,
      });
    });
  });

  describe('our flush landed', () => {
    it.each(['reload', 'tab return', '409'])(
      'saves a later local payment and name at the acknowledged version (%s)',
      async (via) => {
        editInOldDocument();
        pagehide();
        server.record = landed(puts()[0]);
        const { transactions, balance } = local.finances;
        const expense = { ...transactions[1], id: 'next-expense' };
        store.getState().updateCampaign({
          name: 'Later local edit',
          finances: {
            transactions: [...transactions, expense],
            balance: balance.subtract(expense.amount),
          },
        });
        persistence().markDirty();
        if (via === 'reload') {
          reloadDocument();
          await expect(persistence().loadCampaign(local.id)).resolves.toBe(
            true,
          );
          await tickDebounce();
        } else if (via === 'tab return') {
          persistence().reconcileAfterDiscardFlush();
          await jest.advanceTimersByTimeAsync(0);
          await tickDebounce();
        } else {
          answerConflict(server.record);
          await expect(persistence().saveCampaign()).resolves.toMatchObject({
            status: 'saved',
          });
        }
        expect(puts()).toHaveLength(via === '409' ? 3 : 2);
        const { baseVersion, envelope } = putBody(puts().length - 1);
        expect(baseVersion).toBe(BASE + 1);
        expect(envelope.body.name).toBe('Later local edit');
        expect(envelope.body.finances.transactions.map(({ id }) => id)).toEqual(
          [...transactions.map(({ id }) => id), expense.id],
        );
      },
    );

    it('keeps later roster edits when the campaign and the edit counter still match', async () => {
      editInOldDocument();
      useCampaignRosterStore.getState().initRoster(local.id);
      useCampaignRosterStore.setState({ missionCount: 1 });
      pagehide();
      server.record = landed(puts()[0]);
      expect(server.record.body.rosterProjection?.missionCount).toBe(1);
      reloadDocument();
      useCampaignRosterStore.setState({ missionCount: 2 });

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);

      expect(useCampaignRosterStore.getState().missionCount).toBe(2);
      expect(persistence().dirty).toBe(true);
      await tickDebounce();
      expect(puts()).toHaveLength(2);
      expect(putBody(1).baseVersion).toBe(BASE + 1);
      expect(putBody(1).envelope.body.rosterProjection?.missionCount).toBe(2);
    });

    it('restores a missing roster from the proven flush before saving later campaign edits', async () => {
      editInOldDocument();
      useCampaignRosterStore.getState().initRoster(local.id);
      useCampaignRosterStore.setState({ missionCount: 2 });
      pagehide();
      server.record = landed(puts()[0]);
      reloadDocument();
      useCampaignRosterStore.getState().reset();
      store.getState().updateCampaign({ name: 'Edited offline' });

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);

      expect(useCampaignRosterStore.getState().missionCount).toBe(2);
      await tickDebounce();
      expect(puts()).toHaveLength(2);
      expect(putBody(1).envelope.body.name).toBe('Edited offline');
      expect(putBody(1).envelope.body.rosterProjection).toEqual(
        server.record.body.rosterProjection,
      );
    });

    it.each(['failed read', 'held conflict'])(
      'preserves edits made in a previous document before it could adopt a row (%s)',
      async (mode) => {
        editInOldDocument();
        pagehide();
        const saved = landed(puts()[0]);
        const originalClaim = marker();
        expect(originalClaim?.flush).toBeDefined();
        reloadDocument();
        // An older reader could hold a conflict even on its own successful
        // flush. Simulate the mismatch without changing the stored marker.
        server.record =
          mode === 'failed read'
            ? undefined
            : { ...saved, savedAt: '1984-01-01T00:00:00.000Z' };
        await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);
        expect(persistence()).toMatchObject({
          saveState: mode === 'failed read' ? 'error' : 'conflict',
          baseVersion: 0,
        });
        store.getState().updateCampaign({ name: 'Played on' });
        persistence().markDirty();
        // Carry exactly what an earlier browser saved, including its frozen
        // edit counter. A new document has no memory of the intervening edit.
        store.getState().setPendingWrite(originalClaim);
        reloadDocument();
        server.record = saved;

        await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);

        expect(switched).toHaveLength(0);
        expect(store.getState().campaign?.name).toBe('Played on');
        expect(persistence()).toMatchObject({
          dirty: true,
          recoveredPendingWrite: true,
          baseVersion: BASE + 1,
        });
        await tickDebounce();
        expect(puts()).toHaveLength(2);
        expect(putBody(1)).toMatchObject({
          baseVersion: BASE + 1,
          envelope: { body: { name: 'Played on' } },
        });
        expect(marker()).toBeNull();
        expect(persistence().baseVersion).toBe(BASE + 2);
      },
    );

    it.each(['legacy', 'server rules'])(
      'adopts a landed flush without a second push (%s)',
      async (mode) => {
        editInOldDocument();
        pagehide();
        server.record = landed(puts()[0], mode !== 'legacy');
        const sent = puts().length;
        reloadDocument();

        await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);

        expect(persistence()).toMatchObject({
          dirty: false,
          saveState: 'saved',
          recoveredPendingWrite: false,
          baseVersion: BASE + 1,
        });
        expect(marker()).toBeNull();
        await tickDebounce();
        expect(puts()).toHaveLength(sent);
      },
    );

    it('keeps local and dirty at the flush row when edits came after the flush', async () => {
      editInOldDocument();
      pagehide();
      persistence().markDirty();
      server.record = landed(puts()[0]);
      reloadDocument();
      const held = store.getState().campaign;

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);

      expect(store.getState().campaign).toBe(held);
      expect(persistence()).toMatchObject({
        dirty: true,
        recoveredPendingWrite: true,
        baseVersion: BASE + 1,
        editSeq: 2,
      });
      await tickDebounce();
      const ordinary = puts().filter((p) => p.init.keepalive === undefined);
      expect(ordinary).toHaveLength(1);
      expect(
        (JSON.parse(String(ordinary[0].init.body)) as { baseVersion: number })
          .baseVersion,
      ).toBe(BASE + 1);
    });

    it('does not clean a copy this document edited before its first read landed', async () => {
      editInOldDocument();
      pagehide();
      server.record = landed(puts()[0]);
      reloadDocument();
      // The new document's own edit is not in the marker's edit counter.
      persistence().markDirty();

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);

      expect(persistence()).toMatchObject({
        dirty: true,
        baseVersion: BASE + 1,
      });
    });
  });

  describe('anything else is a conflict: no push, no replace, local state kept', () => {
    async function expectHeldConflict(
      held: ICampaign,
      serverVersion: number,
      /** PUTs the OLD document already sent; the new one must add none. */
      sentBeforeReload = 0,
      conflictingFields: readonly string[] = [],
    ): Promise<void> {
      expect(store.getState().campaign).toBe(held);
      expect(switched).toHaveLength(0);
      expect(persistence()).toMatchObject({
        saveState: 'conflict',
        dirty: true,
        saveConflict: {
          reason: 'local-edits-predate-server',
          conflictingFields,
          localBaseVersion: BASE,
          currentVersion: serverVersion,
        },
      });
      // Not even after the debounce would have fired.
      await tickDebounce();
      jest.advanceTimersByTime(AUTO_SAVE_DEBOUNCE_MS * 5);
      expect(puts()).toHaveLength(sentBeforeReload);
      // The cache still names the record the copy was built on, and the
      // claim still stands, so a later reload decides the same way again.
      expect(store.getState().cachedCampaignKey).toEqual({
        instanceId: HOST,
        revision: BASE,
      });
      expect(marker()).toMatchObject({
        campaignId: local.id,
        baseVersion: BASE,
      });
    }

    /** Older clients undid a payment after the server had already stored it. */
    function undoLastPayment(): ICampaign {
      const { transactions, balance } = local.finances;
      store.getState().updateCampaign({
        name: 'Edited after the lost answer',
        finances: {
          transactions: transactions.slice(0, -1),
          balance: balance.add(transactions[1].amount),
        },
      });
      persistence().markDirty();
      return store.getState().campaign!;
    }

    it('offers recovery for a cached payment rollback even when the old client left no marker', async () => {
      editInOldDocument();
      const held = undoLastPayment();
      reloadDocument();
      store.getState().setPendingWrite(null);
      expect(marker()).toBeNull();

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);
      expect(store.getState().campaign).toBe(held);
      expect(persistence()).toMatchObject({
        dirty: true,
        saveState: 'conflict',
        saveConflict: {
          conflictingFields: ['finances.transactions'],
          currentVersion: BASE,
          localBaseVersion: BASE,
        },
      });
      expect(getLocalConflictBackup()?.name).toBe(held.name);
      await tickDebounce();
      expect(puts()).toHaveLength(0);
      await expect(persistence().resolveConflictTakeServer()).resolves.toBe(
        true,
      );
      expect(store.getState().campaign?.finances).toEqual(remote.finances);
    });

    it.each([false, true])(
      'takes only the saved pilots after a payment conflict (server roster: %s)',
      async (hasRoster) => {
        editInOldDocument();
        undoLastPayment();
        const roster = useCampaignRosterStore.getState();
        roster.initRoster(local.id);
        roster.addPilot(makeRosterPilot('local-only'));
        reloadDocument();
        store.getState().setPendingWrite(null);
        if (hasRoster) {
          const base = row(remote, BASE);
          server.record = {
            ...base,
            body: {
              ...base.body,
              rosterProjection: {
                campaignId: local.id,
                pilots: [serializeRosterEntry(makeRosterPilot('saved'))],
                units: [],
                missions: [],
                activeMissionId: null,
                missionCount: 0,
              },
            },
          };
        }

        await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);
        expect(persistence().saveConflict?.conflictingFields).toEqual([
          'finances.transactions',
        ]);
        expect(
          getLocalConflictBackup()?.rosterProjection?.pilots,
        ).toMatchObject([{ pilotId: 'local-only' }]);
        await expect(persistence().resolveConflictTakeServer()).resolves.toBe(
          true,
        );
        const chosen = useCampaignRosterStore.getState();
        expect(chosen.campaignId).toBe(local.id);
        store.getState().updateCampaign({ name: 'After choosing the server' });
        persistence().markDirty();
        await expect(persistence().saveCampaign()).resolves.toMatchObject({
          status: 'saved',
        });
        expect(puts()).toHaveLength(1);
        const sent = putBody(0).envelope.body;
        // Without a saved roster none is sent: the forces still name units.
        expect({
          chosen: chosen.pilots.map(({ pilotId }) => pilotId),
          sent: sent.rosterProjection?.pilots.map(({ pilotId }) => pilotId),
        }).toEqual({
          chosen: hasRoster ? ['saved'] : [],
          sent: hasRoster ? ['saved'] : undefined,
        });
      },
    );

    it.each(['same version', 'own write landed'])(
      'holds a copy missing a saved payment until the player chooses (%s)',
      async (state) => {
        editInOldDocument();
        if (state === 'own write landed') {
          pagehide();
          server.record = landed(puts()[0]);
        }
        const held = undoLastPayment();
        const sent = puts().length;
        reloadDocument();

        await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);
        await expectHeldConflict(held, server.record!.version, sent, [
          'finances.transactions',
        ]);
        await expect(persistence().saveCampaign()).resolves.toMatchObject({
          status: 'conflict',
        });
        pagehide();
        expect(puts()).toHaveLength(sent);

        // A launch resync does not mean the player chose the server copy.
        await expect(persistence().resyncToServer()).resolves.toBe(false);
        expect(store.getState().campaign).toBe(held);
        expect(getLocalConflictBackup()?.name).toBe(held.name);
        expect(puts()).toHaveLength(sent);

        await expect(persistence().resolveConflictTakeServer()).resolves.toBe(
          true,
        );
        expect(store.getState().campaign?.finances).toEqual(remote.finances);
        expect(marker()).toBeNull();
        store.getState().updateCampaign({ name: 'After recovery' });
        persistence().markDirty();
        await expect(persistence().saveCampaign()).resolves.toMatchObject({
          status: 'saved',
        });
        expect(putBody(sent).envelope.body.finances).toEqual(
          server.record!.body.finances,
        );
      },
    );

    it('backs up the held campaign with local battles and roster, without device or authority data', async () => {
      editInOldDocument();
      const held = undoLastPayment();
      reloadDocument();
      await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);

      store.getState().updateCampaign({ name: 'Renamed while held' });
      const roster = useCampaignRosterStore.getState();
      const pilot = makeRosterPilot('local-pilot', { xp: 42 });
      roster.initRoster(local.id);
      roster.addPilot(pilot);
      roster.addUnit({
        unitId: 'local-unit',
        unitName: 'Atlas',
        chassisVariant: 'AS7-D',
        pilotId: pilot.pilotId,
        readiness: 'Ready',
      });
      store.setState((state) => ({
        ...state,
        processedBattleIds: ['local-battle'],
      }));
      const backup = getLocalConflictBackup();
      expect(backup).toMatchObject({
        id: held.id,
        name: 'Renamed while held',
        finances: row(held, BASE).body.finances,
        processedBattleIds: ['local-battle'],
        rosterProjection: {
          campaignId: held.id,
          pilots: [
            {
              pilotId: pilot.pilotId,
              xp: 42,
              hireDate: pilot.hireDate.toISOString(),
            },
          ],
          units: [{ unitId: 'local-unit', pilotId: pilot.pilotId }],
        },
      });
      for (const field of [
        'originDeviceId',
        'deviceId',
        'instanceId',
        'authority',
        'sourceReplayFence',
        'token',
        'authToken',
      ]) {
        expect(backup).not.toHaveProperty(field);
      }
      expect(puts()).toHaveLength(0);
      await expect(persistence().resolveConflictTakeServer()).resolves.toBe(
        true,
      );
      expect(getLocalConflictBackup()).toBeNull();
    });

    it('holds a missing payment when a hidden tab returns to its own landed flush', async () => {
      editInOldDocument();
      pagehide();
      server.record = landed(puts()[0]);
      const held = undoLastPayment();

      persistence().reconcileAfterDiscardFlush();
      await jest.advanceTimersByTimeAsync(0);
      await expectHeldConflict(held, BASE + 1, 1, ['finances.transactions']);
    });

    it('holds an earlier payment found in our own 409 row without resending the rollback', async () => {
      editInOldDocument();
      pagehide();
      const accepted = landed(puts()[0]);
      const held = undoLastPayment();
      answerConflict(accepted);

      await expect(persistence().saveCampaign()).resolves.toMatchObject({
        status: 'conflict',
      });
      await expectHeldConflict(held, BASE + 1, 2, ['finances.transactions']);
      await expect(persistence().saveCampaign()).resolves.toMatchObject({
        status: 'conflict',
      });
      expect(puts()).toHaveLength(2);
    });

    it.each([
      { savedAt: '1984-01-01T00:00:00.000Z' },
      { originDeviceId: 'another-device' },
    ])(
      'keeps identical campaign content in conflict when the write identity changes (%j)',
      async (changed) => {
        editInOldDocument();
        pagehide();
        server.record = { ...landed(puts()[0]), ...changed };
        const sent = puts().length;
        reloadDocument();
        const held = store.getState().campaign as ICampaign;

        await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);
        await expectHeldConflict(held, BASE + 1, sent);
      },
    );

    it('another writer moved the row (digest does not match our flush)', async () => {
      editInOldDocument();
      pagehide();
      const theirs = landed(puts()[0]);
      server.record = {
        ...theirs,
        body: { ...theirs.body, name: 'Written Elsewhere' },
      };
      const sent = puts().length;
      reloadDocument();
      const held = store.getState().campaign as ICampaign;

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);

      expect(persistence().conflictServerRecord?.body.name).toBe(
        'Written Elsewhere',
      );
      expect(puts()).toHaveLength(sent);
      await expectHeldConflict(held, BASE + 1, sent);
    });

    it('the server moved on by more than one write', async () => {
      editInOldDocument();
      server.record = row(remote, BASE + 4);
      reloadDocument();
      const held = store.getState().campaign as ICampaign;

      await persistence().loadCampaign(local.id);

      await expectHeldConflict(held, BASE + 4);
    });

    it('keeps further conflict edits dirty and unsent without arming autosave, then resumes after take-server', async () => {
      editInOldDocument();
      server.record = row(remote, BASE + 4);
      reloadDocument();
      await persistence().loadCampaign(local.id);
      const before = persistence();
      const timers = jest.getTimerCount();

      store.getState().updateCampaign({ name: 'Further local edit' });
      persistence().markDirty();

      expect(jest.getTimerCount()).toBe(timers);
      expect(persistence()).toMatchObject({
        saveState: 'conflict',
        dirty: true,
        editSeq: before.editSeq + 1,
        baseVersion: before.baseVersion,
        saveConflict: before.saveConflict,
      });
      await tickDebounce();
      expect(puts()).toHaveLength(0);
      expect(store.getState().campaign?.name).toBe('Further local edit');
      expect(marker()).not.toBeNull();

      await expect(persistence().resolveConflictTakeServer()).resolves.toBe(
        true,
      );
      expect(store.getState().campaign?.name).toBe(remote.name);
      expect(persistence()).toMatchObject({
        saveState: 'saved',
        dirty: false,
        baseVersion: BASE + 4,
      });
      expect(marker()).toBeNull();

      store.getState().updateCampaign({ name: 'Edit after explicit choice' });
      persistence().markDirty();
      await tickDebounce();
      expect(puts()).toHaveLength(1);
      expect(putBody(0).baseVersion).toBe(BASE + 4);
      expect(putBody(0).envelope.body.name).toBe('Edit after explicit choice');
      expect(persistence()).toMatchObject({ saveState: 'saved', dirty: false });
    });

    it('Save now returns the held conflict without a PUT, even if the token matches the server', async () => {
      editInOldDocument();
      // Same version on another instance: matching CAS is not permission to write.
      server.record = row(remote, BASE, OTHER_HOST);
      reloadDocument();
      await persistence().loadCampaign(local.id);
      useCampaignPersistenceStore.setState({ baseVersion: BASE });
      store.getState().updateCampaign({ name: 'Still local' });
      persistence().markDirty();
      const before = persistence();

      await expect(persistence().saveCampaign()).resolves.toEqual({
        status: 'conflict',
        conflictServerRecord: before.conflictServerRecord,
        conflict: before.saveConflict,
      });

      expect(puts()).toHaveLength(0);
      expect(persistence()).toBe(before);
      expect(store.getState().campaign?.name).toBe('Still local');
      expect(marker()).not.toBeNull();
    });

    it('a save queued behind the load cannot bypass the conflict it discovers', async () => {
      editInOldDocument();
      server.record = row(remote, BASE + 4);
      reloadDocument();
      const loading = persistence().loadCampaign(local.id);
      const saving = persistence().saveCampaign();
      await loading;
      await expect(saving).resolves.toMatchObject({ status: 'conflict' });
      expect(puts()).toHaveLength(0);
      expect(persistence()).toMatchObject({
        saveState: 'conflict',
        dirty: true,
      });
    });

    it('discard-time flush sends nothing while conflict edits are unresolved', async () => {
      editInOldDocument();
      server.record = row(remote, BASE + 4);
      reloadDocument();
      await persistence().loadCampaign(local.id);
      persistence().markDirty();
      const before = persistence();

      pagehide();

      expect(puts()).toHaveLength(0);
      expect(persistence()).toBe(before);
      expect(marker()).not.toBeNull();
    });

    it('the server was rolled back or restored below our base', async () => {
      editInOldDocument();
      server.record = row(remote, BASE - 2);
      reloadDocument();
      const held = store.getState().campaign as ICampaign;

      await persistence().loadCampaign(local.id);

      await expectHeldConflict(held, BASE - 2);
    });

    it('a different instance at the very same version', async () => {
      editInOldDocument();
      server.record = row(remote, BASE, OTHER_HOST);
      reloadDocument();
      const held = store.getState().campaign as ICampaign;

      await persistence().loadCampaign(local.id);

      await expectHeldConflict(held, BASE);
    });

    it('a copy that cannot say which instance it was built on', async () => {
      editInOldDocument();
      store.getState().setCachedCampaignKey(null);
      reloadDocument();
      const held = store.getState().campaign as ICampaign;

      await persistence().loadCampaign(local.id);

      expect(persistence().saveState).toBe('conflict');
      expect(store.getState().campaign).toBe(held);
      await tickDebounce();
      expect(puts()).toHaveLength(0);
    });

    it('caches the identity of the server record the player takes', async () => {
      editInOldDocument();
      server.record = row(remote, BASE, OTHER_HOST);
      reloadDocument();
      await persistence().loadCampaign(local.id);

      await persistence().resolveConflictTakeServer();

      expect(store.getState().cachedCampaignKey).toEqual({
        instanceId: OTHER_HOST,
        revision: BASE,
      });
    });

    it('is left only by the player choosing the server version, which discards the local copy', async () => {
      editInOldDocument();
      server.record = row(remote, BASE + 1);
      reloadDocument();
      const held = store.getState().campaign as ICampaign;
      await persistence().loadCampaign(local.id);
      expect(store.getState().campaign).toBe(held);

      // Another reload changes nothing: the claim and the copy are still here.
      reloadDocument();
      await persistence().loadCampaign(local.id);
      expect(persistence().saveState).toBe('conflict');
      expect(store.getState().campaign).toBe(held);

      await expect(persistence().resolveConflictTakeServer()).resolves.toBe(
        true,
      );

      expect(store.getState().campaign?.name).toBe('What The Server Holds');
      expect(persistence()).toMatchObject({
        saveState: 'saved',
        dirty: false,
        saveConflict: null,
        baseVersion: BASE + 1,
      });
      expect(marker()).toBeNull();
      expect(puts()).toHaveLength(0);
    });
  });

  describe('clocks decide nothing', () => {
    const LONG_AGO = '2000-01-01T00:00:00.000Z';
    const FAR_FUTURE = '2100-01-01T00:00:00.000Z';

    it('still raises a conflict when the moved-on server row looks OLDER than the local copy', async () => {
      editInOldDocument();
      server.record = { ...row(remote, BASE + 3), savedAt: LONG_AGO };
      reloadDocument();

      await persistence().loadCampaign(local.id);

      expect(persistence().saveState).toBe('conflict');
      await tickDebounce();
      expect(puts()).toHaveLength(0);
    });

    it('still pushes when the row at our base looks NEWER than the local copy', async () => {
      editInOldDocument();
      server.record = { ...row(remote, BASE), savedAt: FAR_FUTURE };
      reloadDocument();

      await persistence().loadCampaign(local.id);

      expect(persistence()).toMatchObject({
        dirty: true,
        recoveredPendingWrite: true,
      });
      await tickDebounce();
      expect(puts()).toHaveLength(1);
      expect(putBody(0).baseVersion).toBe(BASE);
    });
  });

  describe('a verified record without a roster projection', () => {
    it('gets none from a closing page that lacks the company', () => {
      editInOldDocument();
      useCampaignRosterStore.getState().initRoster(local.id);
      pagehide();
      expect(puts()).toHaveLength(1);
      expect(putBody(0).envelope.body.rosterProjection).toBeUndefined();
    });

    it.each([
      { pending: true, matches: false },
      { pending: false, matches: false },
      { pending: true, matches: true },
      { pending: false, matches: true },
    ])(
      'binds the roster to the live campaign (pending=$pending, matching=$matches)',
      async ({ pending, matches }) => {
        if (pending) {
          editInOldDocument();
          reloadDocument();
        } else {
          installStore(local);
        }
        const held = store.getState().campaign;
        const roster = useCampaignRosterStore.getState();
        roster.initRoster(matches ? local.id : 'other-campaign');
        const unit = {
          unitId: 'unit-a',
          unitName: 'Wolverine A',
          chassisVariant: 'WVR-6R',
          readiness: 'Ready' as const,
        };
        roster.addUnit(unit);
        useCampaignRosterStore.setState({ missionCount: 3 });
        const expected = {
          campaignId: local.id,
          units: matches ? [unit] : [],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: matches ? 3 : 0,
        };
        expect(server.record?.body.rosterProjection).toBeUndefined();
        await expect(persistence().loadCampaign(local.id)).resolves.toBe(true);
        expect(store.getState().campaign).toBe(held);
        expect(switched).toHaveLength(0);
        expect(useCampaignRosterStore.getState()).toMatchObject(expected);
        await tickDebounce();
        if (!pending) {
          expect(puts()).toHaveLength(0);
          store.getState().updateCampaign({ name: 'After load' });
          persistence().markDirty();
          await tickDebounce();
        }
        expect(puts()).toHaveLength(1);
        expect(putBody(0).baseVersion).toBe(BASE);
        // An empty roster is not sent for forces that name units.
        expect(putBody(0).envelope.body.rosterProjection).toEqual(
          matches ? expected : undefined,
        );
      },
    );

    it('stops a guarded refresh if resetting the roster invalidates its owner', async () => {
      installStore(local);
      useCampaignPersistenceStore.setState({
        campaignId: local.id,
        baseVersion: BASE,
      });
      useCampaignRosterStore.getState().initRoster('other-campaign');
      let current = true;
      const unsubscribe = useCampaignRosterStore.subscribe((roster) => {
        if (roster.campaignId === local.id) current = false;
      });
      try {
        await expect(
          persistence().refreshAfterCommittedCommand(
            { kind: 'committed', state: { campaignId: local.id } },
            { isCurrent: () => current },
          ),
        ).resolves.toBe(false);
      } finally {
        unsubscribe();
      }
      expect(current).toBe(false);
      expect(switched).toHaveLength(0);
      expect(persistence()).toMatchObject({ saveState: 'idle', dirty: false });
      await tickDebounce();
      expect(puts()).toHaveLength(0);
    });
  });

  describe('nothing owed: the existing load behaviour', () => {
    it("ignores another campaign's marker", async () => {
      editInOldDocument();
      store.getState().setPendingWrite({
        campaignId: 'someone-else',
        baseVersion: BASE,
        editSeq: 3,
      });
      reloadDocument();

      await persistence().loadCampaign(local.id);

      expect(persistence()).toMatchObject({
        saveState: 'saved',
        dirty: false,
        recoveredPendingWrite: false,
      });
      expect(puts()).toHaveLength(0);
    });

    it('ignores a marker on a co-op copy', async () => {
      editInOldDocument({
        ...local,
        coopSession: createHostCoopSession(local.id, 'ABCD'),
      });
      store.getState().setPendingWrite({
        campaignId: local.id,
        baseVersion: BASE,
        editSeq: 3,
      });
      reloadDocument();
      server.record = row(remote, BASE + 1);

      await persistence().loadCampaign(local.id);

      expect(persistence()).toMatchObject({ saveState: 'saved', dirty: false });
      expect(puts()).toHaveLength(0);
    });

    it('treats a missing record as before (404 is not a pending-write conflict)', async () => {
      editInOldDocument();
      server.getStatus = 404;
      reloadDocument();

      await expect(persistence().loadCampaign(local.id)).resolves.toBe(false);

      expect(persistence().saveState).not.toBe('conflict');
      expect(persistence().recoveredPendingWrite).toBe(false);
      expect(puts()).toHaveLength(0);
    });

    it('reads once and writes nothing when there is no marker at all', async () => {
      installStore(local);

      await persistence().loadCampaign(local.id);

      expect(gets()).toHaveLength(1);
      expect(puts()).toHaveLength(0);
    });
  });
});
