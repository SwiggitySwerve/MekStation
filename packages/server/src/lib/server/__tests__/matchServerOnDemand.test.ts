/**
 * When the shared server loads the match server: the real listener, credential
 * check and stand-in door; only the match server itself is replaced.
 *
 * @jest-environment node
 */
import type { Server } from 'node:http';
import type { Socket } from 'node:net';

import { WebSocket } from 'ws';

import * as sameHostGuard from '@/lib/api/sameHostGuard';
import { issuePlayerToken } from '@/lib/multiplayer/client/issuePlayerToken';
import {
  _dropMatchHostRegistrySlot,
  matchHostRegistrySlot,
} from '@/lib/multiplayer/server/matchHostRegistrySlot';
import {
  credentialProtocols,
  WS_SIGN_IN_REFUSED,
} from '@/lib/multiplayer/socketCredentialProtocol';
import { generateKeyPair } from '@/services/vault/IdentityService';
import { encodeTokenForWire } from '@/types/multiplayer/Player';

import {
  getHomeDoor,
  setHomeDoor,
  noteTurnedOff,
  watchTurnedOff,
  type IHomeDoor,
} from '../homeDoorRegistry';
import { attachLateHomeDoor } from '../lateHomeDoor';
import * as putOffBattles from '../putOffBattles';

const { startMultiplayerHttpServer } = jest.requireActual(
  '../multiplayerHttpServer.js',
);

const open = jest.fn(async () => ({ ok: true }) as const);
const realDoor = {
  decide: jest.fn(),
  addresses: () => [],
  status: () => ({ open: false, closedBecause: 'real' }),
  open,
  share: async () => ({ ok: true }),
  unshare: async () => undefined,
  close: async () => undefined,
} as IHomeDoor;

let steps: string[] = [];
let server: Server | undefined;
let wire: string;
/** Whether the bound socket stays open. */
let stay = false;
/** What the match server does with a bound socket. */
let greet: (socket: WebSocket) => void;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
async function called(mock: jest.Mock | jest.SpyInstance): Promise<void> {
  for (let i = 0; i < 400 && !mock.mock.calls.length; i += 1) await tick();
  expect(mock).toHaveBeenCalled();
}
const answer = jest.fn((res: { end(body: string): void }) => res.end('app'));
const load = jest.fn();
const startWithoutMatchServer = jest.fn();
const finishHostedWork = jest.fn(async () => undefined);

/** What recovering each battle waits for; one that is not named waits for nothing. */
const holds = new Map<string, Promise<void>>();
const recoverHeld = async (matchId: string) => {
  const battle = matchHostRegistrySlot().putOff.get(matchId);
  await (battle && holds.get(matchId));
  if (battle) battle.settled = true;
};
const recoverPutOffBattle = jest.fn(recoverHeld);
const finishPutOffBattles = jest.fn(async () => undefined);

function putOff(...matchIds: string[]): void {
  matchHostRegistrySlot().putOff = new Map(
    matchIds.map((matchId) => [matchId, { names: [matchId] }]),
  );
}

function matchServer() {
  const bind = async ({ socket }: { socket: WebSocket }) => {
    steps.push('bind');
    greet(socket);
    if (!stay) socket.close();
    return { connectionKey: 'k' };
  };
  return {
    getSQLiteService: () => ({ initialize: () => undefined }),
    clearStaleE2EFaultSentinels: () => 0,
    bootstrapMultiplayerServer: async () => {
      steps.push('recovering');
      await new Promise((resolve) => setTimeout(resolve, 50));
      steps.push('recovered');
      return {};
    },
    bindMultiplayerSocketConnection: bind,
    bindCampaignSyncConnection: bind,
    createCampaignSessionMembershipPort: () => ({}),
    attachHomeDoor: () => setHomeDoor(realDoor),
    finishHostedWork,
    recoverPutOffBattle,
    finishPutOffBattles,
  };
}

async function start(atRoute?: (request: object) => void): Promise<number> {
  const started: Server = await startMultiplayerHttpServer({
    hostname: '127.0.0.1',
    port: 0,
    packaged: false,
    loadSameHostGuard: () => sameHostGuard,
    loadServerRuntime: load,
    loadSoloStart: () => ({
      startWithoutMatchServer,
      attachLateHomeDoor,
      watchTurnedOff,
      ...putOffBattles,
    }),
    handleRequest: async (req: object, res: { end(body: string): void }) => {
      atRoute?.(req);
      answer(res);
    },
  });
  server = started;
  await new Promise((resolve) => started.once('listening', resolve));
  return (started.address() as { port: number }).port;
}

/** What the socket gets: its frames, or the code or status that refused it. */
function join(port: number, credential = wire, more = ''): Promise<string> {
  return new Promise((resolve) => {
    const got: string[] = [];
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/api/multiplayer/socket?matchId=m${more}`,
      credentialProtocols(credential),
    );
    ws.on('message', (data) => got.push(String(data)));
    ws.on('close', (code) => resolve(got.join() || String(code)));
    ws.on('unexpected-response', (_req, res) => {
      resolve(String(res.statusCode));
      ws.terminate();
    });
    ws.on('error', () => undefined);
  });
}

beforeAll(async () => {
  const keys = await generateKeyPair();
  const token = await issuePlayerToken({
    publicKey: Buffer.from(keys.publicKey).toString('base64'),
    privateKey: Buffer.from(keys.privateKey).toString('base64'),
  } as Parameters<typeof issuePlayerToken>[0]);
  wire = encodeTokenForWire(token);
});

beforeEach(() => {
  steps = [];
  stay = false;
  greet = (socket) => socket.send('bound');
  answer.mockClear();
  finishHostedWork.mockClear();
  recoverPutOffBattle.mockReset().mockImplementation(recoverHeld);
  finishPutOffBattles.mockClear();
  holds.clear();
  load.mockReset().mockImplementation(matchServer);
  startWithoutMatchServer.mockReset().mockResolvedValue(true);
  open.mockClear();
  for (const method of ['log', 'warn', 'error'] as const)
    jest.spyOn(console, method).mockImplementation(() => undefined);
});

afterEach(async () => {
  setHomeDoor(undefined);
  _dropMatchHostRegistrySlot();
  await new Promise((resolve) => server?.close(resolve));
});

it('starts and serves without the match server', async () => {
  const port = await start();
  expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('app');
  expect(load).not.toHaveBeenCalled();
});

it.each<[string, () => void]>([
  [
    'a shared game waits',
    () => startWithoutMatchServer.mockResolvedValue(false),
  ],
  [
    'the database cannot be read',
    () => startWithoutMatchServer.mockRejectedValue(new Error('locked')),
  ],
])('loads and recovers before it listens when %s', async (_name, arrange) => {
  arrange();
  await start();
  expect(steps).toEqual(['recovering', 'recovered']);
  expect(getHomeDoor()).toBe(realDoor);
});

it('loads nothing for a credential that is not good', async () => {
  const port = await start();
  const forged = Buffer.from(
    JSON.stringify({
      ...JSON.parse(Buffer.from(wire, 'base64').toString()),
      playerId: 'pid_somebody_else',
    }),
  ).toString('base64');
  expect(await join(port, forged)).toBe(String(WS_SIGN_IN_REFUSED));
  // A campaign's page sends its waiting orders as soon as it is connected.
  expect(await join(port, forged, '&channel=campaign')).toBe('401');
  expect(load).not.toHaveBeenCalled();
});

it('shares one load between first players, and serves them after recovery', async () => {
  const port = await start();
  expect(await Promise.all([join(port), join(port), join(port)])).toEqual([
    'bound',
    'bound',
    'bound',
  ]);
  expect(load).toHaveBeenCalledTimes(1);
  expect(steps).toEqual(['recovering', 'recovered', 'bind', 'bind', 'bind']);
});

it('tells the player when the load fails, and the next one tries again', async () => {
  load.mockImplementationOnce(() => {
    throw new Error('no memory');
  });
  const port = await start();
  expect(await join(port)).toContain('runtime-unavailable');
  expect(await join(port)).toBe('bound');
  expect(load).toHaveBeenCalledTimes(2);
});

it.each([
  ['SIGTERM', 1],
  ['SIGINT', 1],
  // The desktop app's, which asks the player how long to wait.
  ['stop', 0],
])(
  'on %s answers and saves what was begun, then sends players away and exits 0 (%i time limits)',
  async (signal, limits) => {
    const timers = jest.spyOn(global, 'setTimeout');
    const exit = jest
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);
    let finishRequest = () => {};
    let finishOrder = () => {};
    answer.mockImplementationOnce((res) => {
      finishRequest = () => res.end('saved');
    });
    finishHostedWork.mockImplementationOnce(
      () => new Promise((resolve) => (finishOrder = () => resolve(undefined))),
    );
    stay = true;
    const port = await start();
    const player = new WebSocket(
      `ws://127.0.0.1:${port}/api/multiplayer/socket?matchId=m`,
      credentialProtocols(wire),
    );
    const left = new Promise<number>((resolve) => player.on('close', resolve));
    await new Promise((resolve) => player.once('message', resolve));
    const request = fetch(`http://127.0.0.1:${port}/`);
    await called(answer);

    timers.mockClear();
    if (signal === 'stop') process.emit('message', 'stop', undefined);
    else process.emit(signal as NodeJS.Signals);
    // The app asks too when a terminal stops both at once.
    process.emit('message', 'stop', undefined);
    expect(timers.mock.calls.filter(([, ms]) => ms === 5000)).toHaveLength(
      limits,
    );
    timers.mockRestore();
    await tick();
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
    expect(finishHostedWork).not.toHaveBeenCalled();
    finishRequest();
    expect(await (await request).text()).toBe('saved');
    await called(finishHostedWork);
    expect(player.readyState).toBe(WebSocket.OPEN);
    expect(exit).not.toHaveBeenCalled();

    finishOrder();
    // Service Restart: the client connects again.
    expect(await left).toBe(1012);
    await called(exit);
    expect(exit.mock.calls).toEqual([[0]]);
  },
);

describe('running battles the start put off', () => {
  const get = async (port: number, path: string, method = 'GET') =>
    (await fetch(`http://127.0.0.1:${port}${path}`, { method })).text();
  const battle = '/api/multiplayer/matches/';

  it.each(['home-door', 'home-door-designs'])(
    'remembers a Turn Off during recovery before a %s opening reaches the route',
    async (route) => {
      let finish = () => {};
      holds.set('a', new Promise((resolve) => (finish = resolve)));
      putOff('a', 'b');
      const cancelled: boolean[] = [];
      const port = await start((request) => {
        cancelled.push(watchTurnedOff(request)());
      });
      const path = '/api/multiplayer/' + route;
      const request = get(port, path, 'POST');
      await called(recoverPutOffBattle);
      // Hold the request at the entry while Turn Off reaches the door.
      noteTurnedOff();
      finish();
      await request;
      await get(port, path, 'POST');
      expect(cancelled).toEqual([true, false]);
    },
  );

  it('recovers them by itself once nobody asks for anything', async () => {
    putOff('a', 'b');
    const port = await start();
    expect(await get(port, '/')).toBe('app');
    expect(load).not.toHaveBeenCalled();
    await called(finishPutOffBattles);
    expect(recoverPutOffBattle.mock.calls).toEqual([['a'], ['b']]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('lets a slow one hold up nobody but those who ask for it', async () => {
    let finish = () => {};
    holds.set('m', new Promise((resolve) => (finish = resolve)));
    putOff('m', 'quick');
    const port = await start();
    const waiting: string[] = [];
    const wait = async (name: string, reply: Promise<string>) => {
      waiting.push(name);
      const got = await reply;
      waiting.splice(waiting.indexOf(name), 1);
      return got;
    };
    const slow = [
      wait('open', get(port, `${battle}m`)),
      wait('join', join(port)),
      // What is not known to be safe waits for every battle.
      wait('create', get(port, '/api/multiplayer/matches', 'POST')),
    ];
    await called(recoverPutOffBattle);

    expect(await get(port, '/')).toBe('app');
    expect(await get(port, '/api/campaigns')).toBe('app');
    expect(await get(port, `${battle}quick`)).toBe('app');
    expect(waiting).toEqual(['open', 'join', 'create']);
    finish();
    expect(await Promise.all(slow)).toEqual(['app', 'bound', 'app']);
  });

  it.each([
    ['that somebody waits for', true],
    ['recovered by itself', false],
  ])('answers a page between two battles %s', async (_name, waits) => {
    const order: string[] = [];
    recoverPutOffBattle.mockImplementation(async (matchId: string) => {
      // As a real one, it holds up everything else.
      const end = performance.now() + 20;
      while (performance.now() < end);
      order.push(matchId);
      matchHostRegistrySlot().putOff.get(matchId)!.settled = true;
    });
    putOff('a', 'b', 'c', 'd', 'e', 'f');
    const port = await start();
    const create = waits && get(port, '/api/multiplayer/matches', 'POST');
    await called(recoverPutOffBattle);
    await get(port, '/');
    order.push('page');
    await create;
    expect(order.indexOf('page')).toBeLessThan(3);
  });

  it('answers without them when the load fails, and the next one tries again', async () => {
    putOff('m');
    load.mockImplementationOnce(() => {
      throw new Error('no memory');
    });
    const port = await start();
    expect(await get(port, `${battle}m`)).toBe('app');
    expect(recoverPutOffBattle).not.toHaveBeenCalled();
    expect(await get(port, `${battle}m`)).toBe('app');
    expect(recoverPutOffBattle.mock.calls).toEqual([['m']]);
  });

  it('finishes them although it could not load the match server by itself', async () => {
    putOff('m', 'n');
    load.mockImplementationOnce(() => {
      throw new Error('no memory');
    });
    const port = await start();
    await called(load);
    // Longer than a pause: it must not try again until somebody asks.
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(load).toHaveBeenCalledTimes(1);
    expect(recoverPutOffBattle).not.toHaveBeenCalled();
    expect(await get(port, `${battle}m`)).toBe('app');
    await called(finishPutOffBattles);
    expect(recoverPutOffBattle.mock.calls).toEqual([['m'], ['n']]);
  });

  it('lets the one under way end before it stops, and begins no other', async () => {
    const exit = jest
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);
    exit.mockClear();
    let finish = () => {};
    holds.set('a', new Promise((resolve) => (finish = resolve)));
    putOff('a', 'b');
    await start();
    await called(recoverPutOffBattle);
    process.emit('SIGTERM');
    await tick();
    expect(finishHostedWork).not.toHaveBeenCalled();
    finish();
    await called(exit);
    expect(finishHostedWork).toHaveBeenCalledTimes(1);
    expect(recoverPutOffBattle.mock.calls).toEqual([['a']]);
  });
});

describe('compression', () => {
  const log = Array.from({ length: 20 }, (_, i) => `${i} `.repeat(12_000));

  /** Everything a client gets until it is closed, and the bytes that took. */
  async function receive(perMessageDeflate: boolean, order?: Buffer) {
    const port = await start();
    const player = new WebSocket(
      `ws://127.0.0.1:${port}/api/multiplayer/socket?matchId=m`,
      credentialProtocols(wire),
      { perMessageDeflate },
    );
    const got: string[] = [];
    let bytes = 0;
    player.on('message', (data) => {
      got.push(String(data));
      bytes = (player as unknown as { _socket: { bytesRead: number } })._socket
        .bytesRead;
    });
    const left = new Promise<number>((resolve) => player.on('close', resolve));
    if (order) player.on('open', () => player.send(order));
    return { got, code: await left, bytes: () => bytes };
  }

  it.each([
    ['offers', true],
    ['does not offer', false],
  ])(
    'sends all in order, and small, to a client that %s it',
    async (_, offered) => {
      greet = (socket) => {
        for (const part of log) {
          socket.send(part);
          socket.send('live');
        }
      };
      const { got, bytes } = await receive(offered);
      expect(got).toEqual(log.flatMap((part) => [part, 'live']));
      const size = log.join('').length;
      if (offered) expect(bytes()).toBeLessThan(size / 4);
      else expect(bytes()).toBeGreaterThan(size);
    },
  );

  it('refuses a small message that inflates past the limit', async () => {
    stay = true;
    const heard = jest.fn();
    greet = (socket) => socket.on('message', heard);
    const { code } = await receive(true, Buffer.alloc(64 * 1024 * 1024));
    expect(code).toBe(1009);
    expect(heard).not.toHaveBeenCalled();
  });

  it.each<[string, number, (socket: WebSocket) => void]>([
    ['a player', 1012, () => undefined],
    [
      'a player who is sent more while the parts are compressed',
      1012,
      (socket) => setImmediate(() => log.forEach((part) => socket.send(part))),
    ],
    ['one it was already closing', 1008, (socket) => socket.close(1008)],
  ])(
    'a restart sends %s what still waits, and then code %i',
    async (_, expected, then) => {
      const exit = jest
        .spyOn(process, 'exit')
        .mockImplementation(() => undefined as never);
      stay = true;
      greet = (socket) => {
        finishHostedWork.mockImplementationOnce(async () => {
          for (const part of log) socket.send(part);
          then(socket);
        });
        process.emit('SIGTERM');
      };
      const { got, code } = await receive(true);
      expect(code).toBe(expected);
      expect(got).toEqual(log);
      await called(exit);
    },
  );

  it('a restart during a recovery ends that, then sends what still waits', async () => {
    const exit = jest
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);
    stay = true;
    let early: number | undefined;
    let finish = () => {};
    holds.set('a', new Promise((resolve) => (finish = resolve)));
    putOff('a', 'b');
    greet = async (socket) => {
      await called(recoverPutOffBattle);
      process.emit('SIGTERM');
      await tick();
      early = finishHostedWork.mock.calls.length;
      for (const part of log) socket.send(part);
      finish();
    };
    const { got, code } = await receive(true);
    expect(code).toBe(1012);
    expect(got).toEqual(log);
    await called(exit);
    expect(early).toBe(0);
    expect(recoverPutOffBattle.mock.calls).toEqual([['a']]);
  });

  describe('a restart does not wait for ever', () => {
    let exit: jest.SpyInstance;
    let bound: WebSocket;
    let player: WebSocket;

    beforeEach(async () => {
      exit = jest
        .spyOn(process, 'exit')
        .mockImplementation(() => undefined as never);
      stay = true;
      const greeted = new Promise<void>((resolve) => {
        greet = (socket) => {
          bound = socket;
          resolve();
        };
      });
      player = new WebSocket(
        `ws://127.0.0.1:${await start()}/api/multiplayer/socket?matchId=m`,
        credentialProtocols(wire),
      );
      player.on('error', () => undefined);
      await Promise.all([
        greeted,
        new Promise((resolve) => player.once('open', resolve)),
      ]);
    });

    afterEach(() => player.terminate());

    it('for a player whose connection breaks while a part is compressed', async () => {
      const ping = bound.ping.bind(bound);
      bound.ping = (...args: unknown[]) => {
        ping(...(args as Parameters<typeof ping>));
        bound.terminate();
      };
      finishHostedWork.mockImplementationOnce(async () => {
        for (const part of log) bound.send(part);
      });
      process.emit('message', 'stop', undefined);
      await called(exit);
    });

    /** The client's connection, below what a WebSocket client would do. */
    const wireOf = (client: WebSocket) =>
      (client as unknown as { _socket: Socket })._socket;

    it('for a player it has already closed, who does not answer', async () => {
      wireOf(player).pause();
      bound.close(1008);
      await tick();
      process.emit('message', 'stop', undefined);
      // Long before the time limit.
      await called(exit);
    });

    it.each([
      ['stopped reading', false],
      ['ended their half and stopped reading', true],
    ])('for a player who %s', async (_, ends) => {
      wireOf(player).pause();
      const part = 'x'.repeat(1024 * 1024);
      for (let i = 0; i < 40; i += 1) bound.send(part, { compress: false });
      if (ends) wireOf(player).end();
      for (let i = 0; ends && bound.readyState === 1 && i < 400; i += 1)
        await tick();
      const timers = jest.spyOn(global, 'setTimeout');
      process.emit('message', 'stop', undefined);
      await called(finishHostedWork);
      await tick();
      expect(exit).not.toHaveBeenCalled();
      const limit = timers.mock.calls.find(([, ms]) => ms === 30_000);
      timers.mockRestore();
      expect(limit).toBeDefined();
      limit![0]();
      await called(exit);
    });
  });
});

describe('the home door before the match server is loaded', () => {
  const game = { address: '10.0.0.2', matchId: 'm', roomCode: 'ABC234' };

  it('answers and closes without loading it', async () => {
    await start();
    const door = getHomeDoor();
    expect(door?.status()).toEqual({ open: false });
    expect(Array.isArray(door?.addresses())).toBe(true);
    await door?.unshare('unit');
    await door?.close();
    expect(load).not.toHaveBeenCalled();
  });

  it('opens through the real door, which then answers for it', async () => {
    await start();
    const door = getHomeDoor();
    expect(await door?.open(game)).toEqual({ ok: true });
    expect(open).toHaveBeenCalledWith(game);
    expect(getHomeDoor()).toBe(realDoor);
    // A request that began before the load still holds the stand-in.
    expect(door?.status()).toMatchObject({ closedBecause: 'real' });
  });

  it('says so when the load fails, and can be opened later', async () => {
    load.mockImplementationOnce(() => {
      throw new Error('no memory');
    });
    await start();
    expect(await getHomeDoor()?.open(game)).toMatchObject({ ok: false });
    expect(await getHomeDoor()?.open(game)).toEqual({ ok: true });
  });
});
