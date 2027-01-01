import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type { CampaignArtifactUseReader } from '@/lib/interventions/GmCampaignArtifactUseDurable';

import { reconcileCoopBattle } from '@/lib/campaign/coop/reconcileCoopBattle';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry } from '../CampaignHostRegistry';
import {
  MockWireSocket,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

async function makeRegistry(): Promise<CampaignHostRegistry> {
  const registry = new CampaignHostRegistry();
  await registry.register('campaign-sync-match-1', {
    campaignId: 'campaign-1',
    hostPlayerId: 'host-player-1',
    roomCode: 'ABC234',
    state: {
      ...createEmptyCampaignState('campaign-1'),
      balance: 1_000_000,
      rosterUnits: {
        'unit-1': {
          unitId: 'unit-1',
          designation: 'Atlas AS7-D',
          status: 'operational',
        },
      },
    },
  });
  return registry;
}

function hostJoin() {
  return {
    kind: 'CampaignJoin',
    matchId: 'campaign-sync-match-1',
    ts: nowIso(),
    playerId: 'host-player-1',
    role: 'host',
    roomCode: 'ABC234',
  };
}

/**
 * Drain the microtask queue between inbound frames.
 *
 * Each acquisition of the host's write lock costs a promise hop, so the count
 * must cover a whole reconcile.
 */
async function flushAsyncHandlers(): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    await Promise.resolve();
  }
}

describe('bindCampaignSyncConnection ReconcileBattle routing', () => {
  it('reconciles a host battle once and broadcasts the committed events to a joined guest', async () => {
    const hostSocket = new MockWireSocket();
    const guestSocket = new MockWireSocket();
    const registry = await makeRegistry();
    const entry = registry.get('campaign-sync-match-1');
    expect(entry).not.toBeNull();
    const host = entry!.host;
    // The three doors used to be three public calls; the walk now takes
    // ONE batch door (finding #78), so the once-ness is proven on it. The
    // committed events below still prove all three doors ran inside it.
    const runBatchExclusive = jest.spyOn(host, 'runBatchExclusive');

    await bindCampaignSyncConnection({
      socket: hostSocket,
      registry,
      matchId: 'campaign-sync-match-1',
      verifiedPlayerId: 'host-player-1',
      logger: quietLogger,
      grantChannel: null,
    });
    await bindCampaignSyncConnection({
      socket: guestSocket,
      registry,
      matchId: 'campaign-sync-match-1',
      verifiedPlayerId: 'guest-player-1',
      logger: quietLogger,
      grantChannel: null,
    });

    hostSocket.inbound(hostJoin());
    guestSocket.inbound({
      kind: 'CampaignJoin',
      matchId: 'campaign-sync-match-1',
      ts: nowIso(),
      playerId: 'guest-player-1',
      role: 'guest',
      roomCode: 'ABC234',
    });
    await flushAsyncHandlers();
    guestSocket.sent.length = 0;

    const reconcileBattleFrame = {
      kind: 'CampaignHostIntent' as const,
      matchId: 'campaign-sync-match-1',
      ts: nowIso(),
      playerId: 'host-player-1',
      intent: {
        kind: 'ReconcileBattle' as const,
        campaignId: 'campaign-1',
        intentId: 'coop-recon-combat-match-1',
        payload: {
          campaignId: 'campaign-1',
          matchId: 'combat-match-1',
          fundsDelta: -25_000,
          fundsReason: 'Co-op mission resolution (combat-match-1)',
          salvageValue: 50_000,
          rosterChanges: [
            {
              unitId: 'unit-1',
              designation: 'Atlas AS7-D',
              status: 'destroyed' as const,
            },
          ],
        },
      },
    };

    hostSocket.inbound(reconcileBattleFrame);
    await flushAsyncHandlers();

    const campaignEvents = guestSocket.sent.filter(
      (message) => message.kind === 'CampaignEvent',
    );
    expect(campaignEvents).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({ type: 'FundsChanged' }),
      }),
      expect.objectContaining({
        event: expect.objectContaining({ type: 'SalvageAllocated' }),
      }),
      expect.objectContaining({
        event: expect.objectContaining({ type: 'RosterUnitChanged' }),
      }),
    ]);
    expect(runBatchExclusive).toHaveBeenCalledTimes(1);

    hostSocket.inbound(reconcileBattleFrame);
    await flushAsyncHandlers();

    expect(
      guestSocket.sent.filter((message) => message.kind === 'CampaignEvent'),
    ).toHaveLength(3);
    expect(runBatchExclusive).toHaveBeenCalledTimes(1);
  });

  it('refuses a ReconcileBattle whose matchId is invalidated and applies nothing', async () => {
    const hostSocket = new MockWireSocket();
    const registry = await makeRegistry();
    const entry = registry.get('campaign-sync-match-1');
    expect(entry).not.toBeNull();
    const runBatchExclusive = jest.spyOn(entry!.host, 'runBatchExclusive');
    const artifactUse: CampaignArtifactUseReader = jest.fn(() => ({
      kind: 'invalidated-artifact',
      artifactKind: 'salvage',
      artifactId: 'combat-match-1',
      branchId: 'cand-use-1',
      revision: 3,
    }));

    await bindCampaignSyncConnection({
      socket: hostSocket,
      registry,
      matchId: 'campaign-sync-match-1',
      verifiedPlayerId: 'host-player-1',
      logger: quietLogger,
      grantChannel: null,
      artifactUse,
    });

    hostSocket.inbound(hostJoin());
    await flushAsyncHandlers();
    hostSocket.sent.length = 0;

    hostSocket.inbound({
      kind: 'CampaignHostIntent',
      matchId: 'campaign-sync-match-1',
      ts: nowIso(),
      playerId: 'host-player-1',
      intent: {
        kind: 'ReconcileBattle',
        campaignId: 'campaign-1',
        intentId: 'coop-recon-combat-match-1',
        payload: {
          campaignId: 'campaign-1',
          matchId: 'combat-match-1',
          fundsDelta: -25_000,
          fundsReason: 'Co-op mission resolution (combat-match-1)',
          salvageValue: 50_000,
          rosterChanges: [],
        },
      },
    });
    await flushAsyncHandlers();

    expect(runBatchExclusive).not.toHaveBeenCalled();
    expect(artifactUse).toHaveBeenCalledWith(
      { streamType: 'campaign', streamId: 'campaign-1' },
      { artifactKind: 'salvage', artifactId: 'combat-match-1' },
    );
    expect(
      hostSocket.sent.filter((message) => message.kind === 'CampaignEvent'),
    ).toHaveLength(0);
    expect(
      hostSocket.sent.filter((message) => message.kind === 'Error'),
    ).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'INVALID_INTENT',
        reason: 'invalidated-artifact',
        artifactKind: 'salvage',
        artifactId: 'combat-match-1',
        branchId: 'cand-use-1',
        revision: 3,
      }),
    ]);
  });
});

type Store = 'in-memory' | 'durable';
const STORES: readonly Store[] = ['in-memory', 'durable'];
/** The stores whose host asks again under its lock. */
const ASKED_AGAIN: readonly Store[] = STORES;

describe('a battle result that waited its turn', () => {
  const HOST = 'host-player-1';
  const GUEST = 'guest-player-1';
  const BATTLE = 'combat-match-1';
  const RESULT = {
    campaignId: 'campaign-1',
    matchId: BATTLE,
    fundsDelta: -25_000,
    fundsReason: 'Repairs',
    salvageValue: 50_000,
    rosterChanges: [
      {
        unitId: 'unit-1',
        designation: 'Atlas AS7-D',
        status: 'destroyed' as const,
      },
    ],
  };
  const RECORDED = ['FundsChanged', 'SalvageAllocated', 'RosterUnitChanged'];

  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'battle-turn-'));
    resetSQLiteService();
  });
  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  type World = Awaited<ReturnType<typeof open>>;

  async function open(store: Store) {
    if (store === 'durable')
      getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
    const registry = await makeRegistry();
    const entry = registry.get('campaign-sync-match-1')!;
    expect(entry.host.hasCombatOutcomeInbox()).toBe(store === 'durable');
    const revoked = new Set<string>();
    const sealed = new Set<string>();
    const artifactUse: CampaignArtifactUseReader = (_stream, artifact) =>
      sealed.has(artifact.artifactId)
        ? {
            kind: 'invalidated-artifact',
            ...artifact,
            branchId: 'corrected',
            revision: 3,
          }
        : null;
    const membership = {
      isActive: (_c: string, _s: string, id: string) => !revoked.has(id),
      isRevoked: (_c: string, _s: string, id: string) => revoked.has(id),
      bind: () => ({ kind: 'bound' as const }),
      revoke: ({ participantId }: { participantId: string }) =>
        !revoked.has(participantId) && !!revoked.add(participantId),
    };
    const join = async (playerId: string) => {
      const socket = new MockWireSocket();
      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: 'campaign-sync-match-1',
        verifiedPlayerId: playerId,
        logger: quietLogger,
        grantChannel: null,
        membership,
        artifactUse,
      });
      socket.inbound({
        ...hostJoin(),
        playerId,
        role: playerId === HOST ? 'host' : 'guest',
      });
      await flushAsyncHandlers();
      socket.sent.length = 0;
      return socket;
    };
    const host = await join(HOST);
    await join(GUEST);
    const recorded: string[] = [];
    entry.host.subscribe(({ type }) => recorded.push(type));
    return { entry, host, join, recorded, revoked, sealed };
  }

  function send(socket: MockWireSocket, intent: Record<string, unknown>): void {
    socket.inbound({
      kind: 'CampaignHostIntent',
      matchId: 'campaign-sync-match-1',
      ts: nowIso(),
      playerId: HOST,
      intent: { campaignId: 'campaign-1', ...intent },
    });
  }

  const sendResult = (socket: MockWireSocket): void =>
    send(socket, {
      kind: 'ReconcileBattle',
      intentId: 'result-1',
      payload: RESULT,
    });

  /** The result waits for the lock while `first` runs under it. */
  async function resultBehind(
    { entry, host }: World,
    first: () => unknown,
  ): Promise<void> {
    let release = (): void => undefined;
    const held = entry.host.runBatchExclusive(async () => {
      await new Promise<void>((resolve) => (release = resolve));
      await first();
    });
    sendResult(host);
    await flushAsyncHandlers();
    // It passed the checks at the door and is in the queue.
    expect(entry.hasReconciledBattle(BATTLE)).toBe(true);
    release();
    await held;
    await flushAsyncHandlers();
  }

  const errorsOf = (socket: MockWireSocket) =>
    socket.sent.filter(({ kind }) => kind === 'Error');

  describe.each(ASKED_AGAIN)('on the %s store', (store) => {
    it('is not recorded once the game master has gone, and is when sent again', async () => {
      const world = await open(store);
      const { entry, recorded } = world;
      const before = entry.host.getState();

      await resultBehind(world, () => world.host.close());

      expect(entry.syncSession.isPaused()).toBe(true);
      expect(recorded).toEqual([]);
      expect(entry.host.getState()).toEqual(before);

      const back = await world.join(HOST);
      sendResult(back);
      await flushAsyncHandlers();
      expect(recorded).toEqual(RECORDED);
      expect(errorsOf(back)).toEqual([]);
    });

    it('is not recorded once the seat of its sender is gone, and is when they are back', async () => {
      const world = await open(store);
      const { entry, host, recorded, revoked } = world;
      const before = entry.host.getState();

      await resultBehind(world, () => revoked.add(HOST));

      expect(recorded).toEqual([]);
      expect(entry.host.getState()).toEqual(before);
      // One answer, which names the result that was refused.
      expect(errorsOf(host)).toEqual([
        expect.objectContaining({
          code: 'AUTH_REJECTED',
          reason: 'membership-revoked',
          intentId: 'result-1',
        }),
      ]);

      revoked.delete(HOST);
      sendResult(host);
      await flushAsyncHandlers();
      expect(recorded).toEqual(RECORDED);
    });
  });

  it.each(ASKED_AGAIN)(
    'is not recorded on the %s store once it is sealed, and is when it no longer is',
    async (store) => {
      const world = await open(store);
      const { entry, host, recorded, sealed } = world;
      const before = entry.host.getState();

      await resultBehind(world, () => sealed.add(BATTLE));

      expect(recorded).toEqual([]);
      expect(entry.host.getState()).toEqual(before);
      expect(errorsOf(host)).toEqual([
        expect.objectContaining({
          code: 'INVALID_INTENT',
          reason: 'invalidated-artifact',
          intentId: 'result-1',
          artifactKind: 'salvage',
          artifactId: BATTLE,
          branchId: 'corrected',
          revision: 3,
        }),
      ]);

      sealed.clear();
      sendResult(host);
      await flushAsyncHandlers();
      expect(recorded).toEqual(RECORDED);
    },
  );

  it.each(ASKED_AGAIN)(
    'is not recorded on the %s store once its session has closed',
    async (store) => {
      const world = await open(store);
      const { entry, host } = world;
      const log = entry.host.getEventLog();
      const before = [entry.host.getState(), await log.getCampaignEvents(0)];

      await resultBehind(world, () => entry.host.close());

      expect([entry.host.getState(), await log.getCampaignEvents(0)]).toEqual(
        before,
      );
      expect(errorsOf(host)).toEqual([
        expect.objectContaining({
          code: 'INVALID_INTENT',
          reason: 'session-closed',
          intentId: 'result-1',
        }),
      ]);
      expect(entry.hasReconciledBattle(BATTLE)).toBe(false);
    },
  );

  it('stays accepted when it is sent again and its session closes meanwhile', async () => {
    const world = await open('durable');
    const { entry, host } = world;
    await reconcileCoopBattle(entry.host, RESULT);
    const recorded = await entry.host.getEventLog().getCampaignEvents(0);

    await resultBehind(world, () => entry.host.close());

    expect(await entry.host.getEventLog().getCampaignEvents(0)).toEqual(
      recorded,
    );
    expect(errorsOf(host)).toEqual([]);
  });

  it('stays accepted when it is sent again and sealed meanwhile', async () => {
    const world = await open('durable');
    const { entry, host, recorded, sealed } = world;
    await reconcileCoopBattle(entry.host, RESULT);

    await resultBehind(world, () => sealed.add(BATTLE));

    expect(recorded).toEqual(RECORDED);
    expect(errorsOf(host)).toEqual([]);
  });

  describe.each(STORES)('on the %s store, as before,', (store) => {
    it('is recorded whole when the game master goes while it is', async () => {
      const world = await open(store);
      const { entry, host, recorded } = world;
      const { eventStore } = entry.host as unknown as {
        eventStore: Required<ICampaignEventStore>;
      };
      const append =
        store === 'durable' ? 'appendCombatOutcomeBatch' : 'appendCommandBatch';
      const save = eventStore[append] as (
        ...input: unknown[]
      ) => Promise<never>;

      await resultBehind(world, () => {
        // Past the question, before anything is written.
        jest.spyOn(eventStore, append).mockImplementationOnce((...input) => {
          host.close();
          return save(...input);
        });
      });

      expect(entry.syncSession.isPaused()).toBe(true);
      expect(entry.hasReconciledBattle(BATTLE)).toBe(true);
      expect(recorded).toEqual(RECORDED);
      expect(entry.host.getState()).toMatchObject({
        balance: 975_000,
        salvagePool: 50_000,
      });
    });

    it('is recorded behind the removal of a player who fought in it', async () => {
      const world = await open(store);
      const { host, recorded, revoked } = world;

      await resultBehind(world, () => revoked.add(GUEST));

      expect(recorded).toEqual(RECORDED);
      expect(errorsOf(host)).toEqual([]);
    });

    it('is recorded by the server itself while the game master is away', async () => {
      const { entry, host, recorded } = await open(store);
      host.close();
      expect(entry.syncSession.isPaused()).toBe(true);

      expect(await reconcileCoopBattle(entry.host, RESULT)).toMatchObject({
        ok: true,
      });
      expect(recorded).toEqual(RECORDED);
    });
  });

  it('stays accepted when it is sent again and its sender goes meanwhile', async () => {
    const world = await open('durable');
    const { entry, host, recorded, revoked } = world;
    await reconcileCoopBattle(entry.host, RESULT);

    await resultBehind(world, () => revoked.add(HOST));

    expect(recorded).toEqual(RECORDED);
    expect(errorsOf(host)).toEqual([]);
  });
});
