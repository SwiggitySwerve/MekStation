/**
 * Forget after each way a remembered browser can enter a later game.
 *
 * @jest-environment node
 */
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';

import { warmReconnectMeta } from '@/lib/multiplayer/server/__tests__/warmReconnectMatch.test-helpers';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { credentialProtocols } from '@/lib/multiplayer/socketCredentialProtocol';

import { createHomeDoor } from '../homeDoor';

const at = { name: 'lo', address: '127.0.0.1', netmask: '255.0.0.0' };
const second = {
  address: at.address,
  matchId: 'second',
  roomCode: 'GHJ789',
};

let wss: WebSocketServer;
let door: ReturnType<typeof createHomeDoor>;
const sockets: WebSocket[] = [];

beforeEach(() => {
  _resetDefaultMatchStore();
  wss = new WebSocketServer({ noServer: true });
  door = createHomeDoor({
    port: 0,
    listAddresses: () => [at],
    handleRequest: async (_req, res) => void res.end('app'),
    acceptSocket: (req, socket, head) =>
      wss.handleUpgrade(req, socket, head, () => undefined),
  });
});

afterEach(async () => {
  sockets.splice(0).forEach((socket) => socket.terminate());
  await door.close();
  wss.close();
});

function status() {
  const now = door.status();
  if (!now.open) throw new Error('The door is closed.');
  return now;
}

/** One browser: it sends a cookie only below the path the host gave it. */
function browser() {
  const jar = new Map<string, { value: string; path: string }>();
  async function visit(path: string, form?: Record<string, string>) {
    const res = await fetch(status().url + path, {
      method: form ? 'POST' : 'GET',
      headers: {
        Cookie: [...jar]
          .filter(([, cookie]) => path.startsWith(cookie.path))
          .map(([name, cookie]) => `${name}=${cookie.value}`)
          .join('; '),
      },
      redirect: 'manual',
      body: form && new URLSearchParams(form),
    });
    for (const line of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      const [, scope] = /; Path=([^;]+)/.exec(line)!;
      jar.set(name!, { value: value!, path: scope! });
    }
    return res;
  }
  const identity = () => visit('/api/door/identity', {});
  return {
    visit,
    identity,
    /** Sends the form that the page at this address shows. */
    async submitCode(address: string, name: string) {
      const html = await (await visit(address)).text();
      const [, action] = /<form method="post" action="([^"]+)"/.exec(html)!;
      const [, game] = /name="returnMatchId" value="([^"]+)"/.exec(html) ?? [];
      return visit(action!, {
        name,
        code: status().code,
        ...(game && { returnMatchId: game }),
      });
    },
    async connect() {
      const { token } = await (await identity()).json();
      const socket = new WebSocket(
        `${status().url.replace('http', 'ws')}/api/multiplayer/socket?matchId=second`,
        [...credentialProtocols(token)],
        {
          headers: {
            Cookie: [...jar]
              .filter(([, cookie]) => cookie.path === '/')
              .map(([name, cookie]) => `${name}=${cookie.value}`)
              .join('; '),
          },
        },
      );
      sockets.push(socket);
      await once(socket, 'open');
    },
  };
}

async function openLobby(matchId: string, roomCode: string) {
  await getDefaultMatchStore().createMatch({
    ...warmReconnectMeta,
    matchId,
    roomCode,
    status: 'lobby',
  });
  await expect(
    door.open({ address: at.address, matchId, roomCode }),
  ).resolves.toEqual({ ok: true });
}

/** The first evening: the host allows this browser once. */
async function remembered(name: string) {
  await openLobby('first', 'ABC234');
  const phone = browser();
  await phone.visit('/door/ask', { name });
  const [{ requestId }] = status().requests!;
  await expect(
    door.decide('first', { action: 'allow', requestId }),
  ).resolves.toEqual({ ok: true });
  expect((await phone.visit('/door/wait?game=first')).status).toBe(303);
  return phone;
}

const enter = {
  'Ask to Join': (phone: ReturnType<typeof browser>) =>
    phone.visit('/door/ask', { name: 'Bea', returnMatchId: 'second' }),
  'the picture code': (phone: ReturnType<typeof browser>) =>
    phone.submitCode(`/?code=${status().code}&game=second`, 'Bea'),
  'a typed code': (phone: ReturnType<typeof browser>) =>
    phone.submitCode('/', 'Bea'),
};
const ways = Object.keys(enter) as (keyof typeof enter)[];
const moments = ['lobby', 'battle', 'reopened battle'] as const;

it.each(ways.flatMap((way) => moments.map((moment) => ({ way, moment }))))(
  'ends the seat of a remembered browser that used $way, in the $moment',
  async ({ way, moment }) => {
    const phone = await remembered('Bea');
    await openLobby('second', 'GHJ789');
    expect((await enter[way](phone)).status).toBe(303);
    // Another guest with the same name, on a device the host never allowed.
    const other = browser();
    expect((await other.submitCode('/', 'Bea')).status).toBe(303);
    const ids = await Promise.all(
      [phone, other].map(
        async (guest): Promise<string> =>
          (await (await guest.identity()).json()).playerId,
      ),
    );
    if (moment !== 'lobby')
      await getDefaultMatchStore().updateMatchMeta('second', {
        status: 'active',
        roomCode: null,
        seats: warmReconnectMeta.seats!.map((seat, i) => ({
          ...seat,
          occupant: { playerId: ids[i]!, displayName: 'Bea' },
        })),
      });
    if (moment === 'reopened battle')
      await expect(door.open(second)).resolves.toEqual({ ok: true });
    await phone.connect();
    await other.connect();
    expect(status().guests.map((guest) => guest.connected)).toEqual([
      true,
      true,
    ]);

    const [{ deviceId }] = status().devices!;
    await expect(
      door.decide('second', { action: 'forget', deviceId }),
    ).resolves.toEqual({ ok: true });

    expect(status().devices).toEqual([]);
    expect(
      status().guests.map(({ playerId, connected }) => ({
        playerId,
        connected,
      })),
    ).toEqual([
      { playerId: ids[0], connected: false },
      { playerId: ids[1], connected: true },
    ]);
    expect((await phone.identity()).status).toBe(403);
    expect((await other.identity()).status).toBe(200);
  },
);

it('ties a returning seat to the browser once it uses the code again', async () => {
  await openLobby('second', 'GHJ789');
  const phone = browser();
  await phone.submitCode('/', 'Bea');
  const { playerId } = await (await phone.identity()).json();
  // The host remembers the same browser in another game, then comes back.
  await openLobby('first', 'ABC234');
  await phone.visit('/door/ask', { name: 'Bea' });
  const [{ requestId }] = status().requests!;
  await door.decide('first', { action: 'allow', requestId });
  await phone.visit('/door/wait?game=first');
  await door.open(second);

  expect(
    (
      await phone.visit('/door/return', {
        name: 'Bea',
        code: status().code,
        returnMatchId: 'second',
      })
    ).status,
  ).toBe(303);
  expect((await (await phone.identity()).json()).playerId).toBe(playerId);
  const [{ deviceId }] = status().devices!;
  await door.decide('second', { action: 'forget', deviceId });
  expect((await phone.identity()).status).toBe(403);
});

it('still admits a page that was opened before its form moved below /door/', async () => {
  await openLobby('second', 'GHJ789');
  const phone = browser();
  const joined = await phone.visit('/door', {
    name: 'Bea',
    code: status().code,
  });
  expect(joined.status).toBe(303);
  expect((await phone.identity()).status).toBe(200);
});

it.each(ways)(
  'brings a forgotten lobby guest back as a new player by %s',
  async (way) => {
    const phone = await remembered('Bea');
    await openLobby('second', 'GHJ789');
    await enter[way](phone);
    const { playerId } = await (await phone.identity()).json();
    const [{ deviceId }] = status().devices!;
    await door.decide('second', { action: 'forget', deviceId });

    await enter[way](phone);
    const [request] = status().requests!;
    if (request) {
      await door.decide('second', {
        action: 'allow',
        requestId: request.requestId,
      });
      await phone.visit('/door/wait?game=second');
    }
    const back = await phone.identity();
    expect(back.status).toBe(200);
    // The old seat stays with the old player until the host frees it.
    expect((await back.json()).playerId).not.toBe(playerId);
  },
);
