/**
 * Turn Off while the home door is still opening, on real listeners: before
 * the match server is loaded, during its recovery, and while the port opens.
 *
 * @jest-environment node
 */
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { _resetDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';

import { createHomeDoor } from '../homeDoor';
import { getHomeDoor, setHomeDoor, type IHomeDoor } from '../homeDoorRegistry';
import { attachLateHomeDoor } from '../lateHomeDoor';
import { send } from './homeDoor.test-helpers';

const mockStopWatching = jest.fn();
const mockWatch = jest.fn((..._args: unknown[]) => mockStopWatching);
jest.mock('../homeDoorGameOver', () => ({
  watchGameOver: (...args: unknown[]) => mockWatch(...args),
}));

const at = { name: 'lo', address: '127.0.0.1', netmask: '255.0.0.0' };
const battle = {
  address: at.address,
  matchId: 'match-1',
  roomCode: 'ABC234',
};
const design = {
  unitId: 'a',
  version: 1,
  name: 'Archer',
  filename: 'Archer.mtf',
  text: 'chassis:Archer\n',
};
const openings = [
  ['a game', (door: IHomeDoor) => door.open(battle)],
  ['a shared design', (door: IHomeDoor) => door.share(design, at.address)],
] as const;

let dir: string;
let port: number;
let door: IHomeDoor;

const makeDoor = () =>
  createHomeDoor({
    port,
    listAddresses: () => [at],
    resumeFile: join(dir, 'last.json'),
    handleRequest: async (_req, res) => void res.end('app'),
    acceptSocket: () => undefined,
  });

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, at.address, done));
  const { port: free } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return free;
}

/** Closed for the host, for the network and for the next start. */
async function expectClosed(which: IHomeDoor): Promise<void> {
  expect(which.status().open).toBe(false);
  await expect(send(port, 'GET', '/')).rejects.toThrow();
  expect(readdirSync(dir)).toEqual([]);
  expect(mockStopWatching).toHaveBeenCalledTimes(mockWatch.mock.calls.length);
}

beforeEach(async () => {
  _resetDefaultMatchStore();
  jest.clearAllMocks();
  dir = mkdtempSync(join(tmpdir(), 'turn-off-'));
  port = await freePort();
  door = makeDoor();
});

afterEach(async () => {
  await door.close();
  setHomeDoor(undefined);
  rmSync(dir, { recursive: true, force: true });
});

describe.each(openings)('turned off while it opens for %s', (_name, start) => {
  it('stays closed', async () => {
    const opening = start(door);
    await door.close();
    expect(await opening).toMatchObject({ ok: false });
    await expectClosed(door);
  });

  it('is done with that opening once Turn Off is done', async () => {
    const opening = start(door);
    await Promise.all([door.close(), door.close()]);
    expect(await start(door)).toEqual({ ok: true });
    expect(door.status()).toMatchObject({ open: true, port });
    expect(await opening).toMatchObject({ ok: false });
    expect(door.status().open).toBe(true);
  });

  it('stays closed when the port was taken as well', async () => {
    const other = createServer();
    await new Promise<void>((done) => other.listen(port, at.address, done));
    const opening = start(door);
    await door.close();
    await new Promise((done) => other.close(done));
    expect(await opening).toMatchObject({ ok: false });
    await expectClosed(door);
  });

  describe('through the stand-in', () => {
    let recovered: () => void;
    let load: jest.Mock;

    beforeEach(() => {
      const recovery = new Promise<void>((done) => (recovered = done));
      load = jest.fn(async () => {
        await new Promise((done) => setImmediate(done));
        setHomeDoor(door);
        await recovery;
      });
      attachLateHomeDoor(load);
    });

    it('stays closed when turned off before the match server is there', async () => {
      const late = getHomeDoor()!;
      const opening = start(late);
      await late.close();
      recovered();
      expect(await opening).toMatchObject({ ok: false });
      await expectClosed(getHomeDoor()!);
      expect(getHomeDoor()).toBe(door);
    });

    it('stays closed when turned off during the recovery', async () => {
      const opening = start(getHomeDoor()!);
      while (getHomeDoor() !== door)
        await new Promise((done) => setImmediate(done));
      await getHomeDoor()!.close();
      recovered();
      expect(await opening).toMatchObject({ ok: false });
      await expectClosed(door);
    });

    it('opens after an earlier Turn Off', async () => {
      const late = getHomeDoor()!;
      await late.close();
      expect(load).not.toHaveBeenCalled();
      recovered();
      expect(await start(late)).toEqual({ ok: true });
      expect(door.status().open).toBe(true);
    });
  });
});

it('closes for both games when turned off during a change of game', async () => {
  expect(await door.open(battle)).toEqual({ ok: true });
  const opening = door.open({ ...battle, matchId: 'match-2' });
  await door.close();
  expect(await opening).toMatchObject({ ok: false });
  await expectClosed(door);
});
