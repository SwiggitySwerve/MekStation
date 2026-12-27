import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../..');

/** The package boundary gate the pre-commit hook runs. */
export const BOUNDARY_GATE = 'scripts/qc/boundaries/check-boundaries.mjs';

/** The scripts/lib files the pre-commit hook runs (scripts/lib/hook-scripts.json). */
export function hookScripts(): string[] {
  const list = JSON.parse(
    fs.readFileSync(
      path.join(repoRoot, 'scripts/lib/hook-scripts.json'),
      'utf8',
    ),
  ) as { scripts: string[] };
  return list.scripts;
}

/**
 * Copies every hook script into a fixture repository's scripts/lib, and writes
 * a passing stand-in for the package boundary gate, which reads a whole
 * repository and has its own tests.
 */
export function copyHookScripts(fixtureRoot: string): void {
  fs.mkdirSync(path.join(fixtureRoot, 'scripts/lib'), { recursive: true });
  for (const script of hookScripts())
    fs.copyFileSync(
      path.join(repoRoot, 'scripts/lib', script),
      path.join(fixtureRoot, 'scripts/lib', script),
    );
  const gate = path.join(fixtureRoot, BOUNDARY_GATE);
  fs.mkdirSync(path.dirname(gate), { recursive: true });
  fs.writeFileSync(gate, 'process.exit(0);\n');
}

/** Makes the tree under test's installed lint-staged available to the hook. */
export function linkLintStaged(fixtureRoot: string): void {
  fs.mkdirSync(path.join(fixtureRoot, 'node_modules'), { recursive: true });
  fs.symlinkSync(
    path.join(repoRoot, 'node_modules/lint-staged'),
    path.join(fixtureRoot, 'node_modules/lint-staged'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
}

/** Runs git in `cwd` and returns its trimmed output; throws when it fails. */
export function git(args: string[], cwd: string, input?: string): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', input });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }
  return result.stdout.trim();
}

/**
 * Commits what is staged as HEAD. The commit object is written directly, so
 * no identity, signing or config is involved.
 */
export function commitStaged(cwd: string): void {
  const tree = git(['write-tree'], cwd);
  const commit = git(
    ['hash-object', '-t', 'commit', '-w', '--stdin'],
    cwd,
    `tree ${tree}\nauthor Fixture <fixture@example.invalid> 0 +0000\n` +
      `committer Fixture <fixture@example.invalid> 0 +0000\n\nfixture\n`,
  );
  git(['update-ref', 'HEAD', commit], cwd);
}
