/**
 * Once a battle has begun, the home door serves only its players: the real
 * door on loopback over a match database on disk.
 *
 * @jest-environment node
 */

import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';

import type { MatchStatus } from '@/types/multiplayer/MatchStatus';

import { BATTLE_STARTED } from '@/lib/multiplayer/homeDoorGame';
import { homeEntry, scanLink } from '@/lib/multiplayer/homeDoorStatus';
import {
  startRewindableDuel,
  WARM_RECONNECT_GUEST,
  warmReconnectMeta,
  WARM_RECONNECT_MATCH_ID as MATCH,
} from '@/lib/multiplayer/server/__tests__/warmReconnectMatch.test-helpers';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { credentialProtocols } from '@/lib/multiplayer/socketCredentialProtocol';

import { createHomeDoor, type IHomeDoor } from '../homeDoor';

const PAGE = '/multiplayer/lobby/ABC234';
const RECORD = `/api/door/record/${MATCH}/0`;
const IDENTITY = '/api/door/identity';

let root: string;
let file: string;
let store: DurableMatchStore;
let door: IHomeDoor;
let url: string;
let code: string;

async function openDoor(matchId = MATCH, campaignId?: string): Promise<void> {
  await door.close();
  const opened = await door.open({
    address: '127.0.0.1',
    matchId,
    roomCode: 'ABC234',
    campaignId,
  });
  const status = door.status();
  if (!opened.ok || !status.open) throw new Error('the door is closed');
  ({ url, code } = status);
}

/** The same browser: its cookies are sent along. */
const ask = (at: string, cookie = '', method = 'GET'): Promise<Response> =>
  fetch(url + at, { method, headers: { cookie }, redirect: 'manual' });

const enter = (name: string, cookie = ''): Promise<Response> =>
  fetch(`${url}/door`, {
    method: 'POST',
    headers: { cookie },
    body: new URLSearchParams({ code, name }),
    redirect: 'manual',
  });

/** Types the right code and returns the browser's cookies. */
async function cookieOf(name: string, earlier?: string): Promise<string> {
  const reply = await enter(name, earlier);
  expect(reply.status).toBe(303);
  return reply.headers
    .getSetCookie()
    .map((one) => one.split(';')[0])
    .join('; ');
}

async function playerOf(cookie: string): Promise<string> {
  const reply = await ask(IDENTITY, cookie, 'POST');
  expect(reply.status).toBe(200);
  return ((await reply.json()) as { playerId: string }).playerId;
}

/** Moves the battle on, with this player in its second seat. */
function setBattle(status: MatchStatus, playerId: string): void {
  store
    .getDatabase()
    .prepare(
      `UPDATE mp_matches SET status = ?, meta_json = json_set(meta_json,
         '$.status', ?, '$.seats[1].occupant.playerId', ?) WHERE match_id = ?`,
    )
    .run(status, status, playerId, MATCH);
}

/**
 * The page, and an answer about the signed record, as a player gets them. This
 * battle never gets an end, so its record is not passed on yet.
 */
async function expectServed(cookie: string): Promise<void> {
  const bookmark = await ask(PAGE, cookie);
  expect(bookmark.headers.get('location')).toBe(PAGE + '?game=' + MATCH);
  expect(
    await (await ask(bookmark.headers.get('location')!, cookie)).text(),
  ).toBe('app');
  const record = await ask(RECORD, cookie);
  await expect(record.json()).resolves.toMatchObject({
    kind: 'refused',
    reason: 'hidden-information',
  });
}

async function expectTurnedAway(reply: Response): Promise<void> {
  expect(reply.status).toBe(409);
  expect(reply.headers.getSetCookie()).toEqual([]);
  expect(await reply.text()).toContain(BATTLE_STARTED);
}

const keptGuests = (): unknown =>
  store
    .getDatabase()
    .prepare('SELECT count(*) FROM mp_home_guests')
    .pluck()
    .get();

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'home-door-players-'));
  file = path.join(root, 'matches.db');
  store = new DurableMatchStore({ path: file });
  _setDefaultMatchStoreForTests(store);
  // The record is the match log alone; the journal is not in it.
  _setCombatJournalAuthorityModeForTests('off');
  // Only its record is needed: a host left connected outlives this file.
  (await startRewindableDuel(store, false)).host.stopServing();
  _setCombatJournalAuthorityModeForTests(null);
  setBattle('lobby', 'nobody');
  door = makeDoor();
  await openDoor();
});

function makeDoor(): IHomeDoor {
  const sockets = new WebSocketServer({ noServer: true });
  return createHomeDoor({
    port: 0,
    listAddresses: () => [
      { name: 'lo-test', address: '127.0.0.1', netmask: '255.0.0.0' },
    ],
    handleRequest: async (_req, res) => void res.end('app'),
    acceptSocket: (request, socket, head) =>
      sockets.handleUpgrade(request, socket, head, () => undefined),
  });
}

afterEach(async () => {
  await door.close();
  _resetDefaultMatchStore();
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
});

it('takes the same cookie, page and socket back on a fresh listener and database handle', async () => {
  const robin = await cookieOf('Robin');
  const playerId = await playerOf(robin);
  setBattle('active', playerId);
  await expectServed(robin);
  const before = store
    .getDatabase()
    .prepare('SELECT * FROM mp_home_guests')
    .all();
  await openDoor();
  expect(await playerOf(robin)).toBe(playerId);
  await expectServed(robin);

  await door.close();
  store.close();
  store = new DurableMatchStore({ path: file });
  _setDefaultMatchStoreForTests(store);
  door = makeDoor();
  await openDoor();
  expect(door.status()).toMatchObject({
    guests: [{ playerId, displayName: 'Robin', connected: false }],
  });
  await expectServed(robin);
  const reply = await ask(IDENTITY, robin, 'POST');
  expect(reply.status).toBe(200);
  expect(reply.headers.getSetCookie()).toEqual([]);
  const identity = await reply.json();
  expect(identity.playerId).toBe(playerId);
  const socket = new WebSocket(
    url.replace('http:', 'ws:') + '/api/multiplayer/socket?matchId=' + MATCH,
    [...credentialProtocols(identity.token)],
    { headers: { cookie: robin } },
  );
  await once(socket, 'open');
  expect(door.status()).toMatchObject({
    guests: [{ playerId, connected: true }],
  });
  socket.close();
  expect(
    store.getDatabase().prepare('SELECT * FROM mp_home_guests').all(),
  ).toEqual(before);
});

it('refuses an unknown, expired or other game session even under the right cookie name', async () => {
  const robin = await cookieOf('Robin');
  const name = robin.split('=')[0];
  await store.createMatch({ ...warmReconnectMeta, matchId: 'another' });
  await openDoor('another', 'camp-1');
  const elsewhere = await cookieOf('Robin');
  await openDoor();
  store
    .getDatabase()
    .prepare('UPDATE mp_home_guests SET last_joined_at = ? WHERE match_id = ?')
    .run(new Date(Date.now() - 60 * 86400000).toISOString(), MATCH);
  for (const cookie of [
    robin,
    name + '=' + 'a'.repeat(43),
    name + '=' + elsewhere.split('=')[1],
  ]) {
    expect((await ask(IDENTITY, cookie, 'POST')).status).toBe(403);
    expect((await ask(PAGE, cookie)).status).toBe(403);
  }
});

it('turns away who took no seat, and a stranger with the right code', async () => {
  const robin = await cookieOf('Robin');
  const eve = await cookieOf('Eve');
  await expectServed(eve);
  setBattle('active', await playerOf(robin));

  // Eve is still inside when the battle begins.
  for (const at of ['/', PAGE, RECORD, '/api/door/game'])
    await expectTurnedAway(await ask(at, eve));
  await expectTurnedAway(await ask(IDENTITY, eve, 'POST'));
  await expectTurnedAway(await enter('Eve', eve));
  const kept = keptGuests();
  await expectTurnedAway(await enter('Mallory'));
  // Nobody new is remembered, so they cannot use up the door's eight places.
  expect(keptGuests()).toBe(kept);
  await expectServed(robin);
});

it('takes back a player whose seat the computer got', async () => {
  let robin = await cookieOf('Robin');
  const eve = await cookieOf('Eve');
  // Robin is the one who sat in the second seat when the battle began.
  const db = store.getDatabase();
  db.prepare('UPDATE mp_home_guests SET player_id = ? WHERE player_id = ?').run(
    WARM_RECONNECT_GUEST,
    await playerOf(robin),
  );
  setBattle('active', 'nobody');
  db.prepare(
    `UPDATE mp_matches SET meta_json = json_set(meta_json,
       '$.seats[1].kind', 'ai', '$.seats[1].occupant', NULL) WHERE match_id = ?`,
  ).run(MATCH);

  await openDoor();
  robin = await cookieOf('Robin', robin);
  expect(await playerOf(robin)).toBe(WARM_RECONNECT_GUEST);
  await expectServed(robin);
  await expectTurnedAway(await enter('Eve', eve));
});

it('still answers the players alone about the record when the battle is over', async () => {
  const robin = await cookieOf('Robin');
  const eve = await cookieOf('Eve');
  setBattle('completed', await playerOf(robin));

  await expectServed(robin);
  await expectTurnedAway(await ask(RECORD, eve));
  await expectTurnedAway(await enter('Mallory'));
});

it('takes anybody with the code into a co-op campaign, running or not', async () => {
  await store.createMatch({ ...warmReconnectMeta, matchId: 'session-1' });
  await openDoor('session-1', 'camp-1');
  const kim = await cookieOf('Kim');
  expect((await ask('/gameplay/campaigns/camp-1', kim)).status).toBe(200);
  await expect(
    (await ask('/api/door/game', kim)).json(),
  ).resolves.toMatchObject({ kind: 'campaign', matchId: 'session-1' });
});

it('keeps a running battle isolated when a waiting lobby reuses its code', async () => {
  await store.updateMatchMeta(MATCH, { roomCode: 'ABC234' });
  const held = await cookieOf('Robin');
  const invite = '/api/multiplayer/invites/ABC234';
  expect(await (await ask(invite, held)).json()).toMatchObject({
    matchId: MATCH,
    status: 'lobby',
  });
  setBattle('active', await playerOf(held));
  await store.updateMatchMeta(MATCH, { roomCode: null });
  await store.createMatch({
    ...warmReconnectMeta,
    matchId: 'waiting',
    status: 'lobby',
    roomCode: 'ABC234',
  });
  expect((await store.getMatchByRoomCode('ABC234'))?.matchId).toBe('waiting');
  expect((await ask(invite, held)).status).toBe(404);
  expect(await (await ask(IDENTITY, held, 'POST')).json()).toMatchObject({
    matchId: MATCH,
  });
});

it.each([
  { roomCode: 'DEF567', restart: true },
  { roomCode: 'ABC234', restart: true },
  { roomCode: 'ABC234', restart: false },
])(
  'checks a saved lobby link before opening another battle ($roomCode, restart $restart)',
  async ({ roomCode, restart }) => {
    await store.updateMatchMeta(MATCH, { roomCode: 'ABC234' });
    const saved = scanLink(url, code, MATCH).slice(url.length);
    const legacyQr = '/?code=' + code;
    const a = await cookieOf('Robin');
    setBattle('active', await playerOf(a));
    await store.updateMatchMeta(MATCH, { roomCode: null });
    const bId = 'd49117e4-8e91-4315-809f-b3c19c1219b0';
    await store.createMatch({
      ...warmReconnectMeta,
      matchId: bId,
      status: 'lobby',
      roomCode,
    });
    const bind = async (roomCode: string) => {
      await door.open({ address: '127.0.0.1', matchId: bId, roomCode });
      const status = door.status();
      if (!status.open) throw new Error('closed');
      ({ url, code } = status);
    };
    await bind(roomCode);
    const bQr = scanLink(url, code, bId).slice(url.length);
    const b = await cookieOf('Robin');
    const newPlayer = await playerOf(b);
    await store.updateMatchMeta(bId, {
      status: 'active',
      roomCode: null,
      seats: warmReconnectMeta.seats!.map((s, i) =>
        i === 1
          ? { ...s, occupant: { playerId: newPlayer, displayName: 'Robin' } }
          : s,
      ),
    });
    if (restart) await bind(bId);
    else
      expect(
        await door.open({ resume: true, matchId: bId, roomCode: bId }),
      ).toEqual({ ok: true });
    const cookies = a + '; ' + b;
    expect(await playerOf(cookies)).toBe(newPlayer);
    const response = await ask(PAGE, cookies);
    expect(response.status).toBe(409);
    expect(response.headers.get('location')).toBeNull();
    const choice = await response.text();
    expect(choice).toContain('Open the Current Game');
    const link = choice.match(/href="([^"]+)">Open the Current Game/)?.[1];
    if (!link) throw new Error('No way to open the second game');
    expect(await (await ask(link, cookies)).text()).toBe('app');
    expect((await ask(link, a)).status).toBe(403);
    // Earlier releases kept the session without recording the lobby code.
    // That cookie might belong to this very link, even if B alone has a code.
    const upgraded = a.split(';')[0] + '; ' + b;
    const current = '/multiplayer/lobby/' + roomCode;
    // The browser sends lobby cookies only on the lobby path. A legacy QR
    // never recorded a game ID and the original listener's code has expired.
    for (const jar of [cookies, upgraded]) {
      const atRoot = jar
        .split('; ')
        .filter((c) => !c.startsWith('mekstation_door_lobby_'))
        .join('; ');
      for (const path of [
        saved,
        legacyQr,
        '/',
        '/multiplayer',
        '/?game=' + MATCH,
      ]) {
        const other = await ask(path, atRoot);
        expect({ path, status: other.status }).toEqual({ path, status: 409 });
        expect(other.headers.get('location')).toBeNull();
        expect(await other.text()).toContain('Open the Current Game');
      }
      for (const path of [bQr, '/?game=' + bId]) {
        const same = await ask(path, atRoot);
        expect(same.status).toBe(303);
        expect(
          await (await ask(same.headers.get('location')!, jar)).text(),
        ).toBe('app');
      }
    }
    expect((await ask(legacyQr, b)).status).toBe(303);
    const oldLink = await ask(current, upgraded);
    expect(oldLink.status).toBe(409);
    expect(await oldLink.text()).toContain('Open the Current Game');
    // One matching association is enough, even with other codes in this browser.
    const correct = await ask(current, current === PAGE ? b : cookies);
    expect(correct.headers.get('location')).toBe(link);
    expect(await (await ask(link, cookies)).text()).toBe('app');
    const legacy = await ask(current, b.split(';')[0]);
    expect(legacy.headers.get('location')).toBeNull();
    expect(await legacy.text()).toContain('Open the Current Game');
  },
);

it('prior lobby observers cannot fill returning player places after a restart', async () => {
  const observers: string[] = [];
  for (let i = 0; i < 8; i++) observers.push(await cookieOf('Visitor ' + i));
  await openDoor();
  const robin = await cookieOf('Robin');
  const seat = await playerOf(robin);
  setBattle('active', seat);
  await openDoor();
  for (const visitor of observers) {
    await ask('/?code=ABC23456', visitor);
    expect((await ask(IDENTITY, visitor, 'POST')).status).toBe(409);
    const ws = new WebSocket(
      url.replace('http:', 'ws:') + '/api/multiplayer/socket?matchId=' + MATCH,
      { headers: { cookie: visitor } },
    );
    const [, response] = await once(ws, 'unexpected-response');
    expect(response.statusCode).toBe(403);
    response.resume();
  }
  expect(await playerOf(robin)).toBe(seat);
});

function formGame(html: string): string {
  expect(html).toContain('action="/door/return"');
  const id = html.match(/name="returnMatchId" value="([\w-]+)"/)?.[1];
  if (!id) throw new Error('Form lost the game on offer');
  return id;
}

const submitReturn = (returnMatchId: string, entered = code, cookie = '') =>
  fetch(url + '/door/return', {
    method: 'POST',
    headers: { cookie },
    redirect: 'manual',
    body: new URLSearchParams({ code: entered, name: 'Robin', returnMatchId }),
  });

it('keeps the chosen game on How to Rejoin even if the open game changed', async () => {
  const visitor = await cookieOf('Robin');
  setBattle('active', 'another-player');
  const selected = 'd61952a7-49e4-4be6-924a-cff0968b8527';
  for (const target of [
    homeEntry(selected),
    scanLink('', code, selected),
    PAGE + '?game=' + selected,
    '/multiplayer/lobby/' + selected,
  ]) {
    const response = await ask(target, visitor);
    expect(response.status).toBe(409);
    const html = await response.text();
    expect(html).toContain('How to Rejoin');
    expect(formGame(html)).toBe(selected);
  }
});

it.each(['scan', 'visitor', 'first visit'])(
  'keeps a chosen game from a %s through a retry and listener switch',
  async (kind) => {
    const visitor = await cookieOf('Visitor');
    setBattle('active', 'another-player');
    const page =
      kind === 'scan'
        ? await ask(scanLink(url, code, MATCH).slice(url.length))
        : kind === 'visitor'
          ? await ask(homeEntry(MATCH), visitor)
          : await enter('Robin');
    expect(page.status).toBe(kind === 'scan' ? 200 : 409);
    const chosen = formGame(await page.text());
    expect(chosen).toBe(MATCH);
    const retry = await submitReturn(chosen, 'wrong');
    expect(retry.status).toBe(401);
    const retried = formGame(await retry.text());
    expect(retried).toBe(MATCH);
    const other = 'd49117e4-8e91-4315-809f-b3c19c1219b0';
    await store.updateMatchMeta(MATCH, { roomCode: null });
    await store.createMatch({
      ...warmReconnectMeta,
      matchId: other,
      status: 'lobby',
      roomCode: 'ABC234',
    });
    await openDoor(other);
    const blair = await cookieOf('Blair');
    const saved = store.homeGuests.list(other);
    const refused = await submitReturn(retried, code, blair);
    expect(refused.status).toBe(412);
    expect(refused.headers.getSetCookie()).toEqual([]);
    expect(await refused.text()).toContain('Open the Current Game');
    expect(store.homeGuests.list(other)).toEqual(saved);
  },
);

it('Open the Current Game keeps the game on offer if the host switches again', async () => {
  const stale = await submitReturn('previous-game');
  expect(stale.status).toBe(412);
  const choice = (await stale.text()).match(
    /href="([^"]+)">Open the Current Game/,
  )?.[1];
  if (!choice) throw new Error('Missing current game choice');
  const offered = async () => {
    const form = await ask(choice);
    expect(form.status).toBe(200);
    return formGame(await form.text());
  };
  expect(await offered()).toBe(MATCH);
  const changed = 'd49117e4-8e91-4315-809f-b3c19c1219b0';
  await store.updateMatchMeta(MATCH, { roomCode: null });
  await store.createMatch({
    ...warmReconnectMeta,
    matchId: changed,
    status: 'lobby',
    roomCode: 'ABC234',
  });
  await openDoor(changed);
  const after = await offered();
  expect(after).toBe(MATCH);
  const retry = await submitReturn(after);
  expect(retry.status).toBe(412);
  expect(await retry.text()).toContain('href="' + homeEntry(changed) + '"');
  expect(store.homeGuests.list(changed)).toEqual([]);
});

it('the successful redirect and the unavailable bookmark both keep the selected game', async () => {
  const id = 'd49117e4-8e91-4315-809f-b3c19c1219b0';
  await store.updateMatchMeta(MATCH, { roomCode: null });
  await store.createMatch({
    ...warmReconnectMeta,
    matchId: id,
    status: 'lobby',
    roomCode: 'ABC234',
  });
  await openDoor(id);
  const offer = await submitReturn(MATCH);
  const choice = (await offer.text()).match(
    /href="([^"]+)">Open the Current Game/,
  )?.[1];
  if (!choice) throw new Error('Missing choice');
  const retry = await submitReturn(
    formGame(await (await ask(choice)).text()),
    'wrong',
  );
  const joined = await submitReturn(formGame(await retry.text()));
  expect(joined.status).toBe(303);
  const target = joined.headers.get('location')!;
  expect(target).toBe(PAGE + '?game=' + id);
  const unavailable = await ask(target);
  expect(unavailable.status).toBe(403);
  expect(await unavailable.text()).toContain('href="' + homeEntry(id) + '"');
});
