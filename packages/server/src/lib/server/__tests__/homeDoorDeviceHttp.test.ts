/** @jest-environment node */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { createMocks } from 'node-mocks-http';

import {
  DEVICE_PICKUP_MS,
  DEVICE_REQUEST_MS,
} from '@/lib/multiplayer/homeDoorDevices';
import { readHomeEntry } from '@/lib/multiplayer/homeDoorStatus';
import { InMemoryHomeGuestBook } from '@/lib/multiplayer/server/homeGuestBook';

import { deviceRequest, deviceRoute } from '../homeDoorDeviceHttp';
import { createDeviceRequests } from '../homeDoorDevices';
import { createDoorGuests } from '../homeDoorGuests';

jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({
    getMatchMeta: async (matchId: string) => ({
      matchId,
      status: matchId === 'lobby' ? 'lobby' : 'active',
    }),
  }),
}));

function openGame(matchId: string, campaignId?: string) {
  const book = new InMemoryHomeGuestBook();
  const game = { matchId, roomCode: matchId, campaignId };
  const guests = createDoorGuests({ matchId, book });
  const devices = createDeviceRequests(game, guests, book, () => true);

  async function visit(url: string, cookie = '', form?: URLSearchParams) {
    const { req, res } = createMocks<IncomingMessage, ServerResponse>({
      method: form ? 'POST' : 'GET',
      url,
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(deviceRoute(req)).toBe(true);
    if (form) req.once('async_iterator', () => req.send(form.toString()));
    await deviceRequest({ game, guests, devices }, req, res, 'fixture');
    return res;
  }
  return {
    devices,
    guests,
    visit,
    ask(selected?: string) {
      const form = new URLSearchParams({ name: 'Bea' });
      if (selected) form.set('returnMatchId', selected);
      return visit('/door/ask', '', form);
    },
  };
}

afterEach(() => jest.restoreAllMocks());

it.each(['pending', 'expired', 'declined', 'host switched', 'cookie lost'])(
  'keeps the selected battle on the return link when the wait is %s',
  async (state) => {
    const first = openGame('battle-A');
    const other = openGame('battle-B');
    const start = await first.ask('battle-A');
    expect(start.statusCode).toBe(303);
    const cookies = start.getHeader('set-cookie');
    if (!Array.isArray(cookies)) throw new Error('Missing request cookies');
    const cookie = cookies.map((line) => line.split(';')[0]).join('; ');
    const wait = String(start.getHeader('location'));
    const [request] = first.devices.status().requests;
    if (!request) throw new Error('Missing device request');
    if (state === 'expired')
      jest.spyOn(Date, 'now').mockReturnValue(Date.now() + DEVICE_REQUEST_MS);
    if (state === 'declined')
      await first.devices.decide({
        action: 'decline',
        requestId: request.requestId,
      });
    const active = state === 'host switched' ? other : first;
    const check = jest.spyOn(active.devices, 'check');
    const page = await active.visit(
      wait,
      state === 'cookie lost' ? '' : cookie,
    );
    expect(page.statusCode).toBe(state === 'pending' ? 200 : 403);
    if (state === 'host switched') expect(check).not.toHaveBeenCalled();
    const link = /<a href="([^"]+)"/.exec(page._getData())?.[1];
    expect(link).toBe('/?game=battle-A');
    const selected = readHomeEntry(link!.slice(1))?.matchId;
    expect((await first.ask(selected)).statusCode).toBe(303);
    const retry = await other.ask(selected);
    expect(retry.statusCode).toBe(412);
    expect(other.devices.status().requests).toEqual([]);
    // Only an explicit choice of the current game can leave the old battle.
    const choice = /<a href="([^"]+)">Open the Current Game/.exec(
      retry._getData(),
    )?.[1];
    expect(choice).toBe('/?game=battle-B');
    const confirmed = readHomeEntry(choice!.slice(1))?.matchId;
    const changed = await other.ask(confirmed);
    expect(changed.statusCode).toBe(303);
    expect(changed.getHeader('location')).toBe('/door/wait?game=battle-B');
    expect(other.devices.status().requests).toHaveLength(1);
  },
);

it.each(['lobby', 'campaign'] as const)(
  'keeps one place for the same friend after missing pickup in a %s',
  async (kind) => {
    const { devices, guests } = openGame(
      kind,
      kind === 'campaign' ? 'campaign-a' : undefined,
    );
    const visit = {
      kind: 'mekstation',
      displayName: 'Bea',
      proof: 'fixture',
    } as const;
    const pending = await devices.request(visit);
    if (pending.kind !== 'waiting')
      throw new Error('Expected a pending request');
    const [{ requestId }] = devices.status().requests;
    expect(await devices.decide({ action: 'allow', requestId })).toEqual({
      ok: true,
    });
    const [reserved] = guests.all();
    expect(reserved.displayName).toBe('Bea');
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + DEVICE_PICKUP_MS);
    expect(devices.check(pending.ticket, visit.kind).kind).toBe('refused');
    const retry = await devices.request(visit);
    if (retry.kind !== 'joined') throw new Error('Expected to join');
    expect(guests.guestOf(retry.session)?.playerId).toBe(reserved.playerId);
    expect(guests.all()).toEqual([reserved]);
    expect(devices.status().devices).toHaveLength(1);
    expect(devices.status().requests).toEqual([]);
  },
);

it.each(['timely', 'missed'])(
  'keeps the eighth place on %s pickup without replacing anyone already admitted',
  async (when) => {
    const { devices, guests, ask, visit } = openGame('lobby');
    const others = await Promise.all(
      Array.from({ length: 7 }, () => guests.admit('Bea')),
    );
    const first = await ask('lobby');
    const cookies = first.getHeader('set-cookie');
    if (!Array.isArray(cookies)) throw new Error('Expected a waiting page');
    const cookie = cookies.map((line) => line.split(';')[0]).join('; ');
    const wait = String(first.getHeader('location'));
    const [{ requestId }] = devices.status().requests;
    expect(await devices.decide({ action: 'allow', requestId })).toEqual({
      ok: true,
    });
    const original = guests.all();
    expect(original).toHaveLength(8);
    const again = () =>
      visit(
        '/door/ask',
        cookie,
        new URLSearchParams({ name: 'Bea', returnMatchId: 'lobby' }),
      );
    if (when === 'missed') {
      jest.spyOn(Date, 'now').mockReturnValue(Date.now() + DEVICE_PICKUP_MS);
      expect((await visit(wait, cookie)).statusCode).toBe(403);
    }
    const joined =
      when === 'missed' ? await again() : await visit(wait, cookie);
    expect(joined.statusCode).toBe(303);
    expect(joined.getHeader('location')).toBe('/multiplayer/lobby/lobby');
    const full = await again();
    expect(full.statusCode).toBe(503);
    expect(full._getData()).toContain('No more players can join.');
    expect(full._getData()).not.toContain('two minutes');
    expect(guests.all()).toEqual(original);
    for (const other of others) {
      if (!other) throw new Error('Expected all seven earlier guests');
      expect(guests.guestOf(other.session)).toBe(other.guest);
    }
  },
);

it('reissues only the requesting device’s uncollected place when two guests use the same name', async () => {
  const { devices, guests } = openGame('lobby');
  const ask = (proof: string) =>
    devices.request({ kind: 'mekstation', displayName: 'Bea', proof });
  const approve = async (proof: string) => {
    const pending = await ask(proof);
    if (pending.kind !== 'waiting') throw new Error('Expected a request');
    const [{ requestId }] = devices.status().requests;
    expect(await devices.decide({ action: 'allow', requestId })).toEqual({
      ok: true,
    });
    return pending.ticket;
  };
  const first = await approve('first');
  const second = await approve('second');
  const places = guests.all();
  expect(places).toHaveLength(2);
  const retry = await ask('second');
  if (retry.kind !== 'joined') throw new Error('Expected a place');
  expect(guests.guestOf(retry.session)?.playerId).toBe(places[1].playerId);
  expect(devices.check(second, 'mekstation').kind).toBe('refused');
  const collected = devices.check(first, 'mekstation');
  if (collected.kind !== 'joined') throw new Error('Expected first pickup');
  expect(guests.guestOf(collected.session)?.playerId).toBe(places[0].playerId);
  expect(guests.all()).toEqual(places);
});
