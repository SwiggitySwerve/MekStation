import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { resolveFormatPlan, runFormatCheck } from './pr-format-check.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const oxfmtBin = path.join(repoRoot, 'node_modules', 'oxfmt', 'bin', 'oxfmt');

function initRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-format-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    });
  const write = (rel, content) => {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  };
  const commit = (msg) => {
    git('add', '-A');
    git('commit', '-m', msg, '--no-gpg-sign');
  };
  git('init', '--quiet');
  write(
    '.oxfmtrc.json',
    fs.readFileSync(path.join(repoRoot, '.oxfmtrc.json'), 'utf8'),
  );
  write('src/clean.ts', 'export const a = 1;\n');
  write('src/removable.ts', 'export const gone = true;\n');
  commit('base');
  return { dir, git, write, commit };
}

test('non-PR events always fall back to the full repository check', (t) => {
  const { dir, write, commit } = initRepo(t);
  write('src/clean.ts', 'export const a = 2;\n');
  commit('edit');

  for (const event of ['push', 'schedule', 'workflow_dispatch']) {
    const plan = resolveFormatPlan(dir, { GITHUB_EVENT_NAME: event });
    assert.equal(plan.mode, 'full', event);
  }
});

test('config and ignore changes fall back to the full repository check', (t) => {
  for (const file of [
    '.oxfmtrc.json',
    '.oxfmtrc.jsonc',
    '.oxfmtignore',
    '.prettierignore',
    '.gitignore',
    'nested/sub/.gitignore',
    '.editorconfig',
    'package.json',
    'package-lock.json',
    'scripts/ci/pr-format-check.mjs',
  ]) {
    const { dir, write, commit } = initRepo(t);
    write(
      file,
      file.endsWith('.json') || file.endsWith('.jsonc') ? '{}\n' : '# change\n',
    );
    commit(`touch ${file}`);

    const plan = resolveFormatPlan(dir, { GITHUB_EVENT_NAME: 'pull_request' });
    assert.equal(plan.mode, 'full', file);
  }
});

test('missing base commit fails open to the full repository check', (t) => {
  const { dir } = initRepo(t);
  const plan = resolveFormatPlan(dir, { GITHUB_EVENT_NAME: 'pull_request' });
  assert.equal(plan.mode, 'full');
});

test('deletion-only PR skips oxfmt cleanly with exit 0', (t) => {
  const { dir, commit } = initRepo(t);
  fs.unlinkSync(path.join(dir, 'src/removable.ts'));
  commit('delete only');

  const plan = resolveFormatPlan(dir, { GITHUB_EVENT_NAME: 'pull_request' });
  assert.equal(plan.mode, 'skip');
  assert.deepEqual(plan.files, []);

  let spawned = false;
  const code = runFormatCheck(
    dir,
    { GITHUB_EVENT_NAME: 'pull_request' },
    {
      oxfmtBin,
      log: () => {},
      spawn: () => {
        spawned = true;
        return { status: 0 };
      },
    },
  );
  assert.equal(code, 0);
  assert.equal(spawned, false);
});

test('changed formatted file passes and unformatted file fails with real oxfmt', (t) => {
  const { dir, write, commit } = initRepo(t);
  write('src/clean.ts', 'export const a = 2;\n');
  write('notes.py', 'x=1\n');
  commit('formatted change + unsupported ext');

  const plan = resolveFormatPlan(dir, { GITHUB_EVENT_NAME: 'pull_request' });
  assert.equal(plan.mode, 'changed');
  assert.deepEqual(plan.files.sort(), ['notes.py', 'src/clean.ts']);

  assert.equal(
    runFormatCheck(
      dir,
      { GITHUB_EVENT_NAME: 'pull_request' },
      { oxfmtBin, log: () => {} },
    ),
    0,
  );

  // Unformatted change must fail the PR gate.
  write('src/clean.ts', 'export   const   a=   3   \n');
  commit('unformatted change');
  assert.notEqual(
    runFormatCheck(
      dir,
      { GITHUB_EVENT_NAME: 'pull_request' },
      { oxfmtBin, log: () => {} },
    ),
    0,
  );
});

test('incremental mode honors .gitignore, negated allowlists, and .prettierignore', (t) => {
  const { dir, git, write, commit } = initRepo(t);
  write('.gitignore', 'ignored-dir/\n!ignored-dir/allowlisted.ts\n');
  write('.prettierignore', 'prettier-ignored/\n');
  write('ignored-dir/skip.ts', 'export const skip = 1;\n');
  write('ignored-dir/allowlisted.ts', 'export const ok = 1;\n');
  write('prettier-ignored/skip.ts', 'export const p = 1;\n');
  git('add', '-f', 'ignored-dir/skip.ts', 'ignored-dir/allowlisted.ts');
  commit('add ignore files and tracked ignored fixtures');

  // Unformatted tracked files matched by .gitignore or .prettierignore must pass.
  write('ignored-dir/skip.ts', 'export   const   skip=   2   \n');
  write('prettier-ignored/skip.ts', 'export   const   p=   2   \n');
  git('add', '-f', 'ignored-dir/skip.ts', 'prettier-ignored/skip.ts');
  git('commit', '-m', 'touch ignored tracked files', '--no-gpg-sign');

  assert.equal(
    runFormatCheck(
      dir,
      { GITHUB_EVENT_NAME: 'pull_request' },
      { oxfmtBin, log: () => {} },
    ),
    0,
  );

  // Unformatted tracked file re-included via ! negation in .gitignore must fail.
  write('ignored-dir/allowlisted.ts', 'export   const   ok=   2   \n');
  commit('touch allowlisted file');

  assert.notEqual(
    runFormatCheck(
      dir,
      { GITHUB_EVENT_NAME: 'pull_request' },
      { oxfmtBin, log: () => {} },
    ),
    0,
  );
});
