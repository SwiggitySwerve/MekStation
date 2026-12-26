import { ChildProcess, spawn, spawnSync } from 'child_process';
import * as fs from 'fs/promises';
import * as path from 'path';

import type { IExportDatabases } from '../services/local/dataExport';

/** Printed by server.js once the packaged listener is bound. */
export const SERVER_READY_MARKER = 'MEKSTATION_LISTENER_READY';
export const SERVER_READY_TIMEOUT_MS = 120_000;

/** The server's memory limit, in the folder it is started from. */
const SERVER_ENV_FILE = 'packages/server/src/lib/server/server.env';

const MATCH_DB_FILE = 'multiplayer-matches.db';

/** Folders in userData where an update kept the matches of an older version. */
const OLDER_MATCHES_DIR = /^pre-update-matches(-\d+)?$/;

interface IEmbeddedServerOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly serverPath: string;
}

/**
 * Owns the embedded Next.js standalone server. Readiness is the server's own
 * listener-ready marker, so a ~20 s cold start is waited out instead of racing
 * a fixed delay. A crashed server is respawned by the next wait.
 */
export class EmbeddedServer {
  private child: ChildProcess | null = null;
  private ready = false;
  private finishing = false;
  private readonly onReady = new Set<() => void>();

  constructor(private readonly options: IEmbeddedServerOptions) {}

  waitUntilReady(timeoutMs: number = SERVER_READY_TIMEOUT_MS): Promise<void> {
    const child = this.start();
    if (this.ready) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const settle = (failure?: string): void => {
        clearTimeout(timer);
        this.onReady.delete(ready);
        child.off('exit', exited);
        child.off('error', failed);
        if (failure) reject(new Error(`The embedded server ${failure}.`));
        else resolve();
      };
      const ready = (): void => settle();
      const exited = (code: number | null, signal: string | null): void =>
        settle(`exited before it was ready (code ${code}, signal ${signal})`);
      const failed = (error: Error): void =>
        settle(`failed to start: ${error.message}`);
      const timer = setTimeout(
        () =>
          settle(
            `did not become ready within ${Math.round(timeoutMs / 1000)} s`,
          ),
        timeoutMs,
      );
      this.onReady.add(ready);
      child.once('exit', exited);
      child.once('error', failed);
    });
  }

  /**
   * Lets the server answer and save what was begun, and resolves once it has
   * left. It takes as long as it needs; stop() ends it meanwhile.
   */
  finish(): Promise<void> {
    const { child } = this;
    if (!child) return Promise.resolve();
    return new Promise((resolve) => {
      child.once('exit', () => resolve());
      // One still starting holds nothing to save.
      if (!this.ready) {
        this.stop();
        return;
      }
      this.finishing = true;
      child.send('stop', (error) => error && killProcessTree(child));
    });
  }

  /**
   * Terminates the server process tree. Idempotent. One that was asked to
   * finish and has not may hang, and then answers no signal but the last.
   */
  stop(): void {
    const child = this.child;
    this.child = null;
    this.ready = false;
    if (child) killProcessTree(child, this.finishing ? 'SIGKILL' : 'SIGTERM');
    this.finishing = false;
  }

  /**
   * The databases the server has open, or null when it is not running. The
   * defaults are the server's own: SQLiteService and DurableMatchStore.
   */
  get databases(): { readonly main: string; readonly matches: string } | null {
    if (!this.ready) return null;
    const { cwd, env } = this.options;
    return {
      main: path.resolve(cwd, env.DATABASE_PATH || './data/mekstation.db'),
      matches: path.resolve(
        cwd,
        env.MULTIPLAYER_DB_PATH || `./data/${MATCH_DB_FILE}`,
      ),
    };
  }

  /** Where versions that kept matches in the install folder saved them. */
  get installedMatches(): string {
    return path.resolve(this.options.cwd, 'data', MATCH_DB_FILE);
  }

  private start(): ChildProcess {
    if (this.child) return this.child;
    const child = spawn(
      process.execPath,
      [
        `--env-file=${path.join(this.options.cwd, SERVER_ENV_FILE)}`,
        this.options.serverPath,
      ],
      {
        cwd: this.options.cwd,
        env: this.options.env,
        stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
      },
    );
    this.child = child;
    this.ready = false;

    let pending = '';
    child.stdout?.on('data', (data: Buffer) => {
      console.log(`Server: ${data.toString()}`);
      if (this.ready || this.child !== child) return;
      pending = (pending + data.toString()).slice(-4096);
      if (!pending.includes(SERVER_READY_MARKER)) return;
      this.ready = true;
      for (const listener of [...this.onReady]) listener();
    });
    child.stderr?.on('data', (data: Buffer) => {
      console.error(`Server Error: ${data.toString()}`);
    });
    child.on('error', (error: Error) => {
      console.error('Failed to start Next.js server:', error);
      if (this.child === child) this.child = null;
    });
    child.on('exit', (code, signal) => {
      console.log(`Embedded server exited (code ${code}, signal ${signal})`);
      if (this.child !== child) return;
      this.child = null;
      this.ready = false;
    });
    return child;
  }
}

export function killProcessTree(
  child: ChildProcess,
  signal: NodeJS.Signals = 'SIGTERM',
): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' && child.pid !== undefined) {
    // /T also ends anything the server spawned; kill() only ends the child.
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  } else {
    child.kill(signal);
  }
}

let embeddedServer: EmbeddedServer | null = null;

/** Process-wide server, so a re-created window (macOS) reuses it. */
export function getEmbeddedServer(
  options: IEmbeddedServerOptions,
): EmbeddedServer {
  embeddedServer ??= new EmbeddedServer(options);
  return embeddedServer;
}

export async function finishEmbeddedServer(): Promise<void> {
  await embeddedServer?.finish();
}

export function stopEmbeddedServer(): void {
  embeddedServer?.stop();
}

/** True once the running server has bound its listener. */
export function isEmbeddedServerReady(): boolean {
  return Boolean(embeddedServer?.databases);
}

/** Every database an export needs, or null while the server is not running. */
export async function serverDatabases(
  userDataPath: string,
): Promise<IExportDatabases | null> {
  const databases = embeddedServer?.databases;
  if (!embeddedServer || !databases) return null;
  const candidates = [
    embeddedServer.installedMatches,
    ...(await fs.readdir(userDataPath))
      .filter((name) => OLDER_MATCHES_DIR.test(name))
      .sort()
      .map((name) => path.join(userDataPath, name, MATCH_DB_FILE)),
  ];
  const olderMatches: string[] = [];
  for (const file of candidates) {
    if (file === databases.matches) continue;
    const found = await fs.stat(file).catch(() => null);
    if (found?.isFile()) olderMatches.push(file);
  }
  return { ...databases, olderMatches };
}
