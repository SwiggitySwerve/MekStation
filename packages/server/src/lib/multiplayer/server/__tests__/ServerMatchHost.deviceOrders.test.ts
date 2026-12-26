/**
 * @jest-environment node
 * @spec docs/OPEN-WORK.md R5
 *
 * Hold a real order in the match queue while its seat goes away. An ordinary
 * disconnect must preserve it. Moving the seat must cancel it, close the old
 * wire and end the old cookie before the replacement can play.
 */
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';

import { connect, type IClientWebSocket } from '@/lib/multiplayer/client';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { createHomeDoor } from '@/lib/server/homeDoor';
import { seatCookies } from '@/lib/server/homeDoorCookies';
import { createDoorGuests } from '@/lib/server/homeDoorGuests';
import { GameEventType, GameStatus } from '@/types/gameplay';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import {
  _setDefaultMatchStoreForTests,
  _resetDefaultMatchStore,
} from '../getDefaultMatchStore';
import { InMemoryHomeGuestBook } from '../homeGuestBook';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import { agreeing, counts } from './recoveryDuel.test-helpers';
import {
  endWarmReconnectCase,
  installWarmReconnectEnvironment,
} from './warmReconnectEnvironment.test-helpers';
import {
  startRewindableDuel,
  WARM_RECONNECT_MATCH_ID as matchId,
} from './warmReconnectMatch.test-helpers';
import { createWarmReconnectFiles } from './warmReconnectStorage.test-helpers';

installWarmReconnectEnvironment();
jest.setTimeout(30000);

const address = '127.0.0.1';
const game = { matchId, roomCode: matchId };
const cookies = (lines: string[]) =>
  lines.map((line) => line.split(';')[0]).join('; ');

it.each([
  { change: 'a seat transfer', transferred: true },
  { change: 'a lost connection alone', transferred: false },
])('checks the waiting concession after $change', async ({ transferred }) => {
  const files = await createWarmReconnectFiles();
  const store = files.store();
  _setDefaultMatchStoreForTests(store);
  _setCombatJournalAuthorityModeForTests('enabled');
  const wss = new WebSocketServer({ noServer: true });
  let serverWire: WebSocket;
  const door = createHomeDoor({
    port: 0,
    listAddresses: () => [{ name: 'lo', address, netmask: '255.0.0.0' }],
    handleRequest: async (_, res) => {
      res.end();
    },
    acceptSocket: (req, socket, head, id, _token, sessionCurrent) =>
      wss.handleUpgrade(req, socket, head, (wire) => {
        serverWire = wire;
        void bindMultiplayerSocketConnection({
          socket: wire,
          logger: {
            log: () => undefined,
            warn: console.warn,
            error: console.error,
          },
          matchId: id,
          verifiedPlayerId: playerId,
          sessionCurrent,
          registry: { getOrCreate: async () => host },
        });
      }),
  });
  const release = Promise.withResolvers<void>();
  // Start with a guest who came in by code before the match began.
  const book = new InMemoryHomeGuestBook();
  const original = await createDoorGuests({ matchId, book }).admit('Bea');
  if (!original) throw new Error('Guest could not join');
  const { playerId } = original.guest;
  const { host } = await startRewindableDuel(store, true, playerId);
  const clients: ReturnType<typeof connect>[] = [];
  try {
    store.homeGuests.keep(matchId, book.findPlayer(matchId, playerId)!);
    jest.spyOn(getMatchHostRegistry(), 'get').mockReturnValue(host);
    expect(await door.open({ address, ...game })).toEqual({ ok: true });
    const status = door.status();
    if (!status.open) throw new Error('Door did not open');
    const at = address + ':' + status.port;
    const visit = (
      path: string,
      Cookie: string,
      method = 'POST',
      body?: URLSearchParams,
    ) =>
      fetch('http://' + at + path, {
        method,
        headers: { Cookie },
        redirect: 'manual',
        body,
      });
    const identity = (cookie: string) => visit('/api/door/identity', cookie);
    async function play(Cookie: string) {
      const { token, playerId: id } = await (await identity(Cookie)).json();
      expect(id).toBe(playerId);
      let wire!: WebSocket;
      const client = connect(
        'ws://' + at + '/api/multiplayer/socket',
        matchId,
        { playerId, token },
        {
          reconnect: false,
          socketFactory(url, protocols) {
            wire = new WebSocket(url, protocols, { headers: { Cookie } });
            return wire as unknown as IClientWebSocket;
          },
        },
      );
      clients.push(client);
      await new Promise<void>((resolve, reject) => {
        client.on('ready', () => resolve());
        client.on('error', reject);
        wire.once('close', () => reject(new Error('Closed before ready')));
      });
      expect(host.isPlayerConnected(playerId)).toBe(true);
      return { client, wire };
    }
    const held = cookies(seatCookies(game, original.session));
    const old = await play(held);
    const before = (await store.getEvents(matchId)).length;
    const entered = Promise.withResolvers<void>();
    const blocker = host['queueCommand'](async () => {
      entered.resolve();
      await release.promise;
    });
    await entered.promise;
    const handle = host.handleIntent;
    function queueConcession(client: ReturnType<typeof connect>) {
      const queued = Promise.withResolvers<string>();
      jest.spyOn(host, 'handleIntent').mockImplementationOnce((...args) => {
        const pending = handle(...args);
        queued.resolve(args[0].intentId!);
        return pending;
      });
      client.send({ kind: 'Concede', side: 'opponent' });
      return queued.promise;
    }
    const intentId = await queueConcession(old.client);
    expect(intentId).toBeTruthy();
    const closed = once(old.wire, 'close');
    // Simulate a stalled graceful close. The listener must still tear down TCP.
    if (transferred)
      jest.spyOn(serverWire!, 'close').mockImplementationOnce(() => undefined);
    host.detachSocket(serverWire!);
    expect(host.isPlayerConnected(playerId)).toBe(false);
    let replacement: string | undefined;
    if (transferred) {
      const ask = await visit(
        '/door/ask',
        '',
        'POST',
        new URLSearchParams({ name: 'New phone' }),
      );
      const ticket = cookies(ask.headers.getSetCookie());
      const pending = door.status();
      const request = pending.open && pending.requests?.[0];
      if (!request) throw new Error('Missing request');
      expect(old.wire.readyState).toBe(WebSocket.OPEN);
      const decision = door.decide(matchId, {
        action: 'allow',
        requestId: request.requestId,
        playerId,
      });
      await Promise.race([
        closed,
        decision.then((r) => {
          throw new Error(JSON.stringify(r));
        }),
      ]);
      expect((await identity(held)).status).toBe(403);
      const wait = () => visit('/door/wait', ticket, 'GET');
      expect((await wait()).status).toBe(200);
      release.resolve();
      expect(await decision).toEqual({ ok: true });
      const granted = await wait();
      expect(granted.status).toBe(303);
      replacement = cookies(granted.headers.getSetCookie());
    } else {
      old.wire.terminate();
      await closed;
      expect((await identity(held)).status).toBe(200);
      release.resolve();
    }
    await blocker;
    await host.whenIdle();
    expect(host.getSessionForTests().currentState.status).toBe(
      transferred ? GameStatus.Active : GameStatus.Completed,
    );
    const added = (await store.getEvents(host.matchId)).slice(before);
    expect(added.map((event) => event.type)).toEqual([
      transferred ? GameEventType.PlayerDeviceChanged : GameEventType.GameEnded,
    ]);
    expect(await counts(store, host)).toEqual(agreeing(before + 1));
    expect(await store.getCommandReceipt(matchId, intentId)).toEqual(
      transferred ? null : expect.objectContaining({ commandId: intentId }),
    );
    if (replacement) {
      const fresh = await play(replacement);
      expect(await queueConcession(fresh.client)).not.toBe(intentId);
      await host.whenIdle();
      expect(host.getSessionForTests().currentState.status).toBe(
        GameStatus.Completed,
      );
      expect(await counts(store, host)).toEqual(agreeing(before + 2));
    }
  } finally {
    release.resolve();
    for (const client of clients) client.close();
    await door.close();
    await new Promise<void>((done) => wss.close(() => done()));
    await host.whenIdle();
    host.stopServing();
    jest.restoreAllMocks();
    _resetDefaultMatchStore();
    await endWarmReconnectCase(files);
  }
});
