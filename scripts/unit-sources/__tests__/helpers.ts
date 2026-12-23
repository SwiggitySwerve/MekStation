import {
  type SpawnSyncReturns,
  execFileSync,
  spawnSync,
} from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(__dirname, '../../..');

interface FixtureRepo {
  readonly repo: string;
  readonly git: (args: readonly string[], input?: string | Buffer) => string;
  readonly write: (name: string, content: string | Buffer) => void;
  /** Commits the index and returns the commit hash. */
  readonly commit: () => string;
  /** The last commit; a test that commits again updates it. */
  head: string;
  readonly identity: readonly string[];
  readonly dispose: () => void;
}

/** A temporary Git repository with commit control, removed by `dispose`. */
export function fixtureRepo(
  files: Readonly<Record<string, string | Buffer>>,
): FixtureRepo {
  const repo = mkdtempSync(path.join(tmpdir(), 'unit-sources-'));
  const git = (args: readonly string[], input?: string | Buffer): string =>
    execFileSync('git', ['-C', repo, ...args], { input, stdio: 'pipe' })
      .toString()
      .trim();
  const write = (name: string, content: string | Buffer): void => {
    const target = path.join(repo, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const identity = [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
  ];
  /** Commits the index and returns the commit hash. */
  const commit = (): string => {
    git([...identity, 'commit', '-qm', 'fixture']);
    return git(['rev-parse', 'HEAD']);
  };
  git(['init', '-q']);
  git(['config', 'core.autocrlf', 'false']);
  for (const [name, content] of Object.entries(files)) write(name, content);
  git(['add', '.']);
  return {
    repo,
    git,
    write,
    commit,
    head: commit(),
    identity,
    dispose: (): void => rmSync(repo, { recursive: true, force: true }),
  };
}

/** Runs one of the commands of this folder as a separate process. */
export function runCli(
  script: string,
  args: readonly string[],
): SpawnSyncReturns<Buffer> {
  return spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      path.join(ROOT, 'scripts/unit-sources', script),
      ...args,
    ],
    { cwd: ROOT, maxBuffer: 2 ** 26 },
  );
}
