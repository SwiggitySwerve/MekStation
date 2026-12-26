/**
 * The door as the shared server wires it: the real listener on loopback, the
 * real socket credential check, and only the match runtime replaced. The door
 * gets an injected address list so it can bind loopback here.
 *
 * @jest-environment node
 */
import type { Server } from 'node:http';

import { once } from 'node:events';
import { request } from 'node:http';
import { WebSocket } from 'ws';

import * as sameHostGuard from '@/lib/api/sameHostGuard';
import { credentialProtocols } from '@/lib/multiplayer/socketCredentialProtocol';

import type { IHomeDoorOptions } from '../homeDoor';

import { createHomeDoor, type IHomeDoor } from '../homeDoor';

const { startMultiplayerHttpServer } = jest.requireActual(
  '../multiplayerHttpServer.js',
);

let server: Server;
let door: IHomeDoor;
let port: number;
const answered: string[] = [];
let serverSideClosed: Promise<unknown>;
const combat = jest.fn(
  async ({ socket }: { socket: WebSocket; sessionCurrent: () => boolean }) => {
    serverSideClosed = once(socket, 'close');
    socket.send('bound');
    return { connectionKey: 'k' };
  },
);
const campaign = jest.fn();

beforeAll(async () => {
  server = await startMultiplayerHttpServer({
    hostname: '127.0.0.1',
    port: 0,
    packaged: false,
    loadSameHostGuard: () => sameHostGuard,
    loadServerRuntime: () => ({
      getSQLiteService: () => ({ initialize: () => undefined }),
      bootstrapMultiplayerServer: async () => ({}),
      clearStaleE2EFaultSentinels: () => 0,
      bindMultiplayerSocketConnection: combat,
      bindCampaignSyncConnection: campaign,
      createCampaignSessionMembershipPort: () => ({}),
      attachHomeDoor: (options: IHomeDoorOptions) => {
        door = createHomeDoor({
          ...options,
          port: 0,
          listAddresses: () => [
            { name: 'lo', address: '127.0.0.1', netmask: '255.0.0.0' },
          ],
        });
      },
    }),
    handleRequest: async (
      req: { url: string },
      res: { end(body: string): void },
    ) => {
      answered.push(req.url);
      res.end('app');
    },
  });
  await new Promise((resolve) => server.once('listening', resolve));
  port = (server.address() as { port: number }).port;
});

afterAll(async () => {
  await door.close();
  await new Promise((resolve) => server.close(resolve));
});

function send(
  to: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<{ status: number; cookie: string; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port: to, method, path, headers, agent: false },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            cookie: (res.headers['set-cookie'] ?? [])
              .map((value) => value.split(';')[0])
              .join('; '),
            body: text,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

it('leaves the loopback listener as strict while the door is open', async () => {
  expect(door.status().open).toBe(false);
  await door.open({
    address: '127.0.0.1',
    matchId: 'match-1',
    roomCode: 'ABC234',
  });
  const home = await send(port, 'GET', '/api/health', {
    Host: '192.168.1.20',
  });
  expect(home.status).toBe(403);
  expect(answered).toEqual([]);
});

it('joins the guest’s socket to the match as the guest, and no other', async () => {
  const status = door.status();
  if (!status.open) throw new Error('closed');
  const joined = await send(
    status.port,
    'POST',
    '/door',
    { 'Content-Type': 'application/x-www-form-urlencoded' },
    `code=${status.code}&name=Robin`,
  );
  const identity = JSON.parse(
    (
      await send(status.port, 'POST', '/api/door/identity', {
        Cookie: joined.cookie,
      })
    ).body,
  ) as { token: string; playerId: string };

  const invite = await send(
    status.port,
    'GET',
    '/api/multiplayer/invites/ABC234',
    {
      Cookie: joined.cookie,
    },
  );
  expect(invite.status).toBe(404);
  expect(answered).toEqual([]);

  const first = await new Promise<string>((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${status.port}/api/multiplayer/socket?matchId=match-1`,
      [...credentialProtocols(identity.token)],
      { headers: { Cookie: joined.cookie } },
    );
    ws.on('message', (data) => {
      resolve(String(data));
      ws.close();
    });
    ws.on('error', reject);
  });
  expect(first).toBe('bound');
  // The server logs the close, and Jest refuses a log after the last test.
  await serverSideClosed;
  expect(combat).toHaveBeenCalledTimes(1);
  expect(combat.mock.calls[0]?.[0]).toMatchObject({
    matchId: 'match-1',
    verifiedPlayerId: identity.playerId,
  });
  expect(campaign).not.toHaveBeenCalled();

  // A dropped connection leaves the session alive. Replacing that session
  // must invalidate even a check the match saved before the old wire closed.
  const { sessionCurrent } = combat.mock.calls[0]![0];
  expect(sessionCurrent()).toBe(true);
  const replaced = await send(
    status.port,
    'POST',
    '/door',
    {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: joined.cookie,
    },
    `code=${status.code}&name=Robin`,
  );
  expect(replaced.status).toBe(303);
  expect(replaced.cookie).not.toBe(joined.cookie);
  expect(sessionCurrent()).toBe(false);
});
