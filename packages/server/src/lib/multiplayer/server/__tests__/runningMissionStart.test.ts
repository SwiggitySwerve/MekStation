/**
 * A server that starts while a co-op mission is being fought: a real campaign,
 * session, mission match and databases behind the real listener. Pages are
 * answered first, and nobody meets the campaign before its session is open: a
 * save would pass for one of a campaign nobody plays.
 *
 * @jest-environment node
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import type { AddressInfo } from 'node:net';

import { createMocks } from 'node-mocks-http';
import {
  createServer,
  request,
  type Server,
  type ServerResponse,
} from 'node:http';

import * as sameHostGuard from '@/lib/api/sameHostGuard';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { getSpectatableMatches } from '@/lib/multiplayer/server/joinableLobbies';
import * as customServerRuntime from '@/lib/server/customServerRuntime';
import { setHomeDoor } from '@/lib/server/homeDoorRegistry';
import * as soloStart from '@/lib/server/soloStart';
import campaignRoute from '@/pages/api/campaigns/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { logger } from '@/utils/logger';

import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '../CampaignHostRegistry';
import {
  _resetMatchHostRegistry,
  getMatchHostRegistry,
} from '../MatchHostRegistry';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';
import { createPersistedHost } from './matchHostPersistence.test-helpers';

const { startMultiplayerHttpServer } = jest.requireActual(
  '@/lib/server/multiplayerHttpServer',
);
const environment = { ...process.env };

let fixture: Awaited<ReturnType<typeof openRouteFixture>>;
let missionMatch: string;
let server: Server;
/** What each request found when it reached the app. */
let found: { url: string; live: boolean; hosted: boolean }[];
let recover: jest.SpyInstance;

/** What the campaign's own route answered, when `saves` is set. */
let saves: boolean;
let answers: { status: number; answer: string }[];

/** The campaign's stored record, sent back unchanged by a page of this build. */
async function save(res: ServerResponse): Promise<void> {
  const { campaignId } = fixture.entry;
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok') throw new Error(stored.kind);
  const mocks = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id: campaignId },
    headers: { host: '127.0.0.1:3639', ...lifecycleRulesRequestHeaders() },
  });
  mocks.req.body = {
    envelope: stored.record,
    baseVersion: stored.record.version,
  };
  await campaignRoute(mocks.req, mocks.res);
  const { reason = '', kind = '' } = mocks.res._getJSONData() as Record<
    string,
    string
  >;
  answers.push({
    status: mocks.res.statusCode,
    answer: `${kind} ${reason}`.trim(),
  });
  res.end();
}

/** Not `fetch`, which the fixture answers with the unit data. */
const ask = (path: string, method = 'GET') =>
  new Promise<void>((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    request({ host: '127.0.0.1', port, path, method }, (res) =>
      res.resume().on('end', resolve),
    )
      .on('error', reject)
      .end();
  });

/**
 * The next server on the same data. Without `putsOff` it recovers everything
 * before it listens, as every server did and `npm run dev` still does.
 */
async function begin({
  putsOff = true,
  loadServerRuntime = () => customServerRuntime,
} = {}): Promise<void> {
  // The last one died: closing its battle here would end it.
  const close = jest
    .spyOn(fixture.store, 'closeMatch')
    .mockResolvedValue(undefined);
  await getMatchHostRegistry().closeMatch(missionMatch);
  close.mockRestore();
  _resetCampaignHostRegistry();
  _resetMatchHostRegistry();
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  server = await startMultiplayerHttpServer({
    hostname: '127.0.0.1',
    port,
    packaged: false,
    loadSameHostGuard: () => sameHostGuard,
    loadServerRuntime,
    ...(putsOff && { loadSoloStart: () => soloStart }),
    handleRequest: async (req: { url: string }, res: ServerResponse) => {
      const { campaignId } = fixture.entry;
      found.push({
        url: req.url,
        live: getCampaignHostRegistry().liveEntryFor(campaignId) !== null,
        hosted: getMatchHostRegistry().get(missionMatch) !== null,
      });
      if (saves) await save(res);
      else res.end('app');
    },
  });
  if (!server.listening)
    await new Promise((resolve) => server.once('listening', resolve));
}

async function end(): Promise<void> {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  setHomeDoor(undefined);
}

beforeEach(async () => {
  for (const method of ['log', 'warn', 'error'] as const)
    jest.spyOn(console, method).mockImplementation(() => undefined);
  fixture = await openRouteFixture();
  const response = await post(fixture.request, fixture.host);
  missionMatch = MissionReplySchema.parse(response.body).matchId;
  process.env.MULTIPLAYER_STORE = 'durable';
  process.env.MULTIPLAYER_DB_PATH = fixture.matchPath;
  recover = jest.spyOn(ServerMatchHost, 'recover');
  found = [];
  answers = [];
  saves = false;
  // Time stands still, so the server never finds that nobody asks for anything.
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'hrtime'],
  });
});

afterEach(async () => {
  await end();
  jest.useRealTimers();
  await fixture.close();
  process.env = { ...environment };
  jest.restoreAllMocks();
});

it('answers pages first, and the campaign once its session is open', async () => {
  await begin();
  const { campaignId } = fixture.entry;
  await ask('/');
  await ask('/api/campaigns');
  await ask('/api/campaigns/another', 'PUT');
  await ask(`/api/campaigns/${campaignId}`, 'PUT');
  expect(found).toEqual([
    { url: '/', live: false, hosted: false },
    { url: '/api/campaigns', live: false, hosted: false },
    { url: '/api/campaigns/another', live: false, hosted: false },
    { url: `/api/campaigns/${campaignId}`, live: true, hosted: true },
  ]);
});

it('recovers the battle once for all who ask at the same time', async () => {
  await begin();
  const { matchId: session, campaignId } = fixture.entry;
  await Promise.all([
    ask(`/api/multiplayer/matches/${missionMatch}`),
    ask(`/api/multiplayer/matches/${session}/battles`),
    ask(`/api/matches/${missionMatch}/head`),
    ask(`/api/campaigns/${campaignId}/repair`, 'POST'),
    ask('/api/units/custom/unit', 'PUT'),
  ]);
  expect(found.map(({ live, hosted }) => live && hosted)).toEqual(
    Array(5).fill(true),
  );
  expect(recover).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  "opens no other session of the campaign before the battle's own (closed: %s)",
  async (closed) => {
    // Left by a version that let a campaign have two sessions open.
    const matchId = 'other-session';
    await fixture.store.createMatch({
      ...(await fixture.store.getMatchMeta(fixture.entry.matchId)),
      matchId,
      roomCode: 'QRS234',
    });
    if (closed) await fixture.store.closeMatch(matchId);
    await begin();
    await ask(`/api/multiplayer/matches/${matchId}/battles`);
    expect(found).toMatchObject([{ live: true, hosted: true }]);
  },
);

it('builds one host when the battle is opened during its recovery', async () => {
  await begin();
  const registry = getMatchHostRegistry();
  const [opened] = await Promise.all([
    registry.getOrCreate(missionMatch),
    registry.recoverPutOff(missionMatch),
    registry.getOrCreate(missionMatch),
  ]);
  expect(opened).not.toBeNull();
  expect(registry.get(missionMatch)).toBe(opened);
  expect(recover).toHaveBeenCalledTimes(1);
});

it('lists the same battles before and after recovery', async () => {
  const { store, host } = fixture;
  const { coopMission: _, ...mission } = await store.getMatchMeta(missionMatch);
  const plain = { ...mission, matchId: 'plain', layout: '1v1' as const };
  await store.createMatch(plain);
  const bootstrap = await buildMatchHostBootstrapFromMeta(plain);
  await createPersistedHost(() =>
    ServerMatchHost.create('plain', store, bootstrap),
  );
  await begin();
  const registry = getMatchHostRegistry();
  const list = () =>
    Promise.all(
      [host.playerId, 'a-stranger'].map((playerId) =>
        getSpectatableMatches(store, {
          playerId,
          isAttended: registry.isAttended,
        }),
      ),
    );
  const before = await list();
  expect(before.map((battles) => battles.length)).toEqual([1, 0]);
  expect(await registry.recoverPutOff('plain')).toEqual({
    recovered: 1,
    failed: 0,
  });
  expect(await list()).toEqual(before);
});

it('recovers and reports the battle by itself when nobody asks', async () => {
  await begin();
  const info = jest.spyOn(logger, 'info').mockImplementation(() => undefined);
  const reported = () =>
    info.mock.calls.some(([line]) =>
      String(line).includes('recovered 1 active match(es)'),
    );
  // Reading the databases takes real time.
  const end = process.hrtime.bigint() + BigInt(4e9);
  while (!reported() && process.hrtime.bigint() < end) {
    await jest.advanceTimersByTimeAsync(100);
    await new Promise((resolve) => setImmediate(resolve));
  }
  expect(reported()).toBe(true);
  expect(getMatchHostRegistry().get(missionMatch)).not.toBeNull();
  expect(recover).toHaveBeenCalledTimes(1);
});

it.each<[string, boolean, () => Parameters<typeof begin>[0]]>([
  ['recovers the battle', true, () => ({})],
  [
    'cannot load the match server',
    false,
    () => ({
      loadServerRuntime: () => {
        throw new Error('no memory');
      },
    }),
  ],
  [
    'cannot rebuild the battle',
    false,
    () => {
      recover.mockRejectedValue(new Error('no memory'));
      return {};
    },
  ],
])(
  'answers a save as a server that recovers before it listens, when it %s',
  async (_name, live, arrange) => {
    const options = arrange();
    saves = true;
    const { campaignId } = fixture.entry;
    for (const putsOff of [false, true]) {
      await begin({ ...options, putsOff });
      await ask(`/api/campaigns/${campaignId}`, 'PUT');
      if (!putsOff) await end();
    }
    expect(answers).toHaveLength(2);
    expect(answers[1]).toEqual(answers[0]);
    expect(found[1]).toEqual(found[0]);
    expect(found[0].live).toBe(live);
  },
);
