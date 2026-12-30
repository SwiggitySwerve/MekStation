import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import tar from 'tar-stream';

import { imageSourceFiles } from '../next/deployment-files.mjs';
import { verifyInstaller } from './package-contents.mjs';

const source = process.cwd();

async function fixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'package-contents-'));
  const write = (file, contents) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  };
  try {
    write('.next/standalone/server.js', 'server');
    write('.next/standalone/.next/BUILD_ID', 'build');
    for (const file of imageSourceFiles)
      write(`.next/standalone/${file}`, 'source');
    write('.next/static/hidden.js', 'static');
    write('desktop/dist/electron/main.js', 'desktop');
    write('public/record-sheets/sheet.svg', 'sheet');
    write('.next/standalone/public/record-sheets/sheet.svg', 'sheet');
    return await fn(root, write);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

/** The check as CI runs it; returns its error output, or null when it passed. */
function check(root, kind, ...extra) {
  const result = spawnSync(
    process.execPath,
    [path.join(source, 'scripts/ci/package-contents.mjs'), kind, ...extra],
    { cwd: root, encoding: 'utf8', timeout: 30000 },
  );
  return result.status === 0 ? null : result.stderr;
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

test('a Linux installer holds every unpacked file and the same public files', () =>
  fixture(async (root, write) => {
    const app = 'desktop/release/linux-unpacked';
    const sheet = `${app}/resources/next-standalone/public/record-sheets/sheet.svg`;
    const pack = async () =>
      write(
        'desktop/release-upload/MekStation.tar.gz',
        await tarGz(fileEntries(path.join(root, app), 'MekStation')),
      );
    write(`${app}/resources/next-standalone/server.js`, 'server');
    write(sheet, 'sheet');
    const folders = ['miniatures', 'miniature-mounts', 'miniature-weapons'];
    for (const folder of folders) {
      write(`public/${folder}/manifest.json`, 'manifest');
      write(
        `${app}/resources/next-standalone/public/${folder}/manifest.json`,
        'manifest',
      );
      write(`public/${folder}/local.board.glb`, 'local download');
    }
    write(`${app}/MekStation`, 'complete runtime');
    await pack();
    assert.equal(check(root, 'installers'), null);
    for (const folder of folders) {
      const model = `${app}/resources/next-standalone/public/${folder}/local.board.glb`;
      write(model, 'local download');
      await pack();
      assert.match(check(root, 'installers'), /Unexpected desktop model/);
      fs.unlinkSync(path.join(root, model));
    }
    write(`${app}/MekStation`, 'changed after packing');
    assert.match(check(root, 'installers'), /differ from complete unpacked/);
    write(sheet, 'wrong public');
    await pack();
    assert.match(check(root, 'installers'), /public byte mismatch/);
  }));

test('the web check refuses unknown arguments, a missing file and a changed public file', () =>
  fixture((root, write) => {
    assert.equal(check(root, 'web'), null);
    assert.match(check(root, 'unknown'), /Usage/);
    assert.match(check(root, 'web', '--omit'), /Usage/);
    fs.unlinkSync(path.join(root, '.next/standalone/.next/BUILD_ID'));
    assert.match(check(root, 'web'), /Missing from the build: .*BUILD_ID/);
    write('.next/standalone/.next/BUILD_ID', 'build');
    write('.next/standalone/public/record-sheets/sheet.svg', 'wrong');
    assert.match(check(root, 'web'), /public byte mismatch/);
    write('.next/standalone/public/record-sheets/sheet.svg', 'sheet');
    write('public/new.json', 'not packaged');
    assert.match(check(root, 'web'), /public byte mismatch: .*new\.json/);
    fs.unlinkSync(path.join(root, 'public/new.json'));
    fs.unlinkSync(path.join(root, '.next/static/hidden.js'));
    assert.match(check(root, 'web'), /Empty build folder: \.next\/static/);
  }));

test('the web check refuses a source file nobody listed and a missing listed one', () =>
  fixture((root, write) => {
    const extra = '.next/standalone/src/data/table.json';
    write(extra, '{}');
    assert.match(
      check(root, 'web'),
      /Unlisted source files in the build: src\/data\/table\.json/,
    );
    fs.unlinkSync(path.join(root, extra));
    assert.equal(check(root, 'web'), null);
    fs.unlinkSync(path.join(root, '.next/standalone', imageSourceFiles[0]));
    assert.match(
      check(root, 'web'),
      /Missing from the build: .*devClientMiddlewareManifest\.js/,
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
    await verify([]);
    const hardLink = {
      name: 'app/copy',
      type: 'link',
      linkname: `app/${runtime}/server.js`,
    };
    await verify([[hardLink]], 'app/copy');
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

test('a link may dangle inside the build but not lead out of it', (context) =>
  fixture((root, write) => {
    const link = path.join(root, '.next/standalone/node_modules/.bin/x');
    fs.mkdirSync(path.dirname(link), { recursive: true });
    try {
      fs.symlinkSync('../pkg/bin/x.js', link, 'file');
    } catch (error) {
      if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
      context.skip('this Windows account may not create links');
      return;
    }
    assert.equal(check(root, 'web'), null);
    fs.unlinkSync(link);
    write('outside.js', 'outside the package');
    fs.symlinkSync(path.join(root, 'outside.js'), link, 'file');
    assert.match(check(root, 'web'), /leads out of the package: .*outside\.js/);
  }));

test('every installer is checked, and none at all fails', () =>
  fixture((root, write) => {
    assert.notEqual(check(root, 'installers'), null);
    write('desktop/release-upload/latest.yml', 'version: 1');
    assert.match(check(root, 'installers'), /No installer was built/);
    write('desktop/release-upload/MekStation.exe', 'installer');
    assert.equal(check(root, 'installers'), null);
    write('desktop/release-upload/MekStation-portable.exe', '');
    assert.match(check(root, 'installers'), /Invalid installer output/);
    write('desktop/release-upload/MekStation-portable.exe', 'portable');
    write('desktop/release-upload/notes.txt', 'x');
    assert.match(check(root, 'installers'), /Unknown installer file/);
  }));
