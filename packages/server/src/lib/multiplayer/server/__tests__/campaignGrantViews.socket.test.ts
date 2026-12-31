/**
 * @jest-environment node
 *
 * One player whose grants show different events, each on its own device: real
 * WebSockets, the production channel wiring and the real replica client. Also
 * what an earlier version left stored, when all grants of a player shared one
 * numbering.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';

import type { CampaignEventScope } from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  EVENT_TS,
  EXPIRES_AT,
  ISSUED_AT,
  PARTICIPANT_PLAYER,
  REVOKED_AT,
  appendCampaignEvent,
  closeCampaignDeliveryHarness,
  fundsEvent,
  mintGrantPrincipal,
  openCampaignDeliveryHarness,
} from '@/lib/campaign/delivery/__tests__/grantProjectionHarness';
import {
  readParticipantDeliveryCursor,
  recordParticipantAcknowledgement,
} from '@/lib/campaign/delivery/participantDeliveryCursor';
import {
  epochRequest,
  projectCampaignStreamForGrant,
} from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import { CampaignReplicaSyncClient } from '@/lib/campaign/replica/CampaignReplicaSyncClient';
import { campaignReplicaStreamId } from '@/lib/campaign/replica/campaignReplicaTypes';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import {
  createCampaignGrantChannelDepsFromSqlite,
  createCampaignReplicaStoreFromSqlite,
} from '../campaignGrantChannelDeps';
import {
  MATCH_ID,
  ManualLiveSource,
  drain,
  issueSignedGrant,
  memoryHost,
  quietLogger,
  registryForHost,
} from './campaignGrantChannel.test-helpers';

const campaignId = 'campaign-views';
const OBSERVER = 'observer';
const WIDE: readonly CampaignEventScope[] = ['gm', 'campaign'];
const NARROW: readonly CampaignEventScope[] = ['campaign'];
/** Still active on the system clock, which only the production wiring reads. */
const FAR = '2099-01-01T00:00:00.000Z';

type Signed = Awaited<ReturnType<typeof issueSignedGrant>>;

describe('grants of one player that show different events', () => {
  let harness: Awaited<ReturnType<typeof openCampaignDeliveryHarness>>;
  let host: ReturnType<typeof memoryHost>;
  let live: ManualLiveSource;
  let server: WebSocketServer;
  let sequence: number;
  let nowIso: string;
  let issues: number;
  /** Binds sockets without a channel, so that the binder opens its own. */
  let production: boolean;
  const clients: CampaignReplicaSyncClient[] = [];

  beforeEach(async () => {
    harness = await openCampaignDeliveryHarness();
    host = memoryHost(campaignId);
    live = new ManualLiveSource();
    sequence = 0;
    nowIso = EVENT_TS;
    issues = 0;
    production = false;
    server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    server.on('connection', (socket) => {
      void bindCampaignSyncConnection({
        socket: socket as never,
        matchId: MATCH_ID,
        verifiedPlayerId: PARTICIPANT_PLAYER,
        registry: registryForHost(host, MATCH_ID),
        logger: quietLogger,
        grantChannel: production ? undefined : channel(),
        grantLiveSource: live,
      });
    });
    await once(server, 'listening');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    for (const client of clients.splice(0)) client.disconnect();
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
    host.close();
    await closeCampaignDeliveryHarness(harness);
  });

  const channel = () =>
    createCampaignGrantChannelDepsFromSqlite({ clock: () => nowIso });

  const issue = (
    scopes: readonly CampaignEventScope[],
    participantId = PARTICIPANT_PLAYER,
    expiresAt = EXPIRES_AT,
  ): Promise<Signed> =>
    issueSignedGrant(harness, {
      campaignId,
      participantId,
      scopes,
      expiresAt,
      // One second apart, so the grants have a fixed order.
      issuedAt: new Date(Date.parse(ISSUED_AT) + 1000 * issues++).toISOString(),
    });

  async function commit(...scopes: CampaignEventScope[]): Promise<void> {
    for (const scope of scopes) {
      const reason = `${scope}-${sequence}`;
      await appendCampaignEvent(
        harness,
        fundsEvent(campaignId, sequence, scope, reason),
      );
      sequence += 1;
    }
    live.wake();
  }

  /** Every stored row of a device, whole. */
  const rows = ({ grant }: Signed) =>
    harness.db
      .prepare(
        'SELECT * FROM event_journal_events WHERE stream_id = ? ORDER BY stream_revision',
      )
      .all(campaignReplicaStreamId(campaignId, grant.grantId));

  /** What a device holds: the events by reason, in stored order. */
  async function held({ grant }: Signed): Promise<string[]> {
    const reasons: string[] = [];
    await createCampaignReplicaStoreFromSqlite(() => EVENT_TS).readReplicaState(
      campaignId,
      grant.grantId,
      (_campaign, items) => {
        for (const { event } of items)
          if (event.type === 'FundsChanged') reasons.push(event.payload.reason);
        return {} as never;
      },
    );
    return reasons;
  }

  const cursor = ({ grant }: Signed) =>
    readParticipantDeliveryCursor(harness.db, {
      campaignId,
      grantId: grant.grantId,
      participantId: grant.participantId,
    });

  function url(): string {
    const address = server.address();
    assert.ok(address !== null && typeof address === 'object');
    return `ws://127.0.0.1:${address.port}`;
  }

  /** Dials the real client over TCP. */
  async function dial({ grant, token }: Signed) {
    const closed: (string | null)[] = [];
    const client = new CampaignReplicaSyncClient({
      url: url(),
      matchId: MATCH_ID,
      campaignId,
      grantId: grant.grantId,
      playerId: PARTICIPANT_PLAYER,
      token,
      store: createCampaignReplicaStoreFromSqlite(() => EVENT_TS),
      socketFactory: (target) => new WebSocket(target) as never,
      nowIso: () => EVENT_TS,
      onClosed: (reason) => closed.push(reason),
    });
    clients.push(client);
    await client.connect();
    return { client, closed };
  }

  /** Waits until a device has stored and reported exactly this many items. */
  async function reaches(device: Signed, count: number): Promise<void> {
    await drain(() => cursor(device)?.ackedSequence === count);
    expect(cursor(device)?.ackedSequence).toBe(count);
  }

  /**
   * The channel as released before grants had their own numbering: every
   * grant of a player resolves to the revision of the whole campaign, which a
   * player with one grant still gets.
   */
  function releasedDeps() {
    const { projectDeps } = channel();
    return {
      ...projectDeps,
      viewerResolver: new AuthorizedViewerResolver({
        lookupMembership: async (principalId, session) => {
          const viewer = await projectDeps.viewerResolver.resolve(
            mintGrantPrincipal(OBSERVER),
            session,
          );
          return {
            ...viewer,
            principalId,
            participantId: principalId,
            principalKind: 'human',
            active: true,
          };
        },
      }),
    };
  }

  /** One page for a grant, stored and reported as the released pair did. */
  async function page({ grant }: Signed, deps = releasedDeps(), report = true) {
    const store = createCampaignReplicaStoreFromSqlite(() => EVENT_TS);
    const principal = mintGrantPrincipal(grant.participantId);
    const sent = await projectCampaignStreamForGrant(deps, {
      principal,
      grantId: grant.grantId,
      cursor: await store.lastCursor(campaignId, grant.grantId),
    });
    assert.ok(sent.kind === 'page');
    const stored = await store.ingest(campaignId, grant.grantId, sent);
    const last = sent.items.at(-1);
    if (report && stored.kind === 'applied' && last)
      await recordParticipantAcknowledgement(
        harness.db,
        deps,
        {
          principal,
          grantId: grant.grantId,
          deliveryEpochId: sent.deliveryEpochId,
          ackedSequence: last.deliverySequence,
        },
        EVENT_TS,
      );
    return {
      epoch: sent.deliveryEpochId,
      numbers: sent.items.map((item) => item.deliverySequence),
      stored: stored.kind,
    };
  }

  it('keeps both devices contiguous over real sockets while events interleave', async () => {
    const narrow = await issue(NARROW);
    const wide = await issue(WIDE);
    await commit('campaign', 'gm', 'campaign');
    const one = await dial(narrow);
    const two = await dial(wide);
    await reaches(narrow, 2);
    await reaches(wide, 3);
    await commit('gm');
    await reaches(wide, 4);
    await commit('campaign');
    await reaches(narrow, 3);
    await reaches(wide, 5);

    expect(await held(narrow)).toEqual([
      'campaign-0',
      'campaign-2',
      'campaign-4',
    ]);
    expect(await held(wide)).toEqual([
      'campaign-0',
      'gm-1',
      'campaign-2',
      'gm-3',
      'campaign-4',
    ]);
    expect([one.closed, two.closed]).toEqual([[], []]);
    expect([one.client.status(), two.client.status()]).toEqual([
      'connected',
      'connected',
    ]);
    expect(cursor(narrow)?.deliveryEpochId).not.toBe(
      cursor(wide)?.deliveryEpochId,
    );
  });

  it('refuses an acknowledgement of one view for the other', async () => {
    const narrow = await issue(NARROW);
    const wide = await issue(WIDE);
    await commit('campaign', 'gm');
    await dial(narrow);
    await dial(wide);
    await reaches(narrow, 1);
    await reaches(wide, 2);
    const before = [cursor(narrow), cursor(wide)];
    const { projectDeps } = channel();
    for (const [mine, other] of [
      [narrow, wide],
      [wide, narrow],
    ] as const) {
      const answer = await recordParticipantAcknowledgement(
        harness.db,
        projectDeps,
        {
          principal: mintGrantPrincipal(PARTICIPANT_PLAYER),
          grantId: mine.grant.grantId,
          deliveryEpochId: cursor(other)!.deliveryEpochId,
          ackedSequence: 1,
        },
        EVENT_TS,
      );
      expect(answer).toEqual({
        kind: 'foreign-epoch',
        currentEpochId: cursor(mine)!.deliveryEpochId,
      });
    }
    expect([cursor(narrow), cursor(wide)]).toEqual(before);
  });

  it.each([
    ['one grant', [NARROW]],
    ['equal grants', [NARROW, NARROW]],
  ] as const)(
    'continues a stored device with %s as before',
    async (_name, scopes) => {
      await issue(NARROW, OBSERVER);
      const devices: Signed[] = [];
      for (const scope of scopes) devices.push(await issue(scope));
      await commit('campaign', 'gm', 'campaign');
      const epochs = [];
      for (const device of devices) epochs.push((await page(device)).epoch);
      expect(new Set(epochs).size).toBe(1);
      const before = devices.map(rows);
      await commit('campaign');
      for (const [index, device] of devices.entries()) {
        const { closed } = await dial(device);
        await reaches(device, 3);
        expect(closed).toEqual([]);
        expect(cursor(device)?.deliveryEpochId).toBe(epochs[0]);
        expect(rows(device).slice(0, 2)).toEqual(before[index]);
      }
    },
  );

  it('continues the only used device of a player with two different grants', async () => {
    await issue(NARROW, OBSERVER);
    const unused = await issue(WIDE);
    const used = await issue(NARROW);
    await commit('campaign', 'gm', 'campaign');
    const { epoch } = await page(used);
    const before = rows(used);
    await commit('gm', 'campaign');
    const first = await dial(used);
    await reaches(used, 3);
    // The other device starts now and must not disturb the first.
    const second = await dial(unused);
    await reaches(unused, 5);
    await commit('gm', 'campaign');
    await reaches(used, 4);
    await reaches(unused, 7);
    expect([first.closed, second.closed]).toEqual([[], []]);
    expect(cursor(used)?.deliveryEpochId).toBe(epoch);
    expect(rows(used).slice(0, 2)).toEqual(before);
    expect(cursor(unused)?.deliveryEpochId).not.toBe(epoch);
  });

  it('continues a stored device whose acknowledgement was lost', async () => {
    await issue(NARROW, OBSERVER);
    await issue(WIDE);
    const used = await issue(NARROW);
    await commit('campaign', 'gm');
    // A checkpoint after a withheld event is withheld from this grant too.
    await appendCampaignEvent(harness, {
      ...fundsEvent(campaignId, sequence, 'campaign', ''),
      type: 'CampaignSnapshotPublished',
      payload: { state: createEmptyCampaignState(campaignId) },
    });
    sequence += 1;
    await commit('campaign');
    const { epoch } = await page(used, releasedDeps(), false);
    expect(cursor(used)).toBeNull();
    await commit('campaign');
    const { closed } = await dial(used);
    await reaches(used, 3);
    expect(closed).toEqual([]);
    expect(cursor(used)?.deliveryEpochId).toBe(epoch);
  });

  it.each([
    ['has met its gap', true],
    ['would meet its gap next', false],
  ])(
    'leaves the shared numbering to the one view it still fits when the other %s',
    async (_name, met) => {
      await issue(NARROW, OBSERVER);
      const narrow = await issue(NARROW);
      const wide = await issue(WIDE);
      await commit('campaign');
      const { epoch } = await page(narrow);
      await page(wide);
      await commit('gm');
      await page(wide);
      if (met) {
        await commit('campaign');
        // Number 2 went to an event this device never gets.
        expect(await page(narrow)).toEqual({
          epoch,
          numbers: [3],
          stored: 'gap',
        });
      }
      const before = rows(narrow);

      const broken = await dial(narrow);
      await drain(() => broken.closed.length > 0);
      const working = await dial(wide);
      if (!met) await commit('campaign');
      await reaches(wide, 3);

      expect(working.closed).toEqual([]);
      expect(cursor(wide)?.deliveryEpochId).toBe(epoch);
      // Its copy cannot change numbering, so it ends and keeps what it holds.
      expect(broken.closed).toEqual(['delivery-foreign-epoch']);
      expect(rows(narrow)).toEqual(before);
    },
  );

  it('numbers an empty device afresh when the shared numbering fits no view', async () => {
    await issue(NARROW, OBSERVER);
    const narrow = await issue(NARROW);
    const wide = await issue(WIDE);
    await commit('gm', 'campaign');
    const { epoch } = await page(narrow);
    expect(await page(wide)).toEqual({ epoch, numbers: [2, 1], stored: 'gap' });
    const { closed } = await dial(wide);
    await reaches(wide, 2);
    expect(closed).toEqual([]);
    expect(await held(wide)).toEqual(['gm-0', 'campaign-1']);
    expect(cursor(wide)?.deliveryEpochId).not.toBe(epoch);
  });

  it('does not move a device to a shared numbering nothing was sent in', async () => {
    await issue(NARROW, OBSERVER);
    const narrow = await issue(NARROW);
    await issue(WIDE);
    await commit('campaign');
    const first = await dial(narrow);
    await reaches(narrow, 1);
    const own = cursor(narrow)?.deliveryEpochId;
    first.client.disconnect();
    // An earlier version refused this device and left an empty epoch.
    const { viewerResolver, deliveryStore } = releasedDeps();
    const empty = deliveryStore.resolveEpoch(
      await viewerResolver.resolve(
        mintGrantPrincipal(PARTICIPANT_PLAYER),
        campaignId,
      ),
      epochRequest(campaignId),
    );
    expect(empty.deliveryEpochId).not.toBe(own);
    await commit('campaign');
    const { closed } = await dial(narrow);
    await reaches(narrow, 2);
    expect(closed).toEqual([]);
    expect(cursor(narrow)?.deliveryEpochId).toBe(own);
  });

  it('gives numbering that fits both views to the device that used it, for good', async () => {
    await issue(NARROW, OBSERVER);
    const older = await issue(WIDE);
    const used = await issue(NARROW);
    await commit('campaign');
    const { epoch } = await page(used);
    const current = async (device: Signed) => {
      // New wiring each time, as after a restart.
      const viewer = channel().projectDeps.viewerResolver.forGrant(
        device.grant.grantId,
      );
      return (
        await viewer.resolve(mintGrantPrincipal(PARTICIPANT_PLAYER), campaignId)
      ).membershipRevision;
    };
    const first = [await current(used), await current(older)];
    expect(first[0]).not.toBe(first[1]);
    await dial(older);
    await reaches(older, 1);
    await commit('campaign');
    await dial(used);
    await reaches(used, 2);
    await reaches(older, 2);
    expect(cursor(used)?.deliveryEpochId).toBe(epoch);
    expect([await current(used), await current(older)]).toEqual(first);
  });

  it('keeps each grant to its own access, revocation and expiry', async () => {
    const narrow = await issue(NARROW);
    const wide = await issue(WIDE);
    const brief = await issue(['gm'], PARTICIPANT_PLAYER, REVOKED_AT);
    const foreign = await issue(NARROW, 'someone-else');
    const resolve = (device: Signed) =>
      channel()
        .projectDeps.viewerResolver.forGrant(device.grant.grantId)
        .resolve(mintGrantPrincipal(PARTICIPANT_PLAYER), campaignId);
    const refusal = { code: 'no-active-membership' };
    expect((await resolve(narrow)).role).toBe('player');
    expect((await resolve(wide)).role).toBe('gm');
    await expect(resolve(foreign)).rejects.toMatchObject(refusal);
    nowIso = REVOKED_AT;
    await expect(resolve(brief)).rejects.toMatchObject(refusal);
    harness.grantStore.revokeGrant(wide.grant.grantId, REVOKED_AT);
    await expect(resolve(wide)).rejects.toMatchObject(refusal);
    expect((await resolve(narrow)).role).toBe('player');
  });

  it('gives no numbering to a caller that does not say which view it serves', async () => {
    await issue(NARROW);
    const { viewerResolver } = channel().projectDeps;
    const principal = mintGrantPrincipal(PARTICIPANT_PLAYER);
    await expect(
      viewerResolver.resolve(principal, campaignId),
    ).resolves.toBeTruthy();
    await issue(WIDE);
    await expect(viewerResolver.resolve(principal, campaignId)).rejects.toThrow(
      /names no grant/,
    );
  });

  describe('on one connection with the production wiring', () => {
    /** Two views of one player, the wide one in numbering both once shared. */
    async function sharedBefore(length: number, reported = false) {
      production = true;
      await issue(NARROW, OBSERVER, FAR);
      const wide = await issue(WIDE, PARTICIPANT_PLAYER, FAR);
      const narrow = await issue(NARROW, PARTICIPANT_PLAYER, FAR);
      for (let i = 0; i < length; i += 1)
        await commit(i % 5 === 1 ? 'gm' : 'campaign');
      const { epoch } = await page(wide, releasedDeps(), reported);
      return { wide, narrow, epoch };
    }

    /** Joins by hand, so that the test decides what is acknowledged. */
    async function join({ grant, token }: Signed) {
      const socket = new WebSocket(url());
      const frames: IServerMessage[] = [];
      socket.on('message', (data) => frames.push(JSON.parse(String(data))));
      await once(socket, 'open');
      const say = (frame: Record<string, unknown>) =>
        socket.send(
          JSON.stringify({
            matchId: MATCH_ID,
            ts: EVENT_TS,
            playerId: PARTICIPANT_PLAYER,
            campaignId,
            grantId: grant.grantId,
            ...frame,
          }),
        );
      /** Returns once the server has dealt with the acknowledgement. */
      const ack = async (deliveryEpochId: string, ackedSequence: number) => {
        say({ kind: 'CampaignGrantAck', deliveryEpochId, ackedSequence });
        // Answered in order, and an acknowledgement waits for no timer or I/O.
        const errors = () => frames.filter(({ kind }) => kind === 'Error');
        const before = errors().length;
        socket.send('not json');
        await drain(() => errors().length > before);
        expect(errors()).toHaveLength(before + 1);
        await drain();
      };
      say({ kind: 'CampaignGrantJoin', token, cursor: null });
      await drain(() => frames.length > 0);
      const [first] = frames;
      assert.ok(first?.kind === 'CampaignGrantDelivery');
      return { ack, epoch: first.deliveryEpochId };
    }

    it.each([20, 520])(
      'reads none of %i earlier events again for a new one',
      async (length) => {
        const { wide, narrow, epoch } = await sharedBefore(length, true);
        const devices = [await dial(wide), await dial(narrow)];
        const visible = length - Math.ceil((length - 1) / 5);
        await commit('campaign');
        await reaches(wide, length + 1);
        await reaches(narrow, visible + 1);
        await drain();

        const old = sequence;
        const reads = jest.spyOn(SQLiteEventJournal.prototype, 'readStream');
        for (let i = 1; i <= 3; i += 1) {
          await commit('gm', 'campaign');
          await reaches(wide, old + 2 * i);
          await reaches(narrow, visible + 1 + i);
        }
        const read = (
          await Promise.all(reads.mock.results.map(({ value }) => value))
        )
          .flat()
          .filter(({ streamId }) => streamId === campaignId)
          .map(({ streamRevision }) => streamRevision);

        expect(read.filter((revision) => revision <= old)).toHaveLength(0);
        expect(new Set(read).size).toBe(6);
        expect(cursor(wide)?.deliveryEpochId).toBe(epoch);
        expect(cursor(narrow)?.deliveryEpochId).not.toBe(epoch);
        expect((await held(narrow)).join()).not.toContain('gm');
        expect(devices.map(({ closed }) => closed)).toEqual([[], []]);
      },
    );

    it('moves a cursor only in the current epoch of an active grant', async () => {
      const { wide, narrow, epoch } = await sharedBefore(5);
      const other = await join(narrow);
      const device = await join(wide);
      expect(device.epoch).toBe(epoch);
      await device.ack(epoch, 1);
      await device.ack(other.epoch, 2);
      expect(cursor(wide)?.ackedSequence).toBe(1);
      await device.ack(epoch, 2);
      expect(cursor(wide)?.ackedSequence).toBe(2);

      await other.ack(other.epoch, 1);
      expect(cursor(narrow)?.ackedSequence).toBe(1);
      harness.grantStore.revokeGrant(narrow.grant.grantId, REVOKED_AT);
      await other.ack(other.epoch, 2);
      expect(cursor(narrow)?.ackedSequence).toBe(1);
      // The revocation also ended the numbering of the grant that stays.
      await device.ack(epoch, 3);
      expect(cursor(wide)?.ackedSequence).toBe(2);
    });

    it('follows the numbering of a campaign that starts over', async () => {
      const { wide, epoch } = await sharedBefore(5);
      const device = await join(wide);
      await device.ack(epoch, 1);
      const stream = epochRequest(campaignId);
      channel().projectDeps.deliveryStore.bumpGeneration(
        campaignId,
        stream.streamType,
        stream.streamId,
      );
      await device.ack(epoch, 2);
      expect(cursor(wide)?.ackedSequence).toBe(1);
    });

    it('uses the database that is open now, also after none was', async () => {
      const { wide, epoch } = await sharedBefore(5);
      const device = await join(wide);
      await device.ack(epoch, 1);
      resetSQLiteService();
      await device.ack(epoch, 2);
      getSQLiteService().initialize();
      const stored = () =>
        readParticipantDeliveryCursor(getSQLiteService().getDatabase(), {
          ...wide.grant,
        })?.ackedSequence;
      expect(stored()).toBe(1);
      await device.ack(epoch, 3);
      expect(stored()).toBe(3);
    });
  });
});
