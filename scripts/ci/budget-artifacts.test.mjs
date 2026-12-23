import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import tar from 'tar-stream';

import { checkPackageMetrics, installerMetrics } from './budget-artifacts.mjs';
import { measureWeb, verifyInstaller } from './budget-census.mjs';
import { loadBudgets, serializeBudgets } from './budget-config.mjs';

const source = process.cwd();
test('former package byte breaches remain exact advisory measurements', () => {
  for (const metrics of [
    { standaloneStaticBytes: 400_000_001, webZipBytes: 100_000_001 },
    { kind: 'installers', installerBytes: 200_000_001 },
  ]) {
    const observation = {
      schema: 'mekstation/ci-package-metrics/v1',
      unit: 'bytes',
      files: [{ path: 'complete-output', bytes: 400_000_001 }],
      ...metrics,
    };
    const result = checkPackageMetrics(observation);
    assert.deepEqual(result.violations, []);
    assert.deepEqual(result.metrics, observation);
  }
});

async function fixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-package-'));
  const write = (file, contents) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  };
  try {
    write('config/ci/budgets.json', serializeBudgets(loadBudgets()));
    write('.next/standalone/server.js', 'server');
    write('.next/standalone/.next/BUILD_ID', 'build');
    write('.next/static/hidden.js', 'static');
    write('desktop/dist/electron/main.js', 'desktop');
    write('public/record-sheets/sheet.svg', 'sheet');
    write('.next/standalone/public/record-sheets/sheet.svg', 'sheet');
    return await fn(root, write);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
function run(root, args = [], env = process.env) {
  return spawnSync(
    process.execPath,
    [path.join(source, 'scripts/ci/budget-artifacts.mjs'), ...args],
    {
      cwd: root,
      encoding: 'utf8',
      env,
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

/** Gzipped tar of the given [header, content] entries. */
async function tarGz(entries) {
  const pack = tar.pack();
  for (const [header, content] of entries) pack.entry(header, content);
  pack.finalize();
  const chunks = [];
  for await (const chunk of pack) chunks.push(chunk);
  return gzipSync(Buffer.concat(chunks));
}

/** Tar entries for every file under directory, below the prefix. */
function fileEntries(directory, prefix) {
  return fs
    .readdirSync(directory, { recursive: true })
    .filter((name) => fs.statSync(path.join(directory, name)).isFile())
    .map((name) => [
      { name: `${prefix}/${name.split(path.sep).join('/')}` },
      fs.readFileSync(path.join(directory, name)),
    ]);
}

test('Linux installer must include every unpacked member and identical public bytes', () =>
  fixture(async (root, write) => {
    const unpacked = path.join(root, 'desktop/release/linux-unpacked');
    write(
      'desktop/release/linux-unpacked/resources/next-standalone/server.js',
      'server',
    );
    write(
      'desktop/release/linux-unpacked/resources/next-standalone/public/record-sheets/sheet.svg',
      'sheet',
    );
    write('desktop/release/linux-unpacked/MekStation', 'complete runtime');
    write('desktop/release-upload/MekStation.tar.gz', 'placeholder');
    const archive = path.join(root, 'desktop/release-upload/MekStation.tar.gz');
    const create = async () =>
      fs.writeFileSync(
        archive,
        await tarGz(fileEntries(unpacked, 'MekStation')),
      );
    await create();
    const complete = run(root, ['--kind', 'installers', '--report', 'r.json']);
    assert.equal(complete.status, 0, complete.stderr);
    assert.equal(
      JSON.parse(complete.stdout).installers[0].symlinks.escapingCount,
      0,
    );
    write(
      'desktop/release/linux-unpacked/MekStation',
      'omitted changed runtime',
    );
    assert.equal(
      run(root, ['--kind', 'installers', '--report', 'r.json']).status,
      1,
    );
    await create();
    write(
      'desktop/release/linux-unpacked/resources/next-standalone/public/record-sheets/sheet.svg',
      'wrong public',
    );
    await create();
    assert.equal(
      run(root, ['--kind', 'installers', '--report', 'r.json']).status,
      1,
    );
  }));

test('real web CLI reports complete hidden artifact bytes without configured size caps', () =>
  fixture((root) => {
    let result = run(root, ['--kind', 'web', '--report', 'report.json']);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(fs.readFileSync(path.join(root, 'report.json')));
    assert.ok(
      report.metrics.files.some(
        (f) => f.path === '.next/standalone/.next/BUILD_ID',
      ),
    );
    assert.equal(report.metrics.standaloneStaticBytes, 22); // server+build+static+public sheet
    fs.unlinkSync(path.join(root, 'config/ci/budgets.json'));
    result = run(root, ['--kind', 'web', '--report', 'report.json']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(root, 'report.json'))).violations,
      [],
    );
  }));

test('web boundary rejects missing/unknown inputs, omitted hidden output and mismatched public bytes', () =>
  fixture((root, write) => {
    assert.equal(
      run(root, ['--kind', 'unknown', '--report', 'r.json']).status,
      1,
    );
    assert.equal(
      run(root, ['--kind', 'web', '--report', 'r.json', '--omit', '.next'])
        .status,
      1,
    );
    fs.unlinkSync(path.join(root, '.next/standalone/.next/BUILD_ID'));
    assert.equal(run(root, ['--kind', 'web', '--report', 'r.json']).status, 1);
    write('.next/standalone/.next/BUILD_ID', 'build');
    write('.next/standalone/public/record-sheets/sheet.svg', 'wrong');
    assert.equal(run(root, ['--kind', 'web', '--report', 'r.json']).status, 1);
  }));

test('existing ZIP omission/tampering cannot count as the same complete artifact', () =>
  fixture((root) => {
    const result = run(root, ['--kind', 'web', '--report', 'r.json']);
    assert.equal(result.status, 0, result.stderr);
    fs.writeFileSync(path.join(root, 'web-build.zip'), 'not a zip');
    const archive = path.join(root, 'web-build.zip');
    const verify = () => measureWeb(root, archive, { verifyExisting: true });
    assert.throws(verify, /Not a ZIP archive/);
    assert.equal(run(root, ['--kind', 'web', '--report', 'r.json']).status, 0);
    const zip = fs.readFileSync(archive);
    assert.equal(verify().webZipBytes, zip.length);
    // Same size, different bytes; then a file the ZIP never saw.
    fs.writeFileSync(path.join(root, '.next/static/hidden.js'), 'STATIC');
    assert.throws(verify, /ZIP byte mismatch/);
    fs.writeFileSync(path.join(root, '.next/static/hidden.js'), 'static');
    fs.writeFileSync(path.join(root, '.next/static/new.js'), 'new');
    assert.throws(verify, /ZIP inventory differs/);
    fs.unlinkSync(path.join(root, '.next/static/new.js'));
    const corrupt = Buffer.from(zip);
    corrupt[corrupt.indexOf('PK\x01\x02') + 16] ^= 0xff; // recorded CRC
    fs.writeFileSync(archive, corrupt);
    assert.throws(verify, /Corrupt ZIP member/);
    assert.throws(
      () => measureWeb(root, path.join(root, 'public/web-build.zip')),
      /outside artifact inputs/,
    );
  }));

test('installer members cannot traverse, repeat, leave the root or be special files', () =>
  fixture(async (root, write) => {
    const unpacked = path.join(root, 'unpacked');
    const runtime = 'resources/next-standalone';
    write(`unpacked/${runtime}/server.js`, 'server');
    write(`unpacked/${runtime}/public/sheet.svg`, 'sheet');
    write('unpacked/copy', 'server');
    write(`unpacked/${runtime}/public/record-sheets/sheet.svg`, 'sheet');
    write('public/sheet.svg', 'sheet');
    const archive = path.join(root, 'installer.tar.gz');
    const verify = async (extra, omit = '') => {
      const entries = fileEntries(unpacked, 'app').filter(
        ([header]) => header.name !== omit,
      );
      fs.writeFileSync(archive, await tarGz([...entries, ...extra]));
      return verifyInstaller(archive, unpacked, path.join(root, 'public'));
    };
    assert.equal((await verify([])).members, 4);
    const hardLink = {
      name: 'app/copy',
      type: 'link',
      linkname: `app/${runtime}/server.js`,
    };
    assert.equal((await verify([[hardLink]], 'app/copy')).members, 4);
    for (const [header, message] of [
      [{ name: 'app/../escape' }, /Unsafe\/duplicate/],
      [{ name: 'app//etc/passwd' }, /Unsafe\/duplicate/],
      [{ name: 'app/copy' }, /Unsafe\/duplicate/],
      [{ name: 'elsewhere' }, /outside application root/],
      [{ name: `other/${runtime}/server.js` }, /missing\/ambiguous/],
      [{ name: 'app/pipe', type: 'fifo' }, /Unknown installer member type/],
      [{ name: 'app/dangling', type: 'link', linkname: 'no' }, /unreadable/],
      [{ name: 'app/extra' }, /differ from complete unpacked/],
    ])
      await assert.rejects(
        verify([[header, header.type ? undefined : 'x']]),
        message,
        header.name,
      );
  }));

test('web census distinguishes present and dangling npm links and rejects real escapes', (context) =>
  fixture((root, write) => {
    const relative = '.next/standalone/node_modules/.bin/x';
    const link = path.join(root, relative);
    const target = '../pkg/bin/x.js';
    write('.next/standalone/node_modules/pkg/bin/x.js', 'semver runtime');
    fs.mkdirSync(path.dirname(link), { recursive: true });
    try {
      fs.symlinkSync(target, link, 'file');
    } catch (error) {
      if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
      context.skip(
        'Windows account lacks file-symlink privilege; Linux Static Checks must run the real-link contract',
      );
      return;
    }
    const result = run(root, ['--kind', 'web', '--report', 'r.json']);
    assert.equal(result.status, 0, result.stderr);
    const { metrics } = JSON.parse(fs.readFileSync(path.join(root, 'r.json')));
    assert.deepEqual(metrics.symlinks.paths, [relative]);
    assert.equal(metrics.symlinks.count, 1);
    assert.equal(metrics.symlinks.danglingCount, 0);
    assert.equal(metrics.symlinks.escapingCount, 0);
    assert.equal(
      metrics.files.find((entry) => entry.path === relative).targetStatus,
      'present',
    );
    assert.equal(
      metrics.files.find((entry) => entry.path === relative).bytes,
      Buffer.byteLength(target),
    );
    assert.equal(
      metrics.standaloneStaticBytes,
      22 + Buffer.byteLength('semver runtime') + Buffer.byteLength(target),
    );
    fs.unlinkSync(
      path.join(root, '.next/standalone/node_modules/pkg/bin/x.js'),
    );
    const missing = run(root, ['--kind', 'web', '--report', 'missing.json']);
    assert.equal(missing.status, 0, missing.stderr);
    const dangling = JSON.parse(
      fs.readFileSync(path.join(root, 'missing.json')),
    ).metrics;
    assert.deepEqual(dangling.symlinks.danglingPaths, [relative]);
    assert.equal(dangling.symlinks.danglingCount, 1);
    assert.equal(dangling.symlinks.escapingCount, 0);
    assert.equal(
      dangling.files.find((entry) => entry.path === relative).target,
      target,
    );
    assert.equal(
      dangling.files.find((entry) => entry.path === relative).targetStatus,
      'dangling-in-root',
    );
    fs.unlinkSync(link);
    write('outside.js', 'outside artifact root');
    fs.symlinkSync(path.join(root, 'outside.js'), link, 'file');
    const escaping = run(root, ['--kind', 'web', '--report', 'r.json']);
    assert.equal(escaping.status, 1);
    assert.match(escaping.stderr, /Escaping artifact link/);
    assert.match(escaping.stderr, /target=.*outside\.js/);
    assert.match(escaping.stderr, /resolved=.*outside\.js/);
    assert.match(escaping.stderr, /artifactRoot=/);
    fs.unlinkSync(path.join(root, 'outside.js'));
    assert.equal(run(root, ['--kind', 'web', '--report', 'r.json']).status, 1);
  }));

test('web measurement keeps both its report and exact ZIP beside the requested external output', () =>
  fixture((root) => {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-external-'));
    try {
      const report = path.join(output, 'web.json');
      const result = run(root, ['--kind', 'web', '--report', report]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(
        JSON.parse(fs.readFileSync(report)).metrics.archive.path,
        path.join(output, 'web-build.zip'),
      );
      assert.ok(fs.existsSync(path.join(output, 'web-build.zip')));
      assert.ok(!fs.existsSync(path.join(root, 'budget-output')));
      assert.ok(!fs.existsSync(path.join(root, 'web-build.zip')));
    } finally {
      fs.rmSync(output, { recursive: true, force: true });
    }
  }));

test('installer CLI counts every installer, rejects missing inventory and cannot accept subsets', () =>
  fixture(async (root, write) => {
    assert.equal(
      run(root, ['--kind', 'installers', '--report', 'r.json']).status,
      1,
    );
    write('desktop/release-upload/MekStation.exe', 'small');
    write('desktop/release-upload/MekStation-portable.exe', 'larger installer');
    const result = run(root, ['--kind', 'installers', '--report', 'r.json']);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(fs.readFileSync(path.join(root, 'r.json')));
    assert.equal(
      report.metrics.installerBytes,
      Buffer.byteLength('larger installer'),
    );
    assert.deepEqual(report.violations, []);
    assert.equal((await installerMetrics(root)).files.length, 2);
    assert.equal(
      run(root, [
        '--kind',
        'installers',
        '--report',
        'r.json',
        '--file',
        'MekStation.exe',
      ]).status,
      1,
    );
    assert.throws(() =>
      checkPackageMetrics({
        schema: 'unknown',
        unit: 'bytes',
        files: [],
      }),
    );
  }));

test('installer census records the archive compression level and unpacked bytes', () =>
  fixture((root, write) => {
    write('desktop/release-upload/MekStation.exe', 'installer');
    write('desktop/release/linux-unpacked/MekStation', 'runtime');
    write('desktop/release/linux-unpacked/resources/app.asar', 'asar');
    const { ELECTRON_BUILDER_COMPRESSION_LEVEL: _ignored, ...base } =
      process.env;
    const census = (env) => {
      const result = run(
        root,
        ['--kind', 'installers', '--report', 'r.json'],
        env,
      );
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(fs.readFileSync(path.join(root, 'r.json'))).metrics;
    };
    const release = census(base);
    assert.equal(release.compressionLevel, 'default(9)');
    assert.equal(
      release.unpackedBytes,
      Buffer.byteLength('runtime') + Buffer.byteLength('asar'),
    );
    assert.equal(
      census({ ...base, ELECTRON_BUILDER_COMPRESSION_LEVEL: '3' })
        .compressionLevel,
      '3',
    );
    fs.rmSync(path.join(root, 'desktop/release/linux-unpacked'), {
      recursive: true,
    });
    assert.equal(census(base).unpackedBytes, null);
  }));
