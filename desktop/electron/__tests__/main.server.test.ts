import { EventEmitter } from 'events';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

const mockSpawn = jest.fn();
const mockSpawnSync = jest.fn();
jest.mock('child_process', () => ({
  spawn: (...args: unknown[]) => mockSpawn(...args),
  spawnSync: (...args: unknown[]) => mockSpawnSync(...args),
}));

import {
  EmbeddedServer,
  getEmbeddedServer,
  SERVER_READY_MARKER,
  serverDatabases,
} from '../main.server';

class FakeChild extends EventEmitter {
  readonly stdout = new EventEmitter();
  exitCode: number | null = null;
  signalCode: string | null = null;
  readonly kill = jest.fn();
  readonly send = jest.fn();
  constructor(readonly pid: number) {
    super();
  }
}

let children: FakeChild[] = [];
const server = () =>
  new EmbeddedServer({ cwd: 'srv', env: {}, serverPath: 'srv/server.js' });
const say = (child: FakeChild, text: string) =>
  child.stdout.emit('data', Buffer.from(text));

describe('embedded server readiness', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    children = [];
    mockSpawnSync.mockReset();
    mockSpawn.mockReset().mockImplementation(() => {
      children.push(new FakeChild(4242 + children.length));
      return children[children.length - 1];
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (platform) Object.defineProperty(process, 'platform', platform);
  });

  it('waits out a slow cold start until the ready marker (split across chunks)', async () => {
    const embedded = server();
    let ready = false;
    const wait = embedded.waitUntilReady(120_000).then(() => (ready = true));
    jest.advanceTimersByTime(20_000);
    say(children[0], '> booting\nMEKSTATION_LIS');
    await Promise.resolve();
    expect(ready).toBe(false);
    say(children[0], 'TENER_READY {"port":3001}\n');
    await wait;
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });

  it('times out with a clear error, and a later wait sees the late marker', async () => {
    const embedded = server();
    const first = embedded.waitUntilReady(120_000);
    jest.advanceTimersByTime(120_000);
    await expect(first).rejects.toThrow(/did not become ready within 120 s/);
    say(children[0], `${SERVER_READY_MARKER} {}\n`);
    await expect(embedded.waitUntilReady()).resolves.toBeUndefined();
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });

  it('rejects when the server exits early and respawns on retry', async () => {
    const embedded = server();
    const first = embedded.waitUntilReady();
    children[0].emit('exit', 1, null);
    await expect(first).rejects.toThrow(/exited before it was ready/);
    const second = embedded.waitUntilReady();
    say(children[1], `${SERVER_READY_MARKER} {}\n`);
    await expect(second).resolves.toBeUndefined();
  });

  it('lets a ready server finish what it was asked, however long that takes', async () => {
    const embedded = server();
    const ready = embedded.waitUntilReady();
    say(children[0], SERVER_READY_MARKER);
    await ready;
    const left = jest.fn();
    const finished = embedded.finish().then(left);
    expect(children[0].send).toHaveBeenCalledWith('stop', expect.anything());
    await jest.advanceTimersByTimeAsync(60_000);
    expect(left).not.toHaveBeenCalled();
    expect(children[0].kill).not.toHaveBeenCalled();
    children[0].emit('exit', 0, null);
    await finished;
    await embedded.finish();
  });

  it('ends a server for good that hangs instead of finishing', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const embedded = server();
    const ready = embedded.waitUntilReady();
    say(children[0], SERVER_READY_MARKER);
    await ready;
    void embedded.finish();
    embedded.stop();
    expect(children[0].kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('kills a server that is still starting, which has nothing to save', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const embedded = server();
    void embedded.waitUntilReady().catch(() => undefined);
    void embedded.finish();
    expect(children[0].send).not.toHaveBeenCalled();
    expect(children[0].kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('kills the whole process tree on stop, once', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const embedded = server();
    void embedded.waitUntilReady().catch(() => undefined);
    embedded.stop();
    embedded.stop();
    expect(mockSpawnSync).toHaveBeenCalledTimes(1);
    expect(mockSpawnSync).toHaveBeenCalledWith(
      'taskkill',
      ['/pid', '4242', '/T', '/F'],
      expect.objectContaining({ windowsHide: true }),
    );

    Object.defineProperty(process, 'platform', { value: 'linux' });
    const posix = server();
    void posix.waitUntilReady().catch(() => undefined);
    posix.stop();
    expect(children[1].kill).toHaveBeenCalledWith('SIGTERM');
  });
});

describe('databases an export reads', () => {
  it('are the ones the running server opened, plus matches of older versions', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-srv-'));
    const file = 'multiplayer-matches.db';
    const saved = [
      path.join(root, 'app', 'data', file),
      path.join(root, 'pre-update-matches', file),
      path.join(root, 'pre-update-matches-1', file),
    ];
    for (const name of [...saved, path.join(root, 'backups', file)]) {
      await fs.mkdir(path.dirname(name), { recursive: true });
      await fs.writeFile(name, '');
    }
    const child = new FakeChild(1);
    mockSpawn.mockReturnValue(child);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const env: NodeJS.ProcessEnv = { DATABASE_PATH: path.join(root, 'm.db') };
    expect(await serverDatabases(root)).toBeNull();
    const embedded = getEmbeddedServer({
      cwd: path.join(root, 'app'),
      env,
      serverPath: 'server.js',
    });
    const ready = embedded.waitUntilReady();
    expect(await serverDatabases(root)).toBeNull();
    say(child, `${SERVER_READY_MARKER} {}`);
    await ready;

    const main = path.join(root, 'm.db');
    expect(await serverDatabases(root)).toEqual({
      main,
      matches: saved[0],
      olderMatches: saved.slice(1),
    });
    env.MULTIPLAYER_DB_PATH = path.join(root, 'matches', file);
    expect(await serverDatabases(root)).toEqual({
      main,
      matches: env.MULTIPLAYER_DB_PATH,
      olderMatches: saved,
    });
    embedded.stop();
    await fs.rm(root, { recursive: true, force: true });
  });
});
