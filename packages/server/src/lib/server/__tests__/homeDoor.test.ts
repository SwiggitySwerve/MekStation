/**
 * The home door on real listeners. The address list is replaced so the door
 * binds 127.0.0.1; the running app never passes one.
 *
 * @jest-environment node
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import { sign, generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';

import {
  deviceChallenge,
  DEVICE_PICKUP_MS,
  DEVICE_REQUEST_MS,
  DEVICE_WAIT_MS,
  HOME_RECORD_FEATURE_HEADER,
  HOME_RECORD_FEATURE,
} from '@/lib/multiplayer/homeDoorDevices';
import { warmReconnectMeta } from '@/lib/multiplayer/server/__tests__/warmReconnectMatch.test-helpers';
import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { credentialProtocols } from '@/lib/multiplayer/socketCredentialProtocol';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { buildSlotId } from '@/types/multiplayer/Lobby';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

import { createHomeDoor, type IHomeDoor } from '../homeDoor';
import { awayGuests } from '../homeDoorDevices';

let mockGameOver: (() => void) | undefined;
jest.mock('../homeDoorGameOver', () => ({
  watchGameOver: (_matchId: string, onOver: () => void) => {
    mockGameOver = onOver;
    return () => undefined;
  },
}));

const LOOPBACK = {
  name: 'lo-test',
  address: '127.0.0.1',
  netmask: '255.0.0.0',
};
const BATTLE = { matchId: 'match-1', roomCode: 'ABC234' };
const BOARD = '/multiplayer/lobby/ABC234?game=match-1';

const sharedDesign = {
  unitId: 'a',
  version: 1,
  name: 'Archer',
  filename: 'Archer.mtf',
  text: 'chassis:Archer\n',
};

interface IReply {
  status: number;
  headers: IncomingMessage['headers'];
  body: string;
}

let door: IHomeDoor;
let served: string[];
let seenHeaders: IncomingMessage['headers'];
let accepted: string[];
const wss = new WebSocketServer({ noServer: true });

function makeDoor(resumeFile?: string, bound = LOOPBACK): IHomeDoor {
  served = [];
  accepted = [];
  return createHomeDoor({
    port: 0,
    listAddresses: () => [bound],
    resumeFile,
    handleRequest: async (req, res) => {
      served.push(`${req.method} ${req.url}`);
      seenHeaders = req.headers;
      res.end('app');
    },
    acceptSocket: (
      req: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      matchId: string,
    ) => {
      accepted.push(matchId);
      wss.handleUpgrade(req, socket, head, () => undefined);
    },
  });
}

async function open(
  campaignId?: string,
): Promise<{ port: number; code: string }> {
  const result = await door.open({
    address: LOOPBACK.address,
    ...BATTLE,
    campaignId,
  });
  if (!result.ok) throw new Error(result.error);
  const status = door.status();
  if (!status.open) throw new Error('not open');
  return status;
}

function send(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<IReply> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, method, path, headers, agent: false },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: text,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

const join = (port: number, code: string, name = 'Robin', cookie = '') =>
  send(
    port,
    'POST',
    '/door',
    {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    new URLSearchParams({ code, name }).toString(),
  );

async function session(
  port: number,
  code: string,
  name?: string,
  earlier?: string,
) {
  const reply = await join(port, code, name, earlier);
  expect(reply.status).toBe(303);
  const cookies = reply.headers['set-cookie'] ?? [];
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
}

async function identity(port: number, cookie: string) {
  const reply = await send(port, 'POST', '/api/door/identity', {
    Cookie: cookie,
  });
  expect(reply.status).toBe(200);
  return JSON.parse(reply.body) as {
    token: string;
    playerId: string;
    displayName: string;
    matchId: string;
  };
}

/** Open a socket through the door; the HTTP status when it is refused. */
function socket(
  port: number,
  path: string,
  cookie: string,
  token: string,
  headers: Record<string, string> = {},
): Promise<'open' | number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}${path}`,
      [...credentialProtocols(token)],
      { headers: { Cookie: cookie, ...headers } },
    );
    ws.on('open', () => resolve('open'));
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
    ws.on('error', () => resolve(0));
  });
}

beforeEach(() => {
  _resetDefaultMatchStore();
  door = makeDoor();
});
afterEach(async () => {
  await door.close();
});

describe('home door opening', () => {
  it('is closed until the host opens it', () => {
    expect(door.status()).toEqual({ open: false });
  });

  it('refuses an address that is not in its list', async () => {
    for (const address of ['0.0.0.0', '::', '10.1.2.3', '8.8.8.8']) {
      const result = await door.open({ address, ...BATTLE });
      expect(result.ok).toBe(false);
    }
    expect(door.status().open).toBe(false);
  });

  it('without an injected list never binds loopback', async () => {
    const real = createHomeDoor({
      port: 0,
      handleRequest: async () => undefined,
      acceptSocket: () => undefined,
    });
    const result = await real.open({ address: '127.0.0.1', ...BATTLE });
    expect(result.ok).toBe(false);
  });

  it('makes a new code of 8 unambiguous characters each time', async () => {
    const first = (await open()).code;
    expect(first).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(first).not.toContain(BATTLE.roomCode);
    await door.close();
    expect((await open()).code).not.toBe(first);
  });

  it('stops listening and drops its sockets when turned off', async () => {
    const { port, code } = await open();
    const cookie = await session(port, code);
    const { token } = await identity(port, cookie);
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/api/multiplayer/socket?matchId=match-1`,
      [...credentialProtocols(token)],
      { headers: { Cookie: cookie } },
    );
    await new Promise((resolve) => ws.on('open', resolve));
    const closed = new Promise((resolve) => ws.on('close', resolve));
    await door.close();
    await closed;
    await expect(send(port, 'GET', '/')).rejects.toThrow();
    const reopened = await open();
    const back = await send(reopened.port, 'GET', '/multiplayer/lobby/ABC234', {
      Cookie: cookie,
    });
    expect(back.status).toBe(303);
    expect(back.headers.location).toBe(BOARD);
    const board = await send(reopened.port, 'GET', BOARD, { Cookie: cookie });
    expect(board.status).toBe(200);
    expect(served).toEqual(['GET ' + BOARD]);
  });
});

describe('Resume Battle', () => {
  let dir: string;
  let file: string;
  const resume = () => door.open({ ...BATTLE, resume: true });

  beforeEach(() => {
    dir = mkdtempSync(joinPath(tmpdir(), 'resume-door-'));
    file = joinPath(dir, 'last-home-battle.json');
    door = makeDoor(file);
  });
  afterEach(async () => {
    await door.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('only the previously open battle can resume, and Turn Off forgets it', async () => {
    expect((await resume()).ok).toBe(false);
    const { code } = await open();
    // Keep exactly what would be left on disk after a crash.
    const saved = readFileSync(file, 'utf8');
    expect(saved).not.toContain(code);
    await door.close();
    writeFileSync(file, saved);
    door = makeDoor(file);
    expect(door.status().open).toBe(false);
    expect(
      (await door.open({ ...BATTLE, matchId: 'other', resume: true })).ok,
    ).toBe(false);
    expect((await resume()).ok).toBe(true);
    const first = door.status();
    expect(first).toMatchObject({
      open: true,
      matchId: BATTLE.matchId,
      address: LOOPBACK.address,
    });
    expect((await resume()).ok).toBe(true);
    expect(door.status()).toEqual(first);
    await door.close();
    door = makeDoor(file);
    expect((await resume()).ok).toBe(false);
    expect(door.status().open).toBe(false);
  });

  it.each([
    { name: 'vpn' },
    { netmask: '255.255.255.0' },
    { address: '127.0.0.2' },
  ])('never reopens on a changed network %o', async (change) => {
    await open();
    const saved = readFileSync(file, 'utf8');
    await door.close();
    writeFileSync(file, saved);
    door = makeDoor(file, { ...LOOPBACK, ...change });
    expect((await resume()).ok).toBe(false);
    expect(door.status().open).toBe(false);
  });

  it('removes the saved choice when it shuts itself after the game', async () => {
    await open();
    mockGameOver?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect((await resume()).ok).toBe(false);
  });
});

describe('home door without a session', () => {
  it('refuses a peer from outside the bound network', async () => {
    door = createHomeDoor({
      port: 0,
      // A network of one: any other loopback address is outside it.
      listAddresses: () => [{ ...LOOPBACK, netmask: '255.255.255.255' }],
      handleRequest: async () => undefined,
      acceptSocket: () => undefined,
    });
    const { port } = await open();
    const from = (localAddress: string) =>
      new Promise<number>((resolve, reject) => {
        request(
          { host: '127.0.0.1', port, localAddress, agent: false },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        )
          .on('error', reject)
          .end();
      });
    expect(await from('127.0.0.1')).toBe(200);
    expect(await from('127.0.0.2')).toBe(403);
  });

  it('answers only its own page and the code', async () => {
    const { port } = await open();
    const page = await send(port, 'GET', '/');
    expect(page.status).toBe(200);
    expect(page.body).toContain('name="code"');
    expect(page.body).not.toContain('<script');
    for (const path of [
      '/multiplayer/lobby/ABC234',
      '/api/multiplayer/invites/ABC234',
      '/_next/static/a.js',
      '/api/vault/identity',
      '/settings',
    ])
      expect((await send(port, 'GET', path)).status).toBe(403);
    expect((await send(port, 'POST', '/api/door/identity')).status).toBe(403);
    expect(served).toEqual([]);
  });

  it('fills in the code of a scanned link and still asks for it', async () => {
    const { port, code } = await open();
    const link = `/?code=${code}`;
    // A scanner app may hand the link over from a page of its own.
    for (const site of ['none', 'cross-site']) {
      const page = await send(port, 'GET', link, { 'Sec-Fetch-Site': site });
      expect(page.status).toBe(200);
      expect(page.body).toContain(`value="${code}"`);
      expect(page.headers['set-cookie']).toBeUndefined();
    }
    const odd = await send(port, 'GET', '/?code=%22%3E%3Cb%3E');
    expect(odd.body).not.toContain('value=');
    const away = { Host: 'evil.example' };
    expect((await send(port, 'GET', link, away)).status).toBe(403);
    const cookie = await session(port, code);
    const again = await send(port, 'GET', link, { Cookie: cookie });
    expect(again.headers.location).toBe(BOARD);
  });

  it('checks Host, Origin and fetch site before anything else', async () => {
    const { port, code } = await open();
    const refused: Record<string, string>[] = [
      { Host: 'evil.example' },
      { Origin: 'http://evil.example' },
      { 'Sec-Fetch-Site': 'cross-site' },
    ];
    for (const headers of refused) {
      expect((await send(port, 'GET', '/', headers)).status).toBe(403);
      const reply = await send(
        port,
        'POST',
        '/door',
        {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...headers,
        },
        `code=${code}&name=Robin`,
      );
      expect(reply.status).toBe(403);
      expect(reply.headers['set-cookie']).toBeUndefined();
    }
    expect(
      (await send(port, 'GET', '/', { 'Sec-Fetch-Site': 'none' })).status,
    ).toBe(200);
  });
});

describe('home door code', () => {
  it('gives a strict HttpOnly session cookie for the right code', async () => {
    const { port, code } = await open();
    const reply = await join(port, `${code.slice(0, 4)} ${code.slice(4)}`);
    expect(reply.status).toBe(303);
    expect(reply.headers.location).toBe(BOARD);
    const [cookie] = reply.headers['set-cookie'] ?? [];
    expect(cookie).toMatch(
      /^mekstation_door_session_match-1=[\w-]{43}; Path=\/; Max-Age=5184000; HttpOnly; SameSite=Strict$/,
    );
  });

  it('gives a friend their player back when the door is opened again', async () => {
    const first = await open();
    const before = await session(first.port, first.code, 'Robin');
    const { playerId } = await identity(first.port, before);
    await door.close();

    const again = await open();
    expect(door.status()).toMatchObject({
      guests: [{ playerId, displayName: 'Robin', connected: false }],
    });
    expect(
      (await send(again.port, 'GET', '/multiplayer', { Cookie: before }))
        .status,
    ).toBe(303);
    expect((await identity(again.port, before)).playerId).toBe(playerId);
    const after = await session(again.port, again.code, 'Robin', before);
    expect((await identity(again.port, after)).playerId).toBe(playerId);
    const other = await session(again.port, again.code, 'Robin');
    expect((await identity(again.port, other)).playerId).not.toBe(playerId);
  });

  it('refuses a wrong code and a bad name', async () => {
    const { port, code } = await open();
    const wrong = await join(port, 'AAAAAAAA');
    expect(wrong.status).toBe(401);
    expect(wrong.headers['set-cookie']).toBeUndefined();
    for (const name of ['', '   ', 'x'.repeat(200)]) {
      const reply = await join(port, code, name);
      expect(reply.status).toBe(400);
      expect(reply.headers['set-cookie']).toBeUndefined();
    }
  });

  it('refuses a body over 1 kB', async () => {
    const { port, code } = await open();
    const reply = await send(
      port,
      'POST',
      '/door',
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({ code, name: 'Robin', pad: 'x'.repeat(5000) }) + '',
    ).catch(() => null);
    expect(reply?.headers['set-cookie']).toBeUndefined();
  });

  it('drops a refused upgrade whose other end stays open', async () => {
    const { port } = await open();
    const socket = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
    const reset = new Promise<void>((resolve) => {
      const poke = setInterval(() => socket.write('x'), 20);
      socket.on('error', () => undefined);
      socket.on('close', () => (clearInterval(poke), resolve()));
    });
    socket.resume();
    socket.write(
      `GET /api/multiplayer/socket HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
    );
    await reset;
  }, 3000);

  it('stops one address after 5 wrong codes, even with the right one', async () => {
    const { port, code } = await open();
    for (let i = 0; i < 5; i += 1)
      expect((await join(port, 'AAAAAAAA')).status).toBe(401);
    expect((await join(port, code)).status).toBe(429);
    expect(door.status().open).toBe(true);
  });

  it('closes itself after 20 wrong codes from all addresses', async () => {
    let peer = 0;
    door = createHomeDoor({
      port: 0,
      listAddresses: () => [LOOPBACK],
      peerAddress: () => `127.0.0.${peer}`,
      handleRequest: async () => undefined,
      acceptSocket: () => undefined,
    });
    const { port } = await open();
    for (let i = 0; i < 20; i += 1) {
      peer = Math.floor(i / 5) + 1;
      await join(port, 'AAAAAAAA');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(door.status()).toEqual({
      open: false,
      closedBecause: 'Too many wrong codes were tried.',
    });
    await expect(send(port, 'GET', '/')).rejects.toThrow();
  });
});

describe('home door session', () => {
  it('is a new guest player, kept across reloads, scoped to the battle', async () => {
    const { port, code } = await open();
    const cookie = await session(port, code, '  Robin  ');
    const first = await identity(port, cookie);
    const again = await identity(port, cookie);
    expect(again.playerId).toBe(first.playerId);
    expect(first.displayName).toBe('Robin');
    expect(first.matchId).toBe('match-1');
    const token = decodeTokenFromWire(first.token);
    if (!token) throw new Error('bad token');
    expect(token.scope).toEqual({ kind: 'match', id: 'match-1' });
    await expect(
      verifyPlayerToken(token, Date.now(), { kind: 'match', id: 'match-1' }),
    ).resolves.toMatchObject({ ok: true, playerId: first.playerId });
    await expect(verifyPlayerToken(token)).resolves.toMatchObject({
      ok: false,
    });
    await expect(
      getDefaultPlayerStore().getProfile(first.playerId),
    ).resolves.toMatchObject({ displayName: 'Robin' });
    const other = await identity(port, await session(port, code, 'Sam'));
    expect(other.playerId).not.toBe(first.playerId);
  });

  it('hands the app only allowed requests, without internal headers', async () => {
    const { port, code } = await open();
    const cookie = await session(port, code);
    const headers = {
      Cookie: cookie,
      'x-middleware-subrequest': 'a',
      'x-forwarded-for': '127.0.0.1',
      'x-invoke-path': '/settings',
      'x-mekstation-door-guest': 'camp-9',
      'x-mekstation-lifecycle-rules': '2',
    };
    expect((await send(port, 'GET', BOARD, headers)).status).toBe(200);
    // Only the page's campaign rules and the door's own mark are left, and the
    // app is asked by this computer.
    expect(Object.keys(seenHeaders).filter((k) => k.startsWith('x-'))).toEqual([
      'x-mekstation-lifecycle-rules',
      'x-mekstation-door-guest',
    ]);
    expect(seenHeaders['x-mekstation-door-guest']).toBe('');
    expect(seenHeaders.host).toBe('127.0.0.1');
    for (const path of [
      '/api/vault/identity',
      '/api/campaigns',
      '/gameplay/campaigns',
    ])
      expect((await send(port, 'GET', path, headers)).status).toBe(403);
    expect(served).toEqual(['GET ' + BOARD]);
    const home = await send(port, 'GET', '/multiplayer', headers);
    expect(home.headers.location).toBe(BOARD);
  });

  it('takes only the guest’s own socket for this battle', async () => {
    const { port, code } = await open();
    const cookie = await session(port, code);
    const mine = await identity(port, cookie);
    const theirs = await identity(port, await session(port, code, 'Sam'));
    const path = '/api/multiplayer/socket?matchId=match-1';
    expect(await socket(port, path, '', mine.token)).toBe(403);
    expect(await socket(port, path, cookie, theirs.token)).toBe(401);
    expect(await socket(port, path, cookie, 'nonsense')).toBe(401);
    // What the app's client really sends.
    const sent = `${path}&matchId=match-1&playerId=${mine.playerId}`;
    for (const refused of [
      `${path}&channel=campaign`,
      `${path}&%63hannel=campaign`,
      `${path}&seed=7`,
      `${path}&matchId=match-2`,
      `${path}&playerId=${theirs.playerId}`,
      `/api/multiplayer/socket?playerId=${mine.playerId}`,
      '/api/multiplayer/socket?matchId=match-2',
      '/api/multiplayer/Socket?matchId=match-1',
      '/_next/hmr',
    ])
      expect(await socket(port, refused, cookie, mine.token)).toBe(403);
    expect(
      await socket(port, path, cookie, mine.token, {
        Origin: 'http://evil.example',
      }),
    ).toBe(403);
    expect(accepted).toEqual([]);
    expect(await socket(port, sent, cookie, mine.token)).toBe('open');
    expect(accepted).toEqual(['match-1']);
    const status = door.status();
    expect(status.open && status.guests).toEqual([
      { displayName: 'Robin', playerId: mine.playerId, connected: true },
      { displayName: 'Sam', playerId: theirs.playerId, connected: false },
    ]);
  });

  it('takes a campaign guest’s socket for the session and its battles', async () => {
    const store = getDefaultMatchStore();
    for (const [matchId, sessionId] of [
      ['coop-ours', 'match-1'],
      ['coop-theirs', 'match-9'],
    ] as const)
      await store.createMatch({
        ...warmReconnectMeta,
        matchId,
        coopMission: { sessionId } as never,
      });
    const { port, code } = await open('camp-1');
    const cookie = await session(port, code);
    const mine = await identity(port, cookie);
    expect(mine).toMatchObject({ campaignId: 'camp-1', roomCode: 'ABC234' });
    const at = (query: string) =>
      socket(
        port,
        `/api/multiplayer/socket?${query}&playerId=${mine.playerId}`,
        cookie,
        mine.token,
      );
    for (const refused of [
      'matchId=match-1',
      'matchId=coop-theirs',
      'matchId=coop-none',
      'matchId=coop-ours&channel=campaign',
      'matchId=match-1&channel=campaign&seed=7',
      'matchId=match-1&matchId=coop-ours',
    ])
      expect(await at(refused)).toBe(403);
    expect(accepted).toEqual([]);
    expect(await at('matchId=match-1&channel=campaign')).toBe('open');
    expect(await at('matchId=coop-ours&matchId=coop-ours')).toBe('open');
    expect(accepted).toEqual(['match-1', 'coop-ours']);
  });

  it('holds at most 8 sessions', async () => {
    const { port, code } = await open();
    for (let i = 0; i < 8; i += 1) await session(port, code);
    const reply = await join(port, code);
    expect(reply.status).toBe(429);
  });
});

export {};

describe('designs shared with a link', () => {
  const design = (unitId: string) => ({
    unitId,
    version: 3,
    name: `Archer ${unitId}`,
    filename: `Archer ${unitId}.mtf`,
    text: `chassis:Archer ${unitId}\n`,
  });
  const shared = () => {
    const status = door.status();
    if (!status.open) throw new Error('not open');
    return status;
  };
  const linkPath = (index = 0) =>
    new URL(shared().designs[index]!.url).pathname;

  it('open the door for the file alone, with nothing to join', async () => {
    expect(await door.share(design('a'), '192.168.7.7')).toEqual({
      ok: false,
      error: 'That is not a home network address.',
    });
    expect(door.status().open).toBe(false);
    expect(await door.share(design('a'), LOOPBACK.address)).toEqual({
      ok: true,
    });
    const { port } = shared();
    expect(shared()).toMatchObject({ code: '', roomCode: '', guests: [] });

    // A link opened from a chat page comes from another site.
    const page = await send(port, 'GET', linkPath(), {
      'Sec-Fetch-Site': 'cross-site',
    });
    expect(page.status).toBe(200);
    expect(page.body).toContain('Archer a');
    const file = await send(port, 'GET', `${linkPath()}?file=1`);
    expect(file.body).toBe('chassis:Archer a\n');

    expect((await send(port, 'GET', '/')).body).toContain('No Game to Join');
    expect((await join(port, '')).status).toBe(403);
    expect((await send(port, 'GET', '/api/units/custom')).status).toBe(403);
    expect((await send(port, 'GET', `/design/${'x'.repeat(43)}`)).status).toBe(
      404,
    );
    expect((await send(port, 'GET', `${linkPath()}?file=2`)).status).toBe(403);
    expect((await send(port, 'POST', linkPath())).status).toBe(403);
    expect(
      (await send(port, 'GET', linkPath(), { Host: 'evil.example' })).status,
    ).toBe(403);
    expect(served).toEqual([]);
  });

  it('refuse a match socket while there is no game', async () => {
    await door.share(design('a'), LOOPBACK.address);
    const socket = new WebSocket(
      `ws://127.0.0.1:${shared().port}/api/multiplayer/socket?matchId=match-1`,
    );
    const [error] = await new Promise<Error[]>((resolve) =>
      socket.on('error', (problem) => resolve([problem])),
    );
    expect(error?.message).toContain('403');
    expect(accepted).toEqual([]);
  });

  it('keep their link when a game opens, and end when turned off', async () => {
    await door.share(design('a'), LOOPBACK.address);
    const link = linkPath();
    const { port } = await open();
    expect(linkPath()).toBe(link);
    expect((await send(port, 'GET', link)).status).toBe(200);
    await door.close();
    await open();
    expect(shared().designs).toEqual([]);
  });

  it('close the door with the last one, but never a game', async () => {
    await door.share(design('a'), LOOPBACK.address);
    await door.share(design('b'), '');
    const link = linkPath();
    await door.unshare('a');
    expect((await send(shared().port, 'GET', link)).status).toBe(404);
    await door.unshare('b');
    expect(door.status()).toEqual({ open: false });

    await open();
    await door.share(design('a'), '');
    await door.unshare('a');
    expect(door.status().open).toBe(true);
  });
});

describe('when the game is over', () => {
  const end = async () => {
    mockGameOver?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
  };

  it('closes the door and says why', async () => {
    await open();
    await end();
    expect(door.status()).toEqual({
      open: false,
      closedBecause: 'The game is over, so others can no longer join.',
    });
  });

  it('stays open for shared designs, with nothing to join', async () => {
    const { port, code } = await open();
    const cookie = await session(port, code);
    await door.share(sharedDesign, '');
    await end();
    expect(door.status()).toMatchObject({ open: true, code: '', guests: [] });
    const page = await send(port, 'GET', '/', { Cookie: cookie });
    expect(page.body).toContain('No Game to Join');
  });
});

describe('Allow on the home network', () => {
  const host = {
    isPlayerConnected: jest.fn(() => false),
    recordDeviceChange: jest.fn(
      async (_id: string, move: { commit: () => void }) => move.commit(),
    ),
  };
  const matchId = BATTLE.matchId;
  let port: number;
  const post = (path: string, fields: Record<string, string>, Cookie = '') =>
    send(
      port,
      'POST',
      '/door/' + path,
      { 'Content-Type': 'application/x-www-form-urlencoded', Cookie },
      new URLSearchParams(fields).toString(),
    );
  const cookies = (reply: IReply) =>
    reply.headers['set-cookie']?.map((c) => c.split(';')[0]).join('; ') ?? '';
  const status = () => {
    const result = door.status();
    if (!result.open) throw new Error('closed');
    return result;
  };
  async function ask(name: string, cookie = '') {
    const reply = await post('ask', { name }, cookie);
    expect(reply.status).toBe(303);
    const wait = reply.headers.location!;
    expect(wait).toBe(`/door/wait?game=${status().matchId}`);
    const Cookie = cookies(reply);
    const waiting = await send(port, 'GET', wait, { Cookie });
    expect(waiting.status).toBe(200);
    const request = status().requests?.find((r) => r.displayName === name);
    if (!request) throw new Error('missing request');
    expect(waiting.body).toContain(`<strong>${request.word}</strong>`);
    expect(JSON.stringify(status())).not.toContain(
      Cookie.split(';')[0].split('=')[1],
    );
    return { Cookie, requestId: request.requestId, wait };
  }
  beforeEach(async () => {
    jest.clearAllMocks();
    await getDefaultMatchStore().createMatch({
      ...warmReconnectMeta,
      ...BATTLE,
      status: 'lobby',
    });
    ({ port } = await open());
    jest.spyOn(getMatchHostRegistry(), 'get').mockReturnValue(host as never);
  });
  afterEach(() => jest.restoreAllMocks());

  it.each(['ask', 'return'])(
    'keeps a confirmed game through a second host switch after /door/%s',
    async (path) => {
      const choice = await post(path, {
        name: 'Bea',
        code: status().code,
        returnMatchId: 'previous',
      });
      expect(choice.status).toBe(412);
      const link = /<a href="([^"]+)">Open the Current Game/.exec(
        choice.body,
      )?.[1];
      if (!link) throw new Error('Missing game choice');
      const form = await send(port, 'GET', link);
      const selected = /name="returnMatchId" value="([^"]+)"/.exec(
        form.body,
      )?.[1];
      const next = { matchId: 'third', roomCode: 'GHJ789' };
      await getDefaultMatchStore().createMatch({
        ...warmReconnectMeta,
        ...next,
        status: 'lobby',
      });
      await door.open({ address: LOOPBACK.address, ...next });
      port = status().port;
      const retry = await post('ask', {
        name: 'Bea',
        ...(selected && { returnMatchId: selected }),
      });
      expect({ selected, status: retry.status }).toEqual({
        selected: matchId,
        status: 412,
      });
      expect(status()).toMatchObject({
        matchId: next.matchId,
        guests: [],
        requests: [],
      });
    },
  );

  it('declines a stale Ask to Join form before creating any request', async () => {
    const refused = await post('ask', {
      name: 'Robin',
      returnMatchId: 'another',
    });
    expect(refused.status).toBe(412);
    expect(refused.headers['set-cookie']).toBeUndefined();
    expect(status().requests).toEqual([]);
    const current = await post('ask', {
      name: 'Robin',
      returnMatchId: matchId,
    });
    expect(current.status).toBe(303);
    expect(status().requests).toHaveLength(1);
  });

  it.each([
    'Ask to Join',
    'waiting page',
    'Enter Code then Join Game',
    'Enter Code then Ask to Join',
  ])(
    'keeps the selected battle while only designs are shared (%s)',
    async (page) => {
      const askFrom = (reply: IReply) => {
        const selected = /name="returnMatchId" value="([^"]+)"/.exec(
          reply.body,
        )?.[1];
        return post('ask', {
          name: 'Bea',
          ...(selected && { returnMatchId: selected }),
        });
      };
      const initial = await send(port, 'GET', `/?game=${matchId}`);
      expect(initial.body).toContain(`name="returnMatchId" value="${matchId}"`);
      const pending = page === 'Ask to Join' ? null : await askFrom(initial);
      if (pending)
        expect(pending.headers.location).toBe(`/door/wait?game=${matchId}`);

      let form = initial;
      if (pending && page.startsWith('Enter Code')) {
        const waiting = await send(port, 'GET', pending.headers.location!, {
          Cookie: cookies(pending),
        });
        const enter = /<a href="([^"]+)">Enter Code/.exec(waiting.body)?.[1];
        if (!enter) throw new Error('Missing code link');
        form = await send(port, 'GET', enter);
        expect(form.body).toContain(`name="returnMatchId" value="${matchId}"`);
      }

      await door.close();
      await door.share(sharedDesign, LOOPBACK.address);
      port = status().port;
      const refused =
        pending && page === 'waiting page'
          ? await send(port, 'GET', pending.headers.location!, {
              Cookie: cookies(pending),
            })
          : page === 'Enter Code then Join Game'
            ? await post('return', {
                name: 'Bea',
                code: 'EXAMPLE1',
                returnMatchId: matchId,
              })
            : await askFrom(form);
      expect(refused.status).toBe(403);
      const link = /<a href="([^"]+)"/.exec(refused.body)?.[1];
      if (!link) throw new Error('Missing return link');
      expect((await send(port, 'GET', link)).body).toContain('No Game to Join');

      const next = { matchId: 'match-2', roomCode: 'DEF567' };
      await getDefaultMatchStore().createMatch({
        ...warmReconnectMeta,
        ...next,
        status: 'lobby',
      });
      await door.open({ address: LOOPBACK.address, ...next });
      port = status().port;
      const retry = await send(port, 'GET', link);
      const result = await askFrom(retry);
      expect({ link, status: result.status }).toEqual({
        link: `/?game=${matchId}`,
        status: 412,
      });
      expect(status()).toMatchObject({ matchId: next.matchId, requests: [] });
    },
  );

  it.each([
    'code',
    'Allow',
    'remembered device',
    'automatic return',
    'bookmark',
  ])(
    'keeps the chosen game when a guest reloads after %s and another lobby opens',
    async (mode) => {
      const chosen = 'd49117e4-8e91-4315-809f-b3c19c1219b0';
      const first = { matchId: chosen, roomCode: 'DEF567' };
      const openLobby = async (game: typeof first) => {
        await getDefaultMatchStore().createMatch({
          ...warmReconnectMeta,
          ...game,
          status: 'lobby',
        });
        await door.open({ address: LOOPBACK.address, ...game });
        port = status().port;
      };
      const approve = async () => {
        const { Cookie, requestId } = await ask('Bea');
        expect(
          await door.decide(status().matchId, { action: 'allow', requestId }),
        ).toEqual({ ok: true });
        const picked = await send(port, 'GET', '/door/wait', { Cookie });
        return { Cookie, picked };
      };
      const remembered =
        mode === 'remembered device' ? (await approve()).Cookie : '';
      await openLobby(first);
      const page = '/multiplayer/lobby/' + first.roomCode;
      const entry = async () => {
        if (mode === 'Allow') return (await approve()).picked;
        if (remembered) return post('ask', { name: 'Bea' }, remembered);
        const joined = await join(port, status().code, 'Bea');
        if (mode === 'code') return joined;
        return send(port, 'GET', mode === 'bookmark' ? page : '/', {
          Cookie: cookies(joined),
        });
      };
      const reply = await entry();
      expect(reply.status).toBe(303);
      expect(reply.headers.location).toBe(page + '?game=' + chosen);
      await openLobby({ matchId: 'another', roomCode: 'GHJ789' });
      const reload = await send(port, 'GET', reply.headers.location!, {
        Cookie: cookies(reply),
      });
      expect(reload.status).toBe(403);
      expect(reload.body).toContain(`href="/?game=${chosen}"`);
      expect(status()).toMatchObject({ requests: [], guests: [] });
    },
  );

  it('requires a choice before retrying a spent one-use link at another game', async () => {
    const Cookie = await session(port, status().code);
    const reply = await send(port, 'POST', '/api/door/pass', { Cookie });
    const link = '/door/enter?pass=' + JSON.parse(reply.body).pass;
    const enter = () =>
      send(port, 'GET', link, { 'Sec-Fetch-Site': 'cross-site' });
    expect((await enter()).body).toContain(`href="${BOARD}"`);
    const check = async () => {
      const expired = await enter();
      expect(expired.status).toBe(403);
      expect(expired.body).toContain('Open the Current Game');
      if (status().matchId)
        expect(expired.body).toContain(`href="/?game=${status().matchId}"`);
      expect(expired.body).not.toContain('<form');
    };
    await check();
    await door.close();
    await door.share(sharedDesign, LOOPBACK.address);
    port = status().port;
    await check();
    await door.open({
      address: LOOPBACK.address,
      matchId: 'another',
      roomCode: 'DEF567',
    });
    port = status().port;
    await check();
  });

  it.each(['ABC234?game=', ''])(
    'keeps an explicit battle in a saved lobby link (%s)',
    async (prefix) => {
      const chosen = 'd49117e4-8e91-4315-809f-b3c19c1219b0';
      const path = '/multiplayer/lobby/' + prefix + chosen;
      const checkLink = async () => {
        const reply = await send(port, 'GET', path);
        expect(reply.status).toBe(403);
        expect(reply.body).toContain(`href="/?game=${chosen}"`);
      };
      await checkLink();
      await door.close();
      await door.share(sharedDesign, LOOPBACK.address);
      port = status().port;
      await checkLink();
    },
  );

  it('keeps the selected game on a scanned link while only designs are shared', async () => {
    await door.close();
    await door.share(sharedDesign, LOOPBACK.address);
    port = status().port;
    const reply = await send(port, 'GET', '/?code=ABC23456&game=earlier', {
      'Sec-Fetch-Site': 'cross-site',
    });
    expect(reply.status).toBe(403);
    expect(reply.body).toContain('href="/?game=earlier"');
    expect(reply.body).not.toContain('ABC23456');
  });

  it('keeps a selected battle on the request after code entry finds it in progress', async () => {
    const cookie = await session(port, status().code, 'Visitor');
    await getDefaultMatchStore().updateMatchMeta(matchId, {
      status: 'active',
      roomCode: null,
    });
    const byCode = await post('return', {
      name: 'Robin',
      code: status().code,
      returnMatchId: matchId,
    });
    const byLink = await send(port, 'GET', '/?game=earlier', {
      Cookie: cookie,
    });
    for (const [reply, expected] of [
      [byCode, matchId],
      [byLink, 'earlier'],
    ] as const) {
      expect(reply.status).toBe(409);
      expect(reply.body).toContain(`name="returnMatchId" value="${expected}"`);
    }
  });

  it('keeps the selected game on every approval retry and code link', async () => {
    const form = { name: 'Robin', returnMatchId: matchId };
    const empty = await post('ask', { ...form, name: '' });
    const first = await post('ask', form);
    const waiting = await send(port, 'GET', '/door/wait', {
      Cookie: cookies(first),
    });
    for (let i = 1; i < 8; i++) await post('ask', form);
    const full = await post('ask', form);
    for (let i = 0; i < 2; i++) await post('ask', form);
    const limited = await post('ask', form);
    expect([empty.status, full.status, limited.status]).toEqual([
      400, 429, 429,
    ]);
    for (const response of [empty, full, limited]) {
      expect(response.body).toContain(
        `name="returnMatchId" value="${matchId}"`,
      );
      expect(response.body).toContain('action="/door/return"');
    }
    expect(waiting.body).toContain(
      `<a href="/?game=${matchId}">Enter Code</a>`,
    );
  });

  it('offers a connected player only once the battle has marked them away and rechecks before Allow', async () => {
    const held = await session(port, status().code, 'Robin');
    const { playerId } = await identity(port, held);
    const store = getDefaultMatchStore();
    await store.updateMatchMeta(matchId, {
      status: 'active',
      roomCode: null,
      seats: warmReconnectMeta.seats?.map((s, i) =>
        i === 1 ? { ...s, occupant: { playerId, displayName: 'Robin' } } : s,
      ),
    });
    const { requestId } = await ask('New phone');
    const move = () =>
      door.decide(matchId, { action: 'allow', requestId, playerId });
    host.isPlayerConnected.mockReturnValue(true);
    try {
      expect(await awayGuests(matchId)).toEqual([]);
      const mark = () =>
        store.updateMatchMeta(matchId, {
          away: { marked: [playerId], votes: [] },
        });
      await mark();
      expect(await awayGuests(matchId)).toEqual([
        { playerId, displayName: 'Robin' },
      ]);
      await store.updateMatchMeta(matchId, { away: { marked: [], votes: [] } });
      expect((await move()).ok).toBe(false);
      expect((await identity(port, held)).playerId).toBe(playerId);
      await mark();
      expect((await move()).ok).toBe(true);
      expect(
        (await send(port, 'POST', '/api/door/identity', { Cookie: held }))
          .status,
      ).toBe(403);
    } finally {
      host.isPlayerConnected.mockReturnValue(false);
    }
  });

  it.each([1, 7])(
    'keeps the approved guest’s place on a code retry beside %i namesakes',
    async (count) => {
      const { code } = status();
      for (let i = 0; i < count; i++) await session(port, code, 'Bea');
      const { Cookie, requestId, wait } = await ask('Bea');
      expect(
        await door.decide(matchId, { action: 'allow', requestId }),
      ).toEqual({ ok: true });
      const before = status().guests;
      expect(before).toHaveLength(count + 1);
      const approved = before[count];
      jest.spyOn(Date, 'now').mockReturnValue(Date.now() + DEVICE_PICKUP_MS);
      const refused = await send(port, 'GET', wait, { Cookie });
      expect(refused.status).toBe(403);
      expect(refused.body).toContain(`href="/?game=${matchId}"`);
      const retry = (value: string) =>
        post(
          'return',
          { name: 'Bea', code: value, returnMatchId: matchId },
          Cookie,
        );
      expect((await retry('wrong')).status).toBe(401);
      const joined = await retry(code);
      expect(joined.status).toBe(303);
      expect(joined.headers.location).toBe(BOARD);
      expect(status().guests).toEqual(before);
      expect((await identity(port, cookies(joined))).playerId).toBe(
        approved.playerId,
      );
      // The device alone cannot replace the guest once the place is collected.
      const other = await retry(code);
      expect(other.status).toBe(count === 7 ? 429 : 303);
      expect((await identity(port, cookies(joined))).playerId).toBe(
        approved.playerId,
      );
    },
  );

  it('keeps the browser ticket through the last possible approval and pickup', async () => {
    const reply = await post('ask', { name: 'Bea' });
    const ticket = reply.headers['set-cookie']?.find((line) =>
      line.startsWith('mekstation_home_request='),
    );
    expect(ticket?.includes(`Max-Age=${DEVICE_WAIT_MS / 1000};`)).toBe(true);
    expect(DEVICE_WAIT_MS).toBeGreaterThan(DEVICE_REQUEST_MS);
  });

  it('shows the same check word, grants once, and Forget ends both the connection and the kept session', async () => {
    expect((await send(port, 'GET', '/')).body).toContain('Ask to Join');
    const { Cookie, requestId } = await ask('Bea');
    expect(
      (await send(port, 'POST', '/api/door/identity', { Cookie })).status,
    ).toBe(403);
    expect((await post('check', { ticket: requestId })).status).toBe(403);
    expect(
      (await door.decide('another', { action: 'allow', requestId })).ok,
    ).toBe(false);
    expect(
      (await door.decide(matchId, { action: 'allow', requestId })).ok,
    ).toBe(true);
    expect(
      (await door.decide(matchId, { action: 'allow', requestId })).ok,
    ).toBe(false);
    const admitted = await send(port, 'GET', '/door/wait', { Cookie });
    expect(admitted.status).toBe(303);
    expect(admitted.headers.location).toBe(BOARD);
    const held = cookies(admitted);
    const { token } = await identity(port, held);
    const again = await post('ask', { name: 'Bea' }, Cookie + '; ' + held);
    expect(cookies(again)).toBe(held);
    expect(again.headers.location).toBe(BOARD);
    expect(status().guests).toHaveLength(1);
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/api/multiplayer/socket?matchId=${matchId}`,
      [...credentialProtocols(token)],
      { headers: { Cookie: held } },
    );
    await once(ws, 'open');
    const closed = once(ws, 'close');
    expect(status().guests).toMatchObject([
      { displayName: 'Bea', connected: true },
    ]);
    const deviceId = status().devices![0].deviceId;
    expect(await door.decide(matchId, { action: 'forget', deviceId })).toEqual({
      ok: true,
    });
    // The Forget reply contains this snapshot, before the close event arrives.
    expect(status().guests).toMatchObject([
      { displayName: 'Bea', connected: false },
    ]);
    await closed;
    expect(
      (await send(port, 'POST', '/api/door/identity', { Cookie: held })).status,
    ).toBe(403);
    expect(status().devices).toEqual([]);
    expect((await post('ask', { name: 'Bea' }, Cookie)).headers.location).toBe(
      `/door/wait?game=${matchId}`,
    );
  });

  it('rejects declined, expired and cross-origin requests, and bounds unapproved arrivals', async () => {
    const a = await ask('Bea');
    const b = await ask('Sam');
    expect(new Set(status().requests?.map((r) => r.word)).size).toBe(2);
    expect(
      (
        await door.decide(matchId, {
          action: 'decline',
          requestId: a.requestId,
        })
      ).ok,
    ).toBe(true);
    // Only the browser that asked learns the host's answer.
    const [told, other] = await Promise.all([
      send(port, 'GET', a.wait, { Cookie: a.Cookie }),
      send(port, 'GET', a.wait, {
        Cookie: `${b.Cookie.split('; ')[0]}; ${a.Cookie.split('; ')[1]}`,
      }),
    ]);
    expect(told.status).toBe(403);
    expect(told.body).toContain('<h1>The Host Declined</h1>');
    expect(other.status).toBe(403);
    expect(other.body).toContain('<h1>Request Unavailable</h1>');
    // Nor does a MekStation that sends the browser's ticket without its proof.
    const checks = a.Cookie.split('; ')
      .map((pair) => pair.split('=')[1]!)
      .map((value) => post('check', { ticket: value }));
    for (const reply of await Promise.all(checks)) {
      expect(reply.status).toBe(403);
      expect(reply.body).not.toContain('declined');
    }
    expect(
      (
        await send(
          port,
          'POST',
          '/door/ask',
          {
            Origin: 'http://elsewhere.example',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          'name=Sam',
        )
      ).status,
    ).toBe(403);
    for (let i = 0; i < 12; i++) await post('ask', { name: 'New' + i });
    expect((await post('ask', { name: 'One more' })).status).toBe(429);
    expect(status().requests!.length).toBeLessThanOrEqual(8);
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + DEVICE_REQUEST_MS);
    expect(status().requests).toEqual([]);
    // The answer is kept no longer than the request would have been.
    const late = await send(port, 'GET', a.wait, { Cookie: a.Cookie });
    expect(late.status).toBe(403);
    expect(late.body).toContain('<h1>Request Unavailable</h1>');
    expect(
      (await door.decide(matchId, { action: 'allow', requestId: b.requestId }))
        .ok,
    ).toBe(false);
  });

  it('offers only the public seat of each away guest with a matching name', async () => {
    const first = await identity(
      port,
      await session(port, status().code, 'Bea'),
    );
    const second = await identity(
      port,
      await session(port, status().code, 'Bea'),
    );
    const guest = warmReconnectMeta.seats![1]!;
    const seats = [first, second].map(({ playerId }, i) => ({
      ...guest,
      slotId: buildSlotId(guest.side, i + 1),
      seatNumber: i + 1,
      occupant: { playerId, displayName: 'Bea' },
    }));
    await getDefaultMatchStore().updateMatchMeta(matchId, {
      status: 'active',
      roomCode: null,
      seats: [
        warmReconnectMeta.seats![0]!,
        ...seats,
        { ...seats[0]!, slotId: buildSlotId(guest.side, 3), seatNumber: 3 },
      ],
    });
    expect(await awayGuests(matchId)).toEqual([
      {
        playerId: first.playerId,
        displayName: 'Bea',
        seat: { side: 'Bravo', seatNumber: 1 },
      },
      {
        playerId: second.playerId,
        displayName: 'Bea',
        seat: { side: 'Bravo', seatNumber: 2 },
      },
    ]);
    host.isPlayerConnected.mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect(await awayGuests(matchId)).toEqual([
      { playerId: first.playerId, displayName: 'Bea' },
    ]);
    await getDefaultMatchStore().updateMatchMeta(matchId, {
      seats: [
        { ...seats[0]!, side: 'internal-side' },
        { ...seats[1]!, seatNumber: 500 },
      ],
    });
    expect(await awayGuests(matchId)).toEqual([
      { playerId: first.playerId, displayName: 'Bea' },
      { playerId: second.playerId, displayName: 'Bea' },
    ]);
  });

  it('moves only an away guest, retires its passes, cookie and token before releasing the replacement', async () => {
    const held = await session(port, status().code, 'Robin');
    const { playerId, token } = await identity(port, held);
    const pass = JSON.parse(
      (await send(port, 'POST', '/api/door/pass', { Cookie: held })).body,
    ).pass;
    await getDefaultMatchStore().updateMatchMeta(matchId, {
      status: 'active',
      roomCode: null,
      seats: warmReconnectMeta.seats?.map((s, i) =>
        i === 1 ? { ...s, occupant: { playerId, displayName: 'Robin' } } : s,
      ),
    });
    const { Cookie, requestId } = await ask('Other name');
    const move = (id?: string) =>
      door.decide(matchId, { action: 'allow', requestId, playerId: id });
    for (const id of [undefined, 'stranger', warmReconnectMeta.hostPlayerId])
      expect((await move(id)).ok).toBe(false);
    host.isPlayerConnected.mockReturnValueOnce(true);
    expect((await move(playerId)).ok).toBe(false);
    expect((await identity(port, held)).playerId).toBe(playerId);
    const path = '/api/multiplayer/socket?matchId=' + matchId;
    // A transport that has already detached from the match can still be closing.
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}${path}`,
      [...credentialProtocols(token)],
      { headers: { Cookie: held } },
    );
    await once(ws, 'open');
    const closed = once(ws, 'close');
    host.recordDeviceChange.mockImplementationOnce(async (_id, move) => {
      move.commit();
      await closed;
      expect(
        (await send(port, 'POST', '/api/door/identity', { Cookie: held }))
          .status,
      ).toBe(403);
      expect((await send(port, 'GET', '/door/enter?pass=' + pass)).status).toBe(
        403,
      );
      expect((await send(port, 'GET', '/door/wait', { Cookie })).status).toBe(
        200,
      );
    });
    expect(await move(playerId)).toEqual({ ok: true });
    expect(host.recordDeviceChange).toHaveBeenCalledWith(
      playerId,
      expect.objectContaining({ alreadyBound: false }),
    );
    const granted = await send(port, 'GET', '/door/wait', { Cookie });
    expect(granted.headers.location).toBe(BOARD);
    const replacement = cookies(granted);
    const current = await identity(port, replacement);
    expect(current).toMatchObject({ playerId, displayName: 'Robin' });
    expect(await socket(port, path, held, token)).toBe(403);
    expect(await socket(port, path, replacement, token)).toBe(401);
    expect(await socket(port, path, replacement, current.token)).toBe('open');
    ({ port } = await open());
    expect(
      (await send(port, 'POST', '/api/door/identity', { Cookie: held })).status,
    ).toBe(403);
    expect((await identity(port, replacement)).playerId).toBe(playerId);
  });

  it('lets a device whose seat was moved into a later lobby as a new player, but not back into the battle', async () => {
    const first = await ask('Robin');
    await door.decide(matchId, {
      action: 'allow',
      requestId: first.requestId,
    });
    const old = cookies(
      await send(port, 'GET', first.wait, { Cookie: first.Cookie }),
    );
    const { playerId } = await identity(port, old);
    await getDefaultMatchStore().updateMatchMeta(matchId, {
      status: 'active',
      roomCode: null,
      seats: warmReconnectMeta.seats?.map((s, i) =>
        i === 1 ? { ...s, occupant: { playerId, displayName: 'Robin' } } : s,
      ),
    });
    const next = await ask('Phone');
    await expect(
      door.decide(matchId, {
        action: 'allow',
        requestId: next.requestId,
        playerId,
      }),
    ).resolves.toEqual({ ok: true });
    expect(status().devices).toHaveLength(2);
    // The old device needs the host again to come back to this battle.
    await ask('Robin', first.Cookie);

    const later = { matchId: 'match-2', roomCode: 'DEF567' };
    await getDefaultMatchStore().createMatch({
      ...warmReconnectMeta,
      ...later,
      status: 'lobby',
    });
    await door.open({ address: LOOPBACK.address, ...later });
    ({ port } = new URL(status().url) as never);
    const joined = await post('ask', { name: 'Robin' }, first.Cookie);
    expect(status().requests).toEqual([]);
    const lobby = cookies(joined);
    expect((await identity(port, lobby)).playerId).not.toBe(playerId);
  });

  it('checks a fresh signature bound to the name, home address and game before remembering a MekStation', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const key = publicKey
      .export({ type: 'spki', format: 'der' })
      .subarray(-32)
      .toString('base64');
    const name = 'Sam';
    async function signRequest(
      authority = '127.0.0.1:' + port,
      game = matchId,
      who = name,
    ) {
      const response = await post('challenge', { name });
      expect(response.status).toBe(200);
      const { nonce } = JSON.parse(response.body);
      const signature = sign(
        null,
        Buffer.from(deviceChallenge(nonce, authority, game, who)),
        privateKey,
      ).toString('base64');
      return { nonce, publicKey: key, name, signature };
    }
    for (const fields of [
      await signRequest('elsewhere'),
      await signRequest(undefined, 'other'),
      await signRequest(undefined, undefined, 'Bea'),
    ]) {
      expect((await post('request', fields)).status).toBe(403);
    }
    const signed = await signRequest();
    const sent = await post('request', signed);
    expect(sent.status).toBe(202);
    expect((await post('request', signed)).status).toBe(403);
    const { ticket, word } = JSON.parse(sent.body);
    const request = status().requests![0];
    expect(request).toMatchObject({
      word,
      kind: 'mekstation',
      displayName: name,
    });
    expect(JSON.stringify(status())).not.toContain(ticket);
    expect((await post('check', { ticket })).status).toBe(202);
    expect(
      (
        await door.decide(matchId, {
          action: 'allow',
          requestId: request.requestId,
        })
      ).ok,
    ).toBe(true);
    const granted = await post('check', { ticket });
    expect(granted.status).toBe(303);
    expect((await post('check', { ticket })).status).toBe(403);
    expect((await identity(port, cookies(granted))).displayName).toBe(name);
    // The friend's app sends its saved cookies with a new signed request.
    const retry = await post('request', await signRequest(), cookies(granted));
    expect(cookies(retry)).toBe(cookies(granted));
    expect(status().guests).toHaveLength(1);
    const another = await signRequest();
    expect((await post('request', another)).status).toBe(303);
    expect(status().requests).toEqual([]);

    const [{ deviceId }] = status().devices!;
    await door.decide(matchId, { action: 'forget', deviceId });
    const asked = await post('request', await signRequest());
    const [{ requestId }] = status().requests!;
    await door.decide(matchId, { action: 'decline', requestId });
    const declined = await post('check', {
      ticket: JSON.parse(asked.body).ticket,
    });
    expect(declined.status).toBe(403);
    expect(JSON.parse(declined.body)).toEqual({ declined: true });
  });
});

it('asks an older MekStation to update before the first page of a completed record with a later device note', async () => {
  const { port, code } = await open();
  const Cookie = await session(port, code);
  const store = getDefaultMatchStore();
  const hidden = {
    kind: 'refused',
    reason: 'hidden-information',
    sequence: null,
    message: 'Not available.',
  };
  const page = { kind: 'copy', finished: true, entries: [], more: true };
  const record = jest.fn().mockReturnValueOnce(hidden).mockReturnValue(page);
  store.matchRecordPage = record;
  const events = jest
    .spyOn(store, 'getEvents')
    .mockResolvedValue([{ type: GameEventType.PlayerDeviceChanged }] as never);
  const get = async (feature?: string) =>
    JSON.parse(
      (
        await send(port, 'GET', '/api/door/record/match-1/0', {
          Cookie,
          ...(feature ? { [HOME_RECORD_FEATURE_HEADER]: feature } : {}),
        })
      ).body,
    );
  expect(await get()).toEqual(hidden);
  expect(events).not.toHaveBeenCalled();
  expect(await get()).toEqual({
    kind: 'refused',
    reason: 'other-record',
    sequence: null,
    message: 'Update MekStation to keep this battle.',
  });
  expect(await get(HOME_RECORD_FEATURE)).toEqual(page);
  events.mockResolvedValue([]);
  expect(await get()).toEqual(page);
});
