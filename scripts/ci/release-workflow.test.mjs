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

test('desktop releases and hosted packs prepare the model files and notices before packing', () => {
  const { scripts } = JSON.parse(
    fs.readFileSync('desktop/package.json', 'utf8'),
  );
  for (const [file, job] of [
    ['release', 'build'],
    ['desktop-packs', 'pack'],
  ]) {
    const { steps } = parse(
      fs.readFileSync(`.github/workflows/${file}.yml`, 'utf8'),
    ).jobs[job];
    const prepare = steps.findIndex(
      (step) =>
        step.run === 'npm run prepare:release' &&
        step['working-directory'] === 'desktop' &&
        !step.if,
    );
    assert.ok(
      prepare >= 0 &&
        prepare <
          steps.findIndex((step) => step.run?.includes('electron-builder --')),
      file,
    );
  }
  assert.match(
    scripts['prepare:release'],
    /miniatures:fetch && .*desktopNotices.* && npm run rebuild:next-standalone$/,
  );
  for (const target of ['dist', 'pack'])
    assert.match(scripts[target], /^npm run prepare:release &&/);
  const { extraResources } = parse(
    fs.readFileSync('electron-builder.yml', 'utf8'),
  );
  assert.ok(
    extraResources.some(
      ({ from, to }) => from === '.tmp/licenses' && to === 'licenses',
    ),
  );
});

test('the installer targets use the MekStation artwork', () => {
  const config = parse(fs.readFileSync('electron-builder.yml', 'utf8'));
  for (const platform of ['linux', 'mac', 'win']) {
    const icon = config[platform].icon ?? config.icon;
    assert.ok(icon && fs.existsSync(path.join('desktop', icon)), platform);
  }
});

test('the installer inventory rejects a missing update feed on each platform', (t) => {
  const { steps } = parse(
    fs.readFileSync('.github/workflows/release.yml', 'utf8'),
  ).jobs.build;
  const check = steps.find(
    (step) => step.name === 'Validate installer inventory',
  ).run;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-feeds-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const upload = path.join(root, 'release-upload');
  fs.mkdirSync(upload);
  for (const name of [
    'app.AppImage',
    'app.deb',
    'app.tar.gz',
    'MekStation-2.2.0-win-x64.exe',
    'MekStation-2.2.0-portable.exe',
    'MekStation-2.2.0-mac-x64.dmg',
    'MekStation-2.2.0-mac-x64.zip',
  ])
    fs.writeFileSync(path.join(upload, name), 'installer');
  for (const [platform, feed] of [
    ['linux', 'latest-linux.yml'],
    ['win', 'latest.yml'],
    ['mac-x64', 'latest-mac-x64.yml'],
  ]) {
    const result = spawnSync('bash', ['-c', check], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        PLATFORM: platform,
        MAC_ARCH: 'x64',
        APP_VERSION: '2.2.0',
      },
    });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(feed), result.stderr);
  }
});

test('the Linux launcher identifies this release and keeps the Electron sandbox', () => {
  const { buildVersion, linux, appImage } = parse(
    fs.readFileSync('electron-builder.yml', 'utf8'),
  );
  const { name, desktopName } = JSON.parse(
    fs.readFileSync('desktop/package.json', 'utf8'),
  );
  assert.equal(buildVersion, undefined);
  assert.equal(desktopName, name + '.desktop');
  assert.equal(linux.syncDesktopName, true);
  assert.deepEqual(appImage.executableArgs, []);
});

test('Linux builds the tar last in its own tree, free of deb-specific files', () => {
  const { steps } = parse(
    fs.readFileSync('.github/workflows/release.yml', 'utf8'),
  ).jobs.build;
  const linux = steps.find(
    (step) => step.name === 'Build Electron application (Linux)',
  );
  assert.match(
    linux.run,
    /--linux AppImage deb .*--publish never\s+.*--linux tar\.gz .*--publish never/,
  );
});
