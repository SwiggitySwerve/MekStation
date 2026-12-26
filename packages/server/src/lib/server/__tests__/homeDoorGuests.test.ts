/**
 * A guest of the home door keeps their player, and so their seat, after the
 * host closes the door or restarts the server.
 *
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { warmReconnectMeta } from '@/lib/multiplayer/server/__tests__/warmReconnectMatch.test-helpers';
import { verifyPlayerToken } from '@/lib/multiplayer/server/auth';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

import { createDoorGuests, type IDoorGuests } from '../homeDoorGuests';

const GAME = 'match-home-1';
const OTHER_GAME = 'match-home-2';

describe('home door guests', () => {
  let root: string;
  let file: string;
  let store: DurableMatchStore;

  /** The door as it stands each time the host opens it. */
  const openDoor = (matchId = GAME): IDoorGuests =>
    createDoorGuests({ matchId, book: store.homeGuests });

  async function join(door: IDoorGuests, name: string, session?: string) {
    const admitted = await door.admit(name, session);
    if (!admitted) throw new Error('the door is full');
    return admitted;
  }

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'home-guests-'));
    file = path.join(root, 'matches.db');
    store = new DurableMatchStore({ path: file });
    for (const matchId of [GAME, OTHER_GAME])
      await store.createMatch({ ...warmReconnectMeta, matchId });
  });

  afterEach(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('gives a returning friend the same player under the newly typed name', async () => {
    const first = await join(openDoor(), 'Sam');
    const door = openDoor();
    const back = await join(door, 'Sammy', first.session);

    expect(back.guest.playerId).toBe(first.guest.playerId);
    expect(back.guest.publicKey).toBe(first.guest.publicKey);
    expect(back.guest.displayName).toBe('Sammy');
    expect(back.session).not.toBe(first.session);
    await expect(
      getDefaultPlayerStore().getProfile(back.guest.playerId),
    ).resolves.toMatchObject({ displayName: 'Sammy' });

    // The kept key still signs: the socket takes the token as this player.
    const scope = { kind: 'match', id: GAME } as const;
    const token = decodeTokenFromWire(door.token(back.guest, scope).token);
    await expect(
      verifyPlayerToken(token!, Date.now(), scope),
    ).resolves.toMatchObject({ ok: true, playerId: first.guest.playerId });
  });

  it('makes a token without a scope when none is asked for', async () => {
    const door = openDoor();
    const { guest } = await join(door, 'Sam');
    const token = decodeTokenFromWire(door.token(guest, undefined).token);

    expect(token?.scope).toBeUndefined();
    await expect(verifyPlayerToken(token!, Date.now())).resolves.toMatchObject({
      ok: true,
      playerId: guest.playerId,
    });
  });

  it('restores the same guest once, without rotating the session or asking for a code', async () => {
    const first = await join(openDoor(), 'Sam');
    const door = openDoor();

    const restored = door.guestOf(first.session);
    expect(restored?.playerId).toBe(first.guest.playerId);
    expect(restored?.publicKey).toBe(first.guest.publicKey);
    expect(door.guestOf(first.session)).toBe(restored);
    expect(door.all()).toHaveLength(1);
    expect(openDoor(OTHER_GAME).guestOf(first.session)).toBeUndefined();
  });

  it('counts restored sessions towards the limit and frees expired places', async () => {
    const earlier = openDoor();
    const guests = await Promise.all(
      Array.from({ length: 8 }, (_, i) => join(earlier, String(i))),
    );
    const ninth = await join(openDoor(), 'Ninth');
    const door = openDoor();
    for (const { session } of guests)
      expect(door.guestOf(session)).toBeDefined();
    expect(door.guestOf(ninth.session)).toBeUndefined();
    await expect(door.admit('Extra')).resolves.toBeNull();
    const clock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.now() + 60 * 86400000);
    try {
      expect(door.guestOf(guests[0].session)).toBeUndefined();
      expect(door.returning(guests[0].session)).toBeUndefined();
      await expect(door.admit('Later')).resolves.not.toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it('is somebody new without the old session, or with one of another game', async () => {
    const first = await join(openDoor(), 'Sam');
    const nobody = await join(openDoor(), 'Sam');
    const elsewhere = await join(openDoor(OTHER_GAME), 'Sam', first.session);

    expect(nobody.guest.playerId).not.toBe(first.guest.playerId);
    expect(elsewhere.guest.playerId).not.toBe(first.guest.playerId);
  });

  it('keeps the player through a restart, and only for the newest session', async () => {
    const first = await join(openDoor(), 'Sam');
    store.close();
    store = new DurableMatchStore({ path: file });
    const second = await join(openDoor(), 'Sam', first.session);
    const stale = await join(openDoor(), 'Sam', first.session);
    const third = await join(openDoor(), 'Sam', second.session);

    expect(second.guest.playerId).toBe(first.guest.playerId);
    expect(stale.guest.playerId).not.toBe(first.guest.playerId);
    expect(third.guest.playerId).toBe(first.guest.playerId);
  });

  it('never stores the session secret', async () => {
    const { session } = await join(openDoor(), 'Sam');
    const rows = store
      .getDatabase()
      .prepare('SELECT * FROM mp_home_guests')
      .all();

    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(session);
  });

  it('counts a guest admitted twice once, and ends their earlier session', async () => {
    const door = openDoor();
    const first = await join(door, 'Sam');
    const again = await join(door, 'Sam', first.session);

    expect(door.guestOf(first.session)).toBeUndefined();
    expect(door.guestOf(again.session)?.playerId).toBe(first.guest.playerId);
    for (let i = 1; i < 8; i += 1) await join(door, `Friend ${i}`);
    expect(door.all()).toHaveLength(8);
    await expect(door.admit('Ninth')).resolves.toBeNull();
    // The full door still takes back somebody who is already inside.
    const back = await join(door, 'Sam', again.session);
    expect(back.guest.playerId).toBe(first.guest.playerId);
    expect(door.all()).toHaveLength(8);
  });
});
