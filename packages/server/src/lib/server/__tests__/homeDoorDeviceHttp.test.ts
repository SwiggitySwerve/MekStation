/** @jest-environment node */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { createMocks } from 'node-mocks-http';

import { DEVICE_REQUEST_MS } from '@/lib/multiplayer/homeDoorDevices';
import { readHomeEntry } from '@/lib/multiplayer/homeDoorStatus';
import { InMemoryHomeGuestBook } from '@/lib/multiplayer/server/homeGuestBook';

import { deviceRequest, deviceRoute } from '../homeDoorDeviceHttp';
import { createDeviceRequests } from '../homeDoorDevices';
import { createDoorGuests } from '../homeDoorGuests';

jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({
    getMatchMeta: async (matchId: string) => ({ matchId, status: 'active' }),
  }),
}));

function battle(matchId: string) {
  const book = new InMemoryHomeGuestBook();
  const game = { matchId, roomCode: matchId };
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
    const first = battle('battle-A');
    const other = battle('battle-B');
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
