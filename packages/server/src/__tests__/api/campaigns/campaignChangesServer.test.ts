/**
 * A window's wait for campaign changes, on the real listener: it is no work
 * the server has to finish, so it holds up neither a stop nor the battles
 * recovered in the background. Commands still do.
 *
 * @jest-environment node
 */
import type { NextApiHandler } from 'next';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

import { apiResolver } from 'next/dist/server/api-utils/node/api-resolver';

import type { IRequestUrl } from '@/lib/server/multiplayerHttpServer';

import * as sameHostGuard from '@/lib/api/sameHostGuard';
import {
  _dropMatchHostRegistrySlot,
  matchHostRegistrySlot,
} from '@/lib/multiplayer/server/matchHostRegistrySlot';
import { createApiRequestHandler } from '@/lib/server/apiRequestHandler';
import * as putOffBattles from '@/lib/server/putOffBattles';
import * as changes from '@/pages/api/campaigns/[id]/changes';

import {
  id,
  next,
  requestItem,
  seed,
  useDeliveryDatabase,
} from './campaignDeliveryFixture';

const { startMultiplayerHttpServer } = jest.requireActual(
  '../../../lib/server/multiplayerHttpServer.js',
);

type Handle = (
  req: IncomingMessage,
  res: ServerResponse,
  url: IRequestUrl,
) => Promise<void>;

/** How each server hands the route its request: `startApiServer` and Next. */
const adapters: Record<string, Handle> = {
  'the API server': createApiRequestHandler({
    headers: [],
    routes: [['/api/campaigns/[id]/changes', changes]],
  }),
  Next: (req, res, { query }) =>
    apiResolver(
      req,
      res,
      { ...query, id },
      changes satisfies { default: NextApiHandler },
      {
        previewModeId: '',
        previewModeEncryptionKey: '',
        previewModeSigningKey: '',
        dev: false,
      },
      true,
    ),
};

const steps: string[] = [];
const servers: Server[] = [];
const commands: ServerResponse[] = [];
let handle: Handle;
/** Runs before the route, as recovery and reading the body do. */
let before: () => Promise<void> | undefined;
let recovered: jest.Mock;
let leave: () => void;
let left: Promise<void>;

/** Start a server. `stop` reaches this one alone, a signal all of them. */
async function start() {
  const known = process.listeners('SIGTERM');
  const server: Server = await startMultiplayerHttpServer({
    hostname: '127.0.0.1',
    port: 0,
    packaged: false,
    loadSameHostGuard: () => sameHostGuard,
    loadServerRuntime: () => ({
      getSQLiteService: () => ({ initialize: () => undefined }),
      clearStaleE2EFaultSentinels: () => 0,
      bootstrapMultiplayerServer: async () => ({}),
      createCampaignSessionMembershipPort: () => ({}),
      finishHostedWork: async () => void steps.push('hosted work'),
      recoverPutOffBattle: recovered,
      finishPutOffBattles: async () => undefined,
    }),
    loadSoloStart: () => ({
      startWithoutMatchServer: async () => putOffBattles.battlesPutOff().length,
      attachLateHomeDoor: () => undefined,
      ...putOffBattles,
    }),
    handleRequest: async (
      req: IncomingMessage,
      res: ServerResponse,
      url: IRequestUrl,
    ) => {
      if (url.pathname === '/command') {
        commands.push(res);
        return;
      }
      await before();
      await handle(req, res, url);
    },
  });
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as { port: number };
  const [stop] = process
    .listeners('SIGTERM')
    .filter((listener) => !known.includes(listener));
  return {
    stop: () => stop('SIGTERM'),
    get: (path: string, signal?: AbortSignal) =>
      fetch(`http://127.0.0.1:${port}${path}`, { signal }),
  };
}

type Started = Awaited<ReturnType<typeof start>>;

const waitersOf = () =>
  (globalThis as unknown as Record<symbol, Map<string, Set<unknown>>>)[
    Symbol.for('mekstation.campaign.saveNotices')
  ].get(id)?.size ?? 0;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(holds: () => boolean, ms = 3000): Promise<void> {
  const end = performance.now() + ms;
  while (!holds() && performance.now() < end) await pause(5);
  expect(holds()).toBe(true);
}

/** Open a window's wait and return once it does nothing but wait. */
async function openWait(
  { get }: Started,
  instanceId: string,
  signal?: AbortSignal,
) {
  const before = waitersOf();
  const answer = get(
    `/api/campaigns/${id}/changes?instance=${instanceId}&after=1`,
    signal,
  );
  answer.catch(() => undefined);
  await until(() => waitersOf() > before);
  await pause(20);
  return { answer };
}

async function openCommand({ get }: Started) {
  const answer = get('/command').then((res) => res.text());
  await until(() => commands.length > 0);
  return { answer, finish: () => commands[0].end('saved') };
}

useDeliveryDatabase();

beforeEach(() => {
  steps.length = commands.length = 0;
  handle = adapters['the API server'];
  before = () => undefined;
  recovered = jest.fn(async (matchId: string) => {
    matchHostRegistrySlot().putOff.get(matchId)!.settled = true;
  });
  left = new Promise((resolve) => (leave = resolve));
  jest.spyOn(process, 'exit').mockImplementation((code) => {
    steps.push(`exit ${code}`);
    leave();
    return undefined as never;
  });
  for (const method of ['log', 'warn'] as const)
    jest.spyOn(console, method).mockImplementation(() => undefined);
});

afterEach(async () => {
  _dropMatchHostRegistrySlot();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

describe.each(Object.keys(adapters))('behind %s', (name) => {
  beforeEach(() => {
    handle = adapters[name];
  });

  it.each(['SIGTERM', 'stop'])(
    'on %s sends waiting windows away and finishes hosted work',
    async (order) => {
      const { instanceId } = await seed();
      const server = await start();
      const waits = [
        await openWait(server, instanceId),
        await openWait(server, instanceId),
      ];
      if (order === 'stop') process.emit('message', 'stop', undefined);
      else process.emit('SIGTERM');
      for (const { answer } of waits) {
        const res = await answer;
        // What the server answers everybody who asks from now on.
        expect(res.status).toBe(503);
        expect(res.headers.get('connection')).toBe('close');
      }
      await left;
      expect(steps).toEqual(['hosted work', 'exit 0']);
      expect(waitersOf()).toBe(0);
    },
    // Less than the five seconds after which a stop gives up.
    4000,
  );
});

it('sends away a wait that begins while the server stops', async () => {
  const { instanceId } = await seed();
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  const reached = new Promise<void>((resolve) => {
    before = () => {
      resolve();
      return held;
    };
  });
  const { get, stop } = await start();
  const wait = get(
    `/api/campaigns/${id}/changes?instance=${instanceId}&after=1`,
  );
  await reached;
  stop();
  await pause(20);
  expect(steps).toEqual([]);
  go();
  expect((await wait).status).toBe(503);
  await left;
  expect(steps).toEqual(['hosted work', 'exit 0']);
}, 4000);

it('still finishes a command before it leaves', async () => {
  const { instanceId } = await seed();
  const server = await start();
  const wait = await openWait(server, instanceId);
  const command = await openCommand(server);
  server.stop();
  expect((await wait.answer).status).toBe(503);
  await pause(50);
  expect(steps).toEqual([]);
  command.finish();
  expect(await command.answer).toBe('saved');
  await left;
  expect(steps).toEqual(['hosted work', 'exit 0']);
}, 4000);

it('stops the waits of one server and leaves those of another', async () => {
  const record = await seed();
  const [stopped, other] = [await start(), await start()];
  const gone = await openWait(stopped, record.instanceId);
  const stays = await openWait(other, record.instanceId);
  stopped.stop();
  expect((await gone.answer).status).toBe(503);
  await left;
  expect(waitersOf()).toBe(1);
  // One that begins after the stop is not sent away either.
  const later = await openWait(other, record.instanceId);
  expect((await requestItem(next(record))).statusCode).toBe(200);
  for (const { answer } of [stays, later])
    expect(await (await answer).json()).toMatchObject({ version: 2 });
}, 4000);

describe('battles recovered in the background', () => {
  beforeEach(() => {
    matchHostRegistrySlot().putOff = new Map([
      ['battle', { names: ['battle'] }],
    ]);
  });

  it('do not wait for a window that only waits itself', async () => {
    const { instanceId } = await seed();
    const server = await start();
    const { answer } = await openWait(server, instanceId);
    await until(() => recovered.mock.calls.length > 0);
    expect(waitersOf()).toBe(1);
    server.stop();
    expect((await answer).status).toBe(503);
    await left;
  });

  it('wait for a command, also once a waiting window has disconnected', async () => {
    const { instanceId } = await seed();
    const server = await start();
    const command = await openCommand(server);
    const window = new AbortController();
    await openWait(server, instanceId, window.signal);
    window.abort();
    await until(() => waitersOf() === 0);
    await openWait(server, instanceId);
    // Longer than the pause after which the server counts as quiet.
    await pause(700);
    expect(recovered).not.toHaveBeenCalled();
    command.finish();
    await command.answer;
    await until(() => recovered.mock.calls.length > 0);
  });
});
