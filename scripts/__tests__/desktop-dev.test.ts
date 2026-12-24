import { EventEmitter } from 'node:events';
import path from 'node:path';

import { runDev } from '../../desktop/scripts/dev';

const repoRoot = path.resolve(__dirname, '..', '..');
const desktopDir = path.join(repoRoot, 'desktop');

type Part = 'watch' | 'web' | 'electron';

class FakeChild extends EventEmitter {
  readonly kill = jest.fn();
  constructor(readonly pid: number) {
    super();
  }
  /** Reports the end of the process, as ChildProcess does. */
  end(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.emit('exit', code, signal);
  }
}

interface ISetup {
  args?: string[];
  env?: Record<string, string>;
  platform?: NodeJS.Platform;
  /** Exit status of the port check and of the first compile. */
  portStatus?: number;
  compileStatus?: number;
}

/** Runs the launcher against fakes and records what it starts, in order. */
function launch(setup: ISetup = {}) {
  const started: string[] = [];
  const children: Partial<Record<Part, FakeChild>> = {};
  const signals = new EventEmitter();
  const exit = jest.fn();
  const timers: (() => void)[] = [];
  const page = { ok: false };

  const spawn = jest.fn(
    (
      command: string,
      args: readonly string[],
      _options: {
        cwd?: string;
        env?: Record<string, string | undefined>;
      },
    ) => {
      const part: Part =
        command === '/electron'
          ? 'electron'
          : args.includes('--watch')
            ? 'watch'
            : 'web';
      const child = new FakeChild(100 + started.length);
      children[part] = child;
      started.push(part);
      return child;
    },
  );
  const spawnSync = jest.fn((command: string, args: readonly string[]) => {
    if (command === 'taskkill') return { status: 0, signal: null };
    const check = args.includes('--check-port');
    started.push(check ? 'check-port' : 'compile');
    return {
      status: (check ? setup.portStatus : setup.compileStatus) ?? 0,
      signal: null,
    };
  });
  const fetch = jest.fn(async (_url: string, _init: { method: string }) => {
    if (!page.ok) throw new Error('connection refused');
    return { ok: true };
  });

  const done = runDev(setup.args ?? [], {
    spawn,
    spawnSync,
    fetch,
    platform: setup.platform ?? 'linux',
    setTimer: (callback, delay) => {
      expect(delay).toBe(250);
      timers.push(callback);
    },
    exit,
    env: setup.env ?? {},
    signals,
    electronPath: () => '/electron',
    log: () => undefined,
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** Lets pending promises run, then fires the waiting poll timer. */
  async function poll(): Promise<void> {
    await settle();
    timers.shift()?.();
    await settle();
  }
  /** Makes the page answer and waits for Electron to start. */
  async function ready(): Promise<void> {
    page.ok = true;
    await poll();
    await done;
  }
  return {
    started,
    children,
    signals,
    exit,
    spawn,
    spawnSync,
    fetch,
    poll,
    ready,
    done,
  };
}

describe('desktop development launcher', () => {
  it('checks the port, compiles, watches, starts the web app, then Electron', async () => {
    const run = launch();
    await run.ready();

    expect(run.started).toEqual([
      'check-port',
      'compile',
      'watch',
      'web',
      'electron',
    ]);
    const tsc = path.join(repoRoot, 'node_modules/typescript7/bin/tsc');
    const runDevScript = path.join(repoRoot, 'scripts/next/run-dev.mjs');
    expect(run.spawnSync.mock.calls).toMatchObject([
      [
        process.execPath,
        [runDevScript, '--check-port'],
        { cwd: repoRoot, env: { PORT: '3600' } },
      ],
      [process.execPath, [tsc], { cwd: desktopDir }],
    ]);
    expect(run.spawn.mock.calls).toMatchObject([
      [
        process.execPath,
        [tsc, '--watch', '--preserveWatchOutput'],
        { cwd: desktopDir },
      ],
      [
        process.execPath,
        [runDevScript],
        { cwd: repoRoot, env: { PORT: '3600' } },
      ],
      [
        '/electron',
        ['dist/electron/main.js'],
        { cwd: desktopDir, env: { NODE_ENV: 'development' } },
      ],
    ]);
    expect(run.fetch).toHaveBeenCalledWith(
      'http://localhost:3600',
      expect.objectContaining({ method: 'HEAD' }),
    );
    expect(run.exit).not.toHaveBeenCalled();
  });

  it('refuses any port but 3600 before starting anything', async () => {
    const run = launch({ env: { PORT: '3700' } });
    await run.done;

    expect(run.started).toEqual([]);
    expect(run.exit).toHaveBeenCalledWith(1);
  });

  it.each([
    ['the port check', { portStatus: 1 }, ['check-port'], 1],
    ['the first compile', { compileStatus: 2 }, ['check-port', 'compile'], 2],
  ])(
    'starts nothing more when %s fails',
    async (_name, setup, started, code) => {
      const run = launch(setup);
      await run.done;

      expect(run.started).toEqual(started);
      expect(run.exit.mock.calls).toEqual([[code]]);
    },
  );

  it('does not start Electron until the page answers', async () => {
    const run = launch();
    await run.poll();
    await run.poll();
    expect(run.fetch.mock.calls.length).toBeGreaterThan(1);
    expect(run.started).not.toContain('electron');

    await run.ready();
    expect(run.started).toContain('electron');
  });

  it('never starts Electron when the web app ends before it answers', async () => {
    const run = launch();
    await run.poll();
    run.children.web?.end(0);
    await run.ready();

    expect(run.started).not.toContain('electron');
    expect(run.children.watch?.kill).toHaveBeenCalledWith('SIGTERM');
    expect(run.children.web?.kill).not.toHaveBeenCalled();
    expect(run.exit.mock.calls).toEqual([[1]]);
  });

  it("exits with Electron's code and stops the others", async () => {
    const run = launch();
    await run.ready();
    run.children.electron?.end(7);

    expect(run.exit.mock.calls).toEqual([[7]]);
    expect(run.children.watch?.kill).toHaveBeenCalledWith('SIGTERM');
    expect(run.children.web?.kill).toHaveBeenCalledWith('SIGTERM');
    expect(run.children.electron?.kill).not.toHaveBeenCalled();
  });

  it('stops everything and fails when the watcher ends', async () => {
    const run = launch();
    await run.ready();
    run.children.watch?.end(0);
    run.children.web?.end(null, 'SIGTERM');

    expect(run.exit.mock.calls).toEqual([[1]]);
    expect(run.children.web?.kill).toHaveBeenCalledWith('SIGTERM');
    expect(run.children.electron?.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('stops whole process trees with taskkill on Windows', async () => {
    const run = launch({ platform: 'win32' });
    await run.ready();
    run.children.electron?.end(0);

    const kills = run.spawnSync.mock.calls.filter(([c]) => c === 'taskkill');
    expect(kills.map(([, args]) => args)).toEqual(
      [run.children.watch, run.children.web].map((child) => [
        '/pid',
        String(child?.pid),
        '/T',
        '/F',
      ]),
    );
  });

  it.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ])('stops every part on %s and exits %i', async (signal, code) => {
    const run = launch();
    await run.ready();
    run.signals.emit(signal);

    expect(run.exit.mock.calls).toEqual([[code]]);
    for (const part of ['watch', 'web', 'electron'] as const)
      expect(run.children[part]?.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('with --no-web starts no web app but still waits for the page', async () => {
    const run = launch({ args: ['--no-web'] });
    await run.poll();
    expect(run.started).toEqual(['compile', 'watch']);

    await run.ready();
    expect(run.started).toEqual(['compile', 'watch', 'electron']);
  });
});
