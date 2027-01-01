/**
 * Resuming a co-op session from before campaigns had a shared log: what is safe to go on with, and what stays closed.
 *
 * A co-op campaign hosted by a version before 25 September 2026 (v2.0.0: no shared log, no marker, no way to end the
 * session) opened by today's code. Nothing overrides the journal switch. The old server's part is what its PUT did:
 * `saveCampaign`, and the match in the durable match store. The rest is today's routes, registry, socket and arbiter.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { act, cleanup, render, screen } from '@testing-library/react';
import { createMocks, type RequestMethod } from 'node-mocks-http';
import {
  mkdtempSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as afterHandlers } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import { createElement } from 'react';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { useTempCampaignDatabase } from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { mintHolder } from '@/__tests__/api/campaigns/campaignRouteFixture';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop/CampaignCoopRouteSurfaceConnected';
import { bindHostCampaignMirror } from '@/components/campaign/coop/hostCampaignMirror';
import { QUIET_WINDOW_MS } from '@/components/campaign/coop/useCampaignQuietWatch';
import { CampaignNotOpenedError } from '@/lib/campaign/authority/campaignHealth';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { shareCountedBattles } from '@/lib/campaign/battle/countedBattles';
import {
  _resetCampaignSyncTransportsForTest,
  type CampaignSyncFrameHandler,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { _resetCoopRuntimeSessions } from '@/lib/campaign/coop/coopRuntimeSession';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import {
  MockWireSocket,
  quietLogger,
} from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { createCampaignSessionMembershipPort } from '@/lib/multiplayer/server/campaignSessionMembershipPort';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { selectCampaignEventStore } from '@/lib/multiplayer/server/getCampaignEventStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import campaignHandler from '@/pages/api/campaigns/[id]';
import sharedLogHandler from '@/pages/api/campaigns/[id]/shared-log';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { reply } from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import { addAcquisitionRequest } from '@/stores/campaign/campaignCommandActions';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { saveTrade } from '@/stores/campaign/saveTrade';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

const MATCH = 'match-july';
const CODE = 'ABC234';
const START = 5_000_000;
const p = () => useCampaignPersistenceStore.getState();
const live = () => campaignStore().getState().campaign!;
let id = '';
let oldServer = false;
let shared: unknown[] = [];
let dir = '';
let gm: Awaited<ReturnType<typeof mintHolder>>;
let guest: typeof gm;
const stops: (() => void)[] = [];

async function route(
  url: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const [, name, sub] =
    /^\/api\/campaigns\/([^/?]+)(\/shared-log)?$/.exec(String(url)) ?? [];
  if (!name) return reply(404, {});
  const sent = init?.body ? JSON.parse(String(init.body)) : undefined;
  if (oldServer && init?.method === 'PUT') {
    const saved = saveCampaign(sent.envelope, sent.baseVersion);
    return saved.kind === 'ok' ? reply(200, saved.record) : reply(409, saved);
  }
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: { id: decodeURIComponent(name) },
    headers: Object.fromEntries(new Headers(init?.headers)),
    body: sent,
  });
  await (sub ? sharedLogHandler : campaignHandler)(req, res);
  const body = res._getJSONData();
  if (sub) shared.push(body);
  return {
    ok: res._getStatusCode() < 300,
    status: res._getStatusCode(),
    json: async () => body,
    headers: new Headers(res._getHeaders() as Record<string, string>),
  } as Response;
}
const row = (): SerializedCampaign => {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};
const quiet = () => afterHandlers();
const order = async () => {
  const placed = await saveTrade(() =>
    addAcquisitionRequest({
      partName: 'Medium Laser',
      quantity: 1,
      availability: AvailabilityRating.C,
      isConsumable: false,
    }),
  );
  await quiet();
  expect(placed.applied).toBe(true);
};
const now = () => ({
  page: live().finances.balance.amount,
  row: row().body.finances.balance,
  host: getCampaignHostRegistry().liveEntryFor(id)?.host.getState().balance,
  dirty: p().dirty,
  orders: row().body.shoppingList?.items.length ?? 0,
});

describe('an old co-op session opened again', () => {
  useTempCampaignDatabase('july-');
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'july-match-'));
    localStorage.clear();
    resetCampaignStore();
    useCampaignRosterStore.getState().reset();
    p().reset();
    _resetCoopRuntimeSessions();
    shared = [];
    jest.spyOn(global, 'fetch').mockImplementation(route);
  });
  afterEach(() => {
    cleanup();
    _resetCampaignSyncTransportsForTest();
    jest.useRealTimers();
    jest.restoreAllMocks();
    stops.splice(0).forEach((stop) => stop());
    uninstallCampaignPersistenceWiring();
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
    p().reset();
    resetCampaignStore();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Hosts a campaign, plays one saved trade in that session, then restarts into today's version and opens it. */
  async function hostThenUpgrade(old: boolean) {
    oldServer = old;
    id = campaignStore()
      .getState()
      .createCampaign(
        'Trades',
        'mercenary',
        { startingFunds: START },
        { coopSession: createHostCoopSession(CODE, MATCH) },
      );
    useCampaignRosterStore.getState().initRoster(id);
    campaignStore().setState({
      campaign: {
        ...live(),
        currentDate: new Date('3025-01-02T00:00:00Z'),
      } as ICampaignWithCommand,
    });
    installCampaignPersistenceWiring();
    expect((await p().saveCampaign()).status).toBe('saved');
    gm = await mintHolder('july-gm');
    guest = await mintHolder('july-guest');
    storeCoopCampaignToken({
      matchId: MATCH,
      playerId: gm.playerId,
      wireToken: gm.wire,
      displayName: 'Host',
    });
    rememberHostedCoopMatch(MATCH, gm.playerId);
    const matches = new DurableMatchStore({
      path: path.join(dir, 'matches.db'),
    });
    stops.push(() => (matches as unknown as { close?: () => void }).close?.());
    const at = '2026-07-20T00:00:00.000Z';
    await matches.createMatch({
      matchId: MATCH,
      hostPlayerId: gm.playerId,
      playerIds: [gm.playerId, guest.playerId],
      sideAssignments: [],
      status: 'lobby',
      createdAt: at,
      updatedAt: at,
      config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
      layout: '1v1',
      roomCode: CODE,
      coopCampaign: {
        campaignId: id,
        state: authoritativeStateFromSerializedCampaign(row()),
        arbitrationMode: 'host-review',
      },
    } as unknown as IMatchMeta);
    _setDefaultMatchStoreForTests(matches);
    await order(); // no live host in this process: an ordinary save, as in July
    // The upgrade: a new process and a freshly opened page.
    oldServer = false;
    uninstallCampaignPersistenceWiring();
    _resetCampaignHostRegistry();
    resetCampaignStore();
    p().reset();
    useCampaignRosterStore.getState().reset();
    installCampaignPersistenceWiring();
    expect(await p().loadCampaign(id)).toBe(true);
    await quiet();
  }

  async function connect(
    who: typeof gm,
    role: 'host' | 'guest',
    hear?: (message: IServerMessage) => void,
  ) {
    const socket = new MockWireSocket();
    const send = socket.send.bind(socket);
    socket.send = (data) => {
      send(data);
      hear?.(JSON.parse(data));
    };
    await bindCampaignSyncConnection({
      socket,
      matchId: MATCH,
      verifiedPlayerId: who.playerId,
      logger: quietLogger,
      grantChannel: null,
      membership: createCampaignSessionMembershipPort(),
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: MATCH,
      ts: new Date().toISOString(),
      playerId: who.playerId,
      role,
      roomCode: CODE,
    });
    await quiet();
    return socket;
  }
  async function connectPage() {
    const listeners = new Set<CampaignSyncFrameHandler>();
    const transport = {
      matchId: MATCH,
      campaignId: id,
      playerId: gm.playerId,
      role: 'host',
      onFrame: (handler: CampaignSyncFrameHandler) => {
        listeners.add(handler);
        return () => listeners.delete(handler);
      },
    } as never;
    const mirror = bindHostCampaignMirror({
      campaignId: id,
      matchId: MATCH,
      transport,
      reused: false,
    });
    stops.push(mirror.release);
    return connect(gm, 'host', (message) => {
      for (const listener of listeners) listener(message);
    });
  }
  /** A guest asks to spend; the game master approves it on the page. */
  async function guestSpends(host: MockWireSocket, from: MockWireSocket) {
    const ts = new Date().toISOString();
    from.inbound({
      kind: 'CampaignProposal',
      matchId: MATCH,
      ts,
      playerId: guest.playerId,
      proposal: {
        proposalId: 'prop-1',
        campaignId: id,
        proposingPlayerId: guest.playerId,
        ts,
        intent: {
          kind: 'SpendFunds',
          campaignId: id,
          intentId: 'spend-1',
          payload: { amount: 1_000, reason: 'Ammo' },
        },
      },
    });
    await quiet();
    host.inbound({
      kind: 'CampaignDecision',
      matchId: MATCH,
      ts,
      playerId: gm.playerId,
      proposalId: 'prop-1',
      decision: 'approve',
    });
    await quiet();
  }
  const marker = () => readCampaignMigrationMarker(id).kind;

  /** The server stops; the page and a new process open the campaign again. */
  async function restart() {
    stops.splice(1).forEach((stop) => stop());
    uninstallCampaignPersistenceWiring();
    _resetCampaignHostRegistry();
    resetCampaignStore();
    p().reset();
    useCampaignRosterStore.getState().reset();
    _resetCoopRuntimeSessions();
    installCampaignPersistenceWiring();
    expect(await p().loadCampaign(id)).toBe(true);
    await quiet();
  }
  const events = () =>
    getSQLiteService()
      .getDatabase()
      .prepare('SELECT count(*) FROM event_journal_events WHERE stream_id = ?')
      .pluck()
      .get(id) as number;

  const db = () => getSQLiteService().getDatabase();
  /** Every stored column of every journal table, and of the campaign, its marker and its backups. */
  const journalTables = () =>
    db()
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'event_journal%' OR name LIKE 'event_history%') ORDER BY name",
      )
      .pluck()
      .all() as string[];
  const evidence = () =>
    Object.fromEntries(
      journalTables().map((name) => [
        name,
        db()
          .prepare(`SELECT * FROM "${name}"`)
          .all()
          .map((one) => JSON.stringify(one)),
      ]),
    );
  const backupDir = () =>
    path.join(path.dirname(db().name), 'campaign-backups');
  const backups = () =>
    existsSync(backupDir()) ? readdirSync(backupDir()) : [];
  const stored = () => ({
    row: db().prepare('SELECT * FROM campaigns').all(),
    markers: db().prepare('SELECT * FROM campaign_authority_migration').all(),
    log: evidence(),
    backups: backups(),
  });
  const refusals = (socket: MockWireSocket) =>
    socket.sent
      .filter(({ kind }) => kind === 'Error')
      .map((frame) => {
        const { code, reason } = frame as unknown as {
          code: string;
          reason: string;
        };
        return { code, reason };
      });

  /** A version from 25 September to today hosted it without a marker: its host wrote an opening snapshot, and what was ordered. */
  async function hostedUnmarked(...intents: object[]) {
    const host = new CampaignMatchHost({
      campaignId: id,
      hostPlayerId: gm.playerId,
      eventStore: selectCampaignEventStore().store,
      initialState: {
        ...authoritativeStateFromSerializedCampaign(row()),
        balance: START,
      },
    });
    await host.open();
    for (const intent of intents)
      expect(
        await host.applyHostIntent({ campaignId: id, ...intent } as never),
      ).toMatchObject({ ok: true });
    host.close();
  }
  const SPEND = {
    kind: 'SpendFunds',
    intentId: 'old-spend',
    payload: { amount: 1_000, reason: 'Ammo' },
  };
  const REMOVE = {
    kind: 'RemoveParticipant',
    intentId: 'old-remove',
    payload: { participantId: 'somebody' },
  };

  /** Refused, for host and guest, any number of times, with nothing written; the campaign opens and saves alone. */
  async function staysClosed(words: RegExp, canSave = true) {
    const before = stored();
    for (const [who, role] of [
      [gm, 'host'],
      [guest, 'guest'],
      [gm, 'host'],
    ] as const) {
      const [first, ...more] = refusals(await connect(who, role));
      expect(first).toEqual({
        code: 'MATCH_QUARANTINED',
        reason: expect.stringMatching(words),
      });
      expect(more).toEqual([]);
    }
    expect(getCampaignHostRegistry().liveEntryFor(id)).toBeNull();
    expect(stored()).toEqual(before);
    if (!canSave) return;
    const right = row().body.finances.balance;
    await order();
    expect(row().body.finances.balance).toBeLessThan(right);
    expect({ ...stored(), row: 0 }).toEqual({ ...before, row: 0 });
  }

  describe('goes on', () => {
    beforeEach(() => hostThenUpgrade(true));
    it('A1 without a log: from a backup and a first entry, both the save as it was', async () => {
      const before = stored();
      const saved = row();
      const heard: string[] = [];
      await connect(gm, 'host', (message) => {
        heard.push(message.kind);
        if (heard.length === 1)
          expect([backups().length, events(), marker()]).toEqual([1, 1, 'ok']);
      });
      expect(heard).toContain('CampaignSnapshot');
      expect(stored().row).toEqual(before.row);
      expect(
        gunzipSync(
          readFileSync(path.join(backupDir(), backups()[0]!)),
        ).toString(),
      ).toContain(`"balance":${saved.body.finances.balance}`);
      expect(now()).toMatchObject({
        page: START - 40_000,
        row: START - 40_000,
        host: START - 40_000,
      });
    });
    it.each([
      ['only the snapshot of its opening', []],
      ['a snapshot and an entry that is no order', [REMOVE]],
    ])(
      'A2 from a log with %s: every old entry stays byte for byte',
      async (_name, intents) => {
        await hostedUnmarked(...intents);
        const before = evidence();
        const saved = row();
        const count = events();
        await connectPage();
        const after = evidence();
        for (const table of [
          'event_journal_events',
          'event_journal_commands',
        ].filter((name) => before[name]))
          expect(after[table]!.slice(0, before[table]!.length)).toEqual(
            before[table],
          );
        expect([events() - count, backups().length, marker()]).toEqual([
          1,
          1,
          'ok',
        ]);
        expect(row()).toEqual(saved);
        expect(now()).toMatchObject({
          page: START - 40_000,
          row: START - 40_000,
          host: START - 40_000,
        });
      },
    );
    it('A4 while both players and the page ask at once: one backup, one entry, nobody waits for ever', async () => {
      await Promise.all([
        connectPage(),
        connect(guest, 'guest'),
        route(`/api/campaigns/${id}/shared-log`, {
          method: 'POST',
          body: '{"action":"add"}',
        }),
      ]);
      expect([backups().length, events(), marker()]).toEqual([1, 1, 'ok']);
      expect(getCampaignHostRegistry().liveEntryFor(id)).not.toBeNull();
    });
  });

  /** The control: it holds without the fix too. */
  describe('a campaign that has its log', () => {
    beforeEach(() => hostThenUpgrade(false));
    it('A3 from its own log when it has one: no backup, no entry, no digest changes', async () => {
      const host = await connectPage();
      const player = await connect(guest, 'guest');
      await guestSpends(host, player);
      await p().saveCampaign();
      await quiet();
      await restart();
      const before = stored();
      await connectPage();
      expect(stored()).toEqual(before);
      expect(now()).toMatchObject({
        page: START - 41_000,
        row: START - 41_000,
        host: START - 41_000,
      });
    });
  });

  describe('stays closed', () => {
    beforeEach(() => hostThenUpgrade(true));
    it.each([true, false])(
      'B1 with an order in a log without a marker (the save has it: %s)',
      async (carried) => {
        await hostedUnmarked(SPEND);
        const saved = row();
        if (carried)
          expect(
            saveCampaign(
              {
                ...saved,
                body: {
                  ...saved.body,
                  finances: {
                    ...saved.body.finances,
                    balance: saved.body.finances.balance - 1_000,
                  },
                },
              },
              saved.version,
            ).kind,
          ).toBe('ok');
        await restart();
        await staysClosed(/missing earlier orders/);
      },
    );
    it('B2 an order before a later snapshot is still an order', async () => {
      await hostedUnmarked(SPEND);
      const { campaignSnapshotCommand } =
        await import('@/lib/campaign/authority/campaignSourceGenesis');
      const next = campaignSnapshotCommand({
        envelope: row(),
        purpose: 'checkpoint',
        sequence: 2,
        occurredAt: new Date().toISOString(),
      });
      if (next.kind !== 'ready') throw new Error(next.kind);
      expect(
        (
          await (
            selectCampaignEventStore().store as JournalCampaignEventStore
          ).appendCommandBatch(id, next as never)
        ).kind,
      ).toBe('committed');
      await staysClosed(/missing earlier orders/);
    });
    it.each([
      ['not JSON', '{'],
      ['blocked', { state: 'blocked' }],
      ['halfway', { state: 'shadowing' }],
      ['of a log that is gone', { state: 'journal' }],
    ])('B3 with a marker that is %s', async (_name, payload) => {
      db()
        .prepare(
          'INSERT INTO campaign_authority_migration (campaign_id, payload) VALUES (?, ?)',
        )
        .run(
          id,
          typeof payload === 'string'
            ? payload
            : JSON.stringify({ campaignId: id, ...payload }),
        );
      await staysClosed(/history/, false);
      expect((await route(`/api/campaigns/${id}`)).status).toBe(200);
    });
    it('B4 with a log without a marker that was changed after it was saved', async () => {
      await hostedUnmarked();
      db().exec('DROP TRIGGER event_journal_events_no_update');
      db()
        .prepare(
          "UPDATE event_journal_events SET payload_json = replace(payload_json, '5000000', '5000001') WHERE stream_id = ?",
        )
        .run(id);
      await staysClosed(/history is damaged/);
    });
    it('B7 with a save that cannot be read and no log: its host would start from the money of the first day', async () => {
      db().prepare("UPDATE campaigns SET payload = '{' WHERE id = ?").run(id);
      await staysClosed(/saved campaign is damaged/, false);
    });
    it('B6 with a damaged marker, for a new session too', async () => {
      db()
        .prepare(
          'INSERT INTO campaign_authority_migration (campaign_id, payload) VALUES (?, ?)',
        )
        .run(id, JSON.stringify({ campaignId: id, state: 'blocked' }));
      const before = stored();
      const opening = getCampaignHostRegistry().register('match-new', {
        campaignId: id,
        hostPlayerId: gm.playerId,
        roomCode: 'DEF567',
        state: authoritativeStateFromSerializedCampaign(row()),
      });
      await expect(opening).rejects.toBeInstanceOf(CampaignNotOpenedError);
      expect(stored()).toEqual(before);
    });
    it('B5 with a unit in two forces', async () => {
      const saved = row();
      const [root, force] = saved.body.forces[0]!;
      const twice: typeof saved.body.forces = [
        [root, { ...force, unitIds: ['u-1'] }],
        [
          'second',
          {
            ...force,
            id: 'second',
            parentForceId: root,
            unitIds: ['u-1'],
            subForceIds: [],
          },
        ],
      ];
      expect(
        saveCampaign(
          { ...saved, body: { ...saved.body, forces: twice } },
          saved.version,
        ).kind,
      ).toBe('ok');
      await restart();
      await staysClosed(/two of your forces/);
    });
  });

  describe('a read or write that fails is not an answer', () => {
    beforeEach(() => hostThenUpgrade(true));
    // Every kind of read of the log, one at a time, on a campaign without a marker and on one that has its log.
    const reads: [string, RegExp][] = [
      ['whether there is one', /SELECT 1 AS ok\s+FROM event_journal_events/],
      ['its head', /FROM event_journal_stream_heads/],
      ['its entries', /(?<!ok\s+)FROM event_journal_events/],
      ['what its entries came from', /JOIN event_journal_causations/],
    ];
    it.each(
      reads.flatMap(([what, sql]) =>
        (what === 'whether there is one' ? [false] : [false, true]).map(
          (logged) => [what, logged, sql] as const,
        ),
      ),
    )(
      'C1 of the log cannot be read %s (it has a marker: %s): nothing is written, it is no refusal, and the next try works',
      async (_what, logged, pattern) => {
        if (logged) {
          await connectPage();
          await restart();
        } else await hostedUnmarked();
        const before = stored();
        const real = db().prepare.bind(db());
        let broke = 0;
        const broken = jest.spyOn(db(), 'prepare').mockImplementation(((
          sql: string,
        ) => {
          if (pattern.test(sql)) {
            broke += 1;
            throw new Error('disk I/O error');
          }
          return real(sql);
        }) as never);
        const failed: unknown = await connect(gm, 'host').then(
          refusals,
          (error: Error) => error,
        );
        broken.mockRestore();
        expect(broke).toBeGreaterThan(0);
        expect(failed).toHaveProperty('message');
        expect(failed).not.toBeInstanceOf(CampaignNotOpenedError);
        expect(stored()).toEqual(before);
        await connectPage();
        expect(now()).toMatchObject({
          row: START - 40_000,
          host: START - 40_000,
        });
      },
    );
    it('C2 the backup cannot be written: the same', async () => {
      const before = stored();
      writeFileSync(backupDir(), 'in the way');
      const failed = await connect(gm, 'host').then(
        refusals,
        (error: Error) => error,
      );
      // Not `instanceof Error`: a file error comes from Node's own realm.
      expect(failed).toHaveProperty('message');
      expect(failed).not.toBeInstanceOf(CampaignNotOpenedError);
      rmSync(backupDir());
      expect(stored()).toEqual(before);
      await connectPage();
      expect([marker(), backups().length, now().host]).toEqual([
        'ok',
        1,
        START - 40_000,
      ]);
    });
  });

  describe('around a session that stays closed', () => {
    // The API and socket runtime load independent copies of the error
    // classes but use the same registry, whichever ran first.
    function consumers(separate: boolean) {
      const registry = getCampaignHostRegistry();
      if (!separate) return { shareCountedBattles, bindCampaignSyncConnection };
      let share!: typeof shareCountedBattles;
      let bind!: typeof bindCampaignSyncConnection;
      jest.isolateModules(() => {
        const other = jest.requireActual<
          typeof import('@/lib/multiplayer/server/CampaignHostRegistry')
        >('@/lib/multiplayer/server/CampaignHostRegistry');
        expect(other.getCampaignHostRegistry()).toBe(registry);
        share = jest.requireActual<
          typeof import('@/lib/campaign/battle/countedBattles')
        >('@/lib/campaign/battle/countedBattles').shareCountedBattles;
        bind = jest.requireActual<
          typeof import('@/lib/multiplayer/server/bindCampaignSyncConnection')
        >(
          '@/lib/multiplayer/server/bindCampaignSyncConnection',
        ).bindCampaignSyncConnection;
      });
      return { shareCountedBattles: share, bindCampaignSyncConnection: bind };
    }

    beforeEach(async () => {
      await hostThenUpgrade(true);
      await hostedUnmarked(SPEND);
    });
    it('D1 it can be ended, and ending it does not drop the orders', async () => {
      const before = stored();
      expect(await getCampaignHostRegistry().endSession(MATCH)).toBe('ended');
      const added = await route(`/api/campaigns/${id}/shared-log`, {
        method: 'POST',
        body: '{"action":"add"}',
      });
      expect([added.status, await added.json()]).toEqual([
        200,
        { backup: null },
      ]);
      expect(stored()).toEqual(before);
      await order();
    });
    it.each([false, true])(
      'D2 a refusal allows a save that counts a battle and other failures propagate (separate runtime %s)',
      async (separate) => {
        const { shareCountedBattles: share } = consumers(separate);
        const { body } = row();
        const battle = { matchId: 'battle-1' };
        const next = {
          ...row(),
          body: {
            ...body,
            processedBattleIds: ['battle-1'],
            recentlyAppliedOutcomes: [battle],
          },
        };
        const { newlyCountedBattles } =
          await import('@/lib/campaign/battle/battleCorrection');
        expect(newlyCountedBattles(body, next.body as never)).toEqual([
          'battle-1',
        ]);
        await expect(
          share(getCampaignHostRegistry(), body, next as never),
        ).resolves.toBeUndefined();
        const failing = {
          get: () => null,
          releaseUnattended: () => undefined,
          getOrCreate: () => Promise.reject(new Error('disk')),
        };
        await expect(
          share(failing as never, body, next as never),
        ).rejects.toThrow('disk');
      },
    );
    it.each([false, true])(
      'D3 the page tells the host why and does not try again (separate runtime %s)',
      async (separate) => {
        const { bindCampaignSyncConnection: bind } = consumers(separate);
        jest.useFakeTimers({
          doNotFake: ['Date', 'queueMicrotask', 'nextTick', 'setImmediate'],
        });
        let opened = 0;
        class Wire {
          readyState = 0;
          onopen: ((e: unknown) => void) | null = null;
          onmessage: ((e: { data: unknown }) => void) | null = null;
          onerror = null;
          onclose: ((e: unknown) => void) | null = null;
          private readonly server = new MockWireSocket();
          constructor() {
            opened += 1;
            this.server.send = (data: string) => this.onmessage?.({ data });
            this.server.close = () => this.close();
            setTimeout(() => {
              this.readyState = 1;
              this.onopen?.({});
              void bind({
                socket: this.server,
                matchId: MATCH,
                verifiedPlayerId: gm.playerId,
                logger: quietLogger,
                grantChannel: null,
                membership: createCampaignSessionMembershipPort(),
              });
            }, 1);
          }
          send(data: string) {
            this.server.inbound(JSON.parse(data));
          }
          close() {
            if (this.readyState === 3) return;
            this.readyState = 3;
            this.onclose?.({});
          }
        }
        const original = Object.getOwnPropertyDescriptor(
          globalThis,
          'WebSocket',
        );
        stops.push(() => {
          if (original)
            Object.defineProperty(globalThis, 'WebSocket', original);
          else Reflect.deleteProperty(globalThis, 'WebSocket');
        });
        Object.defineProperty(globalThis, 'WebSocket', {
          configurable: true,
          writable: true,
          value: Wire,
        });
        const page = render(
          createElement(CampaignCoopRouteSurfaceConnected, {
            campaign: live(),
            routeId: 'dashboard' as never,
            dashboardMount: true,
          }),
        );
        await act(async () => {
          await jest.advanceTimersByTimeAsync(10);
          await quiet();
        });
        expect(
          screen.getByText(/missing earlier orders/).getAttribute('role'),
        ).toBe('status');
        await act(async () => {
          await jest.advanceTimersByTimeAsync(2 * QUIET_WINDOW_MS);
        });
        expect(opened).toBe(1);
        expect(p().dirty).toBe(false);
        page.rerender(
          createElement(CampaignCoopRouteSurfaceConnected, {
            campaign: { ...live(), id: 'another', coopSession: undefined },
            routeId: 'dashboard' as never,
          }),
        );
        expect(screen.queryByText(/missing earlier orders/)).toBeNull();
      },
    );
  });
});
