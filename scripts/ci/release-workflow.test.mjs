// Checks of the release workflow: what may publish and how a run picks its
// tag.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

test('release publishes only after the build and the environment approval, and permits private builds', () => {
  const workflow = fs.readFileSync('.github/workflows/release.yml', 'utf8');
  const releaseJob = workflow.match(
    /^  release:\r?\n[\s\S]*?(?=^  \S|$(?![\s\S]))/m,
  )?.[0];
  assert.ok(releaseJob, 'release job must exist');
  assert.match(releaseJob, /^    needs: \[release-context, build\]$/m);
  assert.match(releaseJob, /^    environment: release$/m);
  assert.match(releaseJob, /^    if: .*&& !inputs\.candidate_only$/m);
  assert.match(releaseJob, /fail_on_unmatched_files: true/);
  assert.doesNotMatch(workflow, /^  docker-push:/m);
  assert.doesNotMatch(
    workflow,
    /docker\/login-action|DOCKERHUB_PAT|docker\.io\/|ghcr\.io\/|push:\s*true/,
  );
  assert.doesNotMatch(workflow, /^  workflow_run:/m);
});

test('local and release Windows targets use the shipped x64 SQLite binary', () => {
  const { win } = parse(fs.readFileSync('electron-builder.yml', 'utf8'));
  assert.deepEqual(win.target, [
    { target: 'nsis', arch: ['x64'] },
    { target: 'portable', arch: ['x64'] },
  ]);
  const workflow = fs.readFileSync('.github/workflows/release.yml', 'utf8');
  const command = workflow
    .split(/\r?\n/)
    .find((line) => line.includes('electron-builder --win '));
  assert.match(command ?? '', /--win nsis portable --x64\b/);
  assert.doesNotMatch(command, /--(?:ia32|arm64|armv7l|universal)\b/);
  assert.ok(
    fs.existsSync('node_modules/better-sqlite3/prebuilds/win32-x64.node'),
  );
});

test('releases support partial Windows updates', () => {
  const workflow = fs.readFileSync('.github/workflows/release.yml', 'utf8');
  // Without the installer's blockmap every update is a full download.
  assert.match(workflow, /^ +-o .*-name "\*(\.exe)?\.blockmap"/m);
  // 6.8.9 can pair a waiting release's blockmap with the older installer.
  const { packages } = JSON.parse(
    fs.readFileSync('desktop/package-lock.json', 'utf8'),
  );
  const { version } = packages['node_modules/electron-updater'];
  assert.ok(
    version.localeCompare('6.8.12', 'en', { numeric: true }) >= 0,
    `electron-updater ${version} is older than 6.8.12`,
  );
});

for (const [event, input, expected] of [
  ['push', '', 'v2.2.0'],
  ['workflow_dispatch', 'v2.2.0', 'v2.2.0'],
  ['workflow_dispatch', '', 'v2.2.0-rc.1'],
]) {
  test(`release resolves ${event} with tag input ${input || '(empty)'}`, (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-tags-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const output = path.join(root, 'output');
    const workflow = fs.readFileSync('.github/workflows/release.yml', 'utf8');
    const script = workflow.match(
      /id: resolve_tag[\s\S]*?        run: \|\r?\n([\s\S]*?)(?=\r?\n      - name:)/,
    )?.[1];
    assert.ok(script, 'tag resolution step must exist');
    const result = spawnSync(
      process.platform === 'win32'
        ? 'C:/Program Files/Git/bin/bash.exe'
        : 'bash',
      [
        '-c',
        `set -e
git init -q
git -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false commit --allow-empty -qm fixture
git config tag.gpgsign false
git tag v2.1.9
git tag v2.2.0
git tag v2.2.0-rc.1
git remote add origin "$PWD"
` + script,
      ],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          TAG_INPUT: input,
          GITHUB_EVENT_NAME: event,
          GITHUB_REF_NAME: 'v2.2.0',
          GITHUB_OUTPUT: output.replaceAll('\\', '/'),
        },
      },
    );
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.ok(
      fs
        .readFileSync(output, 'utf8')
        .includes(`tag=${expected}\nref=refs/tags/${expected}\n`),
    );
  });
}
