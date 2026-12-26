/**
 * Once a battle has begun, the home door serves only its players: the real
 * door on loopback over a match database on disk.
 *
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { MatchStatus } from '@/types/multiplayer/MatchStatus';

import { BATTLE_STARTED } from '@/lib/multiplayer/homeDoorGame';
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
  expect(await (await ask(PAGE, cookie)).text()).toBe('app');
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
  door = createHomeDoor({
    port: 0,
    listAddresses: () => [
      { name: 'lo-test', address: '127.0.0.1', netmask: '255.0.0.0' },
    ],
    handleRequest: async (_req, res) => void res.end('app'),
    acceptSocket: () => undefined,
  });
  await openDoor();
});

afterEach(async () => {
  await door.close();
  _resetDefaultMatchStore();
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
});

it('takes a player back after the door was opened again and after a restart', async () => {
  let robin = await cookieOf('Robin');
  const playerId = await playerOf(robin);
  setBattle('active', playerId);
  await expectServed(robin);

  await openDoor();
  robin = await cookieOf('Robin', robin);
  expect(await playerOf(robin)).toBe(playerId);
  await expectServed(robin);

  await door.close();
  store.close();
  store = new DurableMatchStore({ path: file });
  _setDefaultMatchStoreForTests(store);
  await openDoor();
  robin = await cookieOf('Robin', robin);
  expect(await playerOf(robin)).toBe(playerId);
  await expectServed(robin);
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
