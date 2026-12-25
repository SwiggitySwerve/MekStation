import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { formatInputs, runFormatCheck, splitFiles } from './format-check.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const script = path.join(repoRoot, 'scripts/ci/format-check.mjs');
const BAD_TS = 'export   const   a=   3   \n';
const BAD_JSON = '{   "a":1 }\n';

function initRepo(t) {
  const base = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'format-check-')),
  );
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = path.join(base, 'main');
  fs.mkdirSync(dir);
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: 'pipe',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    });
  const write = (file, content) => {
    const absolute = path.join(dir, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content);
  };
  git('init', '--quiet');
  write('.oxfmtrc.json', '{ "singleQuote": true }\n');
  write('.gitattributes', '* text=auto eol=lf\n');
  write('.gitignore', 'ignored/\nnode_modules/\n');
  write('.prettierignore', 'exempt/\n');
  write('src/a.ts', "export const a = 'a';\n");
  write('public/unit.json', '{ "a": 1 }\n');
  write('exempt/tracked.ts', BAD_TS);
  write('ignored/tracked.ts', BAD_TS);
  git('add', '-A');
  git('add', '-f', 'ignored/tracked.ts');
  git('commit', '--quiet', '--no-gpg-sign', '-m', 'base');
  return { base, dir, git, write };
}

async function check(root) {
  const lines = [];
  const status = await runFormatCheck(root, {
    env: {},
    log: (line) => lines.push(line),
  });
  const counts = lines[0].match(/(\d+) files, (\d+) without/);
  assert.ok(counts, lines[0]);
  return { status, unchecked: Number(counts[2]), lines };
}

const recordDir = (dir) => path.join(dir, '.git', 'format-check');

// Most of the time is spent waiting for oxfmt processes.
describe('format-check', { concurrency: 4 }, () => {
  test('a second run hands nothing to oxfmt, one edit hands over one file', async (t) => {
    const { dir, write } = initRepo(t);
    const cold = await check(dir);
    assert.equal(cold.status, 0);
    assert.ok(cold.unchecked > 0);
    assert.equal((await check(dir)).unchecked, 0);

    write('src/a.ts', "export const a = 'b';\n");
    const edited = await check(dir);
    assert.deepEqual([edited.status, edited.unchecked], [0, 1]);
  });

  test('catches a fault in tracked, untracked and public files until it is fixed', async (t) => {
    const { dir, write } = initRepo(t);
    assert.equal((await check(dir)).status, 0);
    for (const [file, bad] of [
      ['src/a.ts', BAD_TS],
      ['src/new file.ts', BAD_TS],
      ['public/unit.json', BAD_JSON],
    ]) {
      const absolute = path.join(dir, file);
      const good = fs.existsSync(absolute) ? fs.readFileSync(absolute) : null;
      write(file, bad);
      for (const run of ['first', 'second']) {
        const result = await check(dir);
        assert.notEqual(result.status, 0, `${file}, ${run} run`);
        assert.ok(result.lines.includes(file), `${file} is named`);
        assert.equal(result.unchecked, 1, `${file}, ${run} run`);
      }
      if (good) fs.writeFileSync(absolute, good);
      else fs.rmSync(absolute);
      assert.equal((await check(dir)).status, 0);
    }
  });

  test('a failed cold run still remembers the files that passed', async (t) => {
    const { dir, write } = initRepo(t);
    write('src/a.ts', BAD_TS);
    assert.equal((await check(dir)).status, 1);
    assert.equal((await check(dir)).unchecked, 1);
  });

  test('a file oxfmt cannot parse fails and gets no record', async (t) => {
    const { dir, write } = initRepo(t);
    assert.equal((await check(dir)).status, 0);
    write('src/a.ts', 'export const = ;\n');
    for (const run of ['first', 'second']) {
      const result = await check(dir);
      assert.notEqual(result.status, 0, run);
      assert.equal(result.unchecked, 1, run);
    }
  });

  test('catches CRLF line endings that Git calls clean', async (t) => {
    const { dir, git, write } = initRepo(t);
    assert.equal((await check(dir)).status, 0);
    write('src/a.ts', "export const a = 'a';\r\n");
    git('add', 'src/a.ts');
    assert.equal(git('status', '--porcelain'), '');
    assert.equal((await check(dir)).status, 1);
  });

  test('the same content under another name is checked again', async (t) => {
    const { dir, write } = initRepo(t);
    // Valid as Markdown, badly formatted as TypeScript.
    write('notes.md', 'a = 1\n');
    assert.equal((await check(dir)).status, 0);
    fs.renameSync(path.join(dir, 'notes.md'), path.join(dir, 'notes.ts'));
    assert.equal((await check(dir)).status, 1);
  });

  test('a changed config or ignore file starts from no records', async (t) => {
    const { dir, write } = initRepo(t);
    assert.equal((await check(dir)).status, 0);
    assert.equal((await check(dir)).unchecked, 0);

    write('.oxfmtrc.json', '{ "singleQuote": false }\n');
    const config = await check(dir);
    assert.equal(config.status, 1);
    assert.ok(config.unchecked > 1);
    assert.ok(config.lines.includes('src/a.ts'));
    write('.oxfmtrc.json', '{ "singleQuote": true }\n');
    assert.equal((await check(dir)).status, 0);

    for (const [file, text, exposed] of [
      ['.prettierignore', '# nothing\n', 'exempt/tracked.ts'],
      ['.gitignore', 'node_modules/\n', 'ignored/tracked.ts'],
    ]) {
      const before = fs.readFileSync(path.join(dir, file));
      write(file, text);
      const result = await check(dir);
      assert.equal(result.status, 1, file);
      assert.ok(result.unchecked > 1, file);
      assert.ok(result.lines.includes(exposed), file);
      fs.writeFileSync(path.join(dir, file), before);
    }
  });

  test('oxfmt, tailwindcss and .editorconfig are part of the inputs', (t) => {
    const { dir, write } = initRepo(t);
    const files = ['.gitignore', 'src/a.ts'];
    const seen = new Set([formatInputs(dir, files, '1.0.0')]);
    seen.add(formatInputs(dir, files, '1.0.1'));
    write('node_modules/tailwindcss/package.json', '{ "version": "4.0.0" }');
    seen.add(formatInputs(dir, files, '1.0.0'));
    write('.editorconfig', '[*]\nindent_size = 4\n');
    seen.add(formatInputs(dir, files, '1.0.0'));
    write('src/.gitignore', 'x\n');
    seen.add(formatInputs(dir, [...files, 'src/.gitignore'], '1.0.0'));
    assert.equal(seen.size, 5);

    // These import other files, so no hash of them would be complete.
    assert.equal(
      formatInputs(dir, [...files, 'tailwind.config.js'], '1.0.0'),
      null,
    );
    write(
      '.oxfmtrc.json',
      '{ "experimentalTailwindcss": { "stylesheet": "a" } }',
    );
    assert.equal(formatInputs(dir, files, '1.0.0'), null);
  });

  test('survives damaged, truncated and unusable records', async (t) => {
    const { dir, write } = initRepo(t);
    assert.equal((await check(dir)).status, 0);
    const [name] = fs.readdirSync(recordDir(dir));
    const recordFile = path.join(recordDir(dir), name);
    const good = fs.readFileSync(recordFile);

    write('src/a.ts', BAD_TS);
    for (const damaged of [
      Buffer.from([0, 255, 254, 10, 0]),
      good.subarray(0, good.length - 20),
      Buffer.from(good.map((byte) => byte ^ 1)),
      Buffer.alloc(0),
    ]) {
      fs.writeFileSync(recordFile, damaged);
      assert.equal((await check(dir)).status, 1);
      // The run repaired the records of everything that passed.
      assert.equal((await check(dir)).unchecked, 1);
    }

    fs.rmSync(recordFile);
    fs.mkdirSync(recordFile);
    t.mock.method(console, 'warn', () => {});
    assert.equal((await check(dir)).status, 1);
    write('src/a.ts', "export const a = 'a';\n");
    assert.equal((await check(dir)).status, 0);
  });

  test('an oversized record file shrinks to the files of this checkout', async (t) => {
    const { dir, write } = initRepo(t);
    assert.equal((await check(dir)).status, 0);
    const [name] = fs.readdirSync(recordDir(dir));
    const recordFile = path.join(recordDir(dir), name);
    fs.appendFileSync(recordFile, `${'0'.repeat(64)}\n`.repeat(260_000));
    write('src/a.ts', "export const a = 'b';\n");
    assert.equal((await check(dir)).unchecked, 1);
    assert.ok(fs.statSync(recordFile).size < 10_000);
    assert.equal((await check(dir)).unchecked, 0);
  });

  test('a new worktree starts with the records, and its faults are its own', async (t) => {
    const { base, dir, git } = initRepo(t);
    assert.equal((await check(dir)).status, 0);
    const linked = path.join(base, 'linked');
    git('worktree', 'add', '--quiet', '--detach', linked);
    assert.deepEqual(
      [(await check(linked)).status, (await check(linked)).unchecked],
      [0, 0],
    );
    fs.writeFileSync(path.join(linked, 'src/a.ts'), BAD_TS);
    assert.equal((await check(linked)).status, 1);
    assert.equal((await check(dir)).status, 0);
  });

  test('checks the same files as oxfmt --check .', async (t) => {
    const { dir, git, write } = initRepo(t);
    write('nested/.gitignore', 'local.ts\n');
    write('nested/local.ts', BAD_TS);
    write('nested/seen.ts', BAD_TS);
    write('.hidden/seen.ts', BAD_TS);
    write('node_modules/x/index.ts', BAD_TS);
    write('exempt/untracked.ts', BAD_TS);
    write('data.png', 'not a format oxfmt knows');
    write('inner/seen.ts', BAD_TS);
    git('init', '--quiet', 'inner');
    fs.rmSync(path.join(dir, 'public/unit.json'));
    fs.symlinkSync('../nested/seen.ts', path.join(dir, 'src/link.ts'));

    const plain = spawnSync(
      process.execPath,
      [
        path.join(repoRoot, 'node_modules/oxfmt/bin/oxfmt'),
        '--list-different',
        '.',
      ],
      { cwd: dir, encoding: 'utf8' },
    );
    const expected = plain.stdout.split('\n').filter(Boolean).sort();
    assert.deepEqual(expected, [
      '.hidden/seen.ts',
      'inner/seen.ts',
      'nested/seen.ts',
    ]);
    const { lines } = await check(dir);
    assert.deepEqual(lines.slice(1, -1), expected);
  });

  test('CI and --all check every file and leave records alone', (t) => {
    const { dir, write } = initRepo(t);
    const run = (env, ...args) =>
      spawnSync(process.execPath, [script, ...args], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, CI: '', ...env },
      });
    assert.equal(run({}).status, 0);
    const [name] = fs.readdirSync(recordDir(dir));
    const recordFile = path.join(recordDir(dir), name);
    const before = fs.readFileSync(recordFile);
    write('src/a.ts', BAD_TS);
    for (const result of [run({ CI: 'true' }), run({}, '--all')]) {
      assert.equal(result.status, 1);
      assert.match(result.stdout, /checking every file/);
      assert.match(result.stdout, /src\/a\.ts/);
    }
    assert.deepEqual(fs.readFileSync(recordFile), before);
  });

  test('splitting keeps every file once and respects the command length', () => {
    const files = Array.from({ length: 5000 }, (_, i) => `dir/${i}.ts`);
    for (const limit of [2_000, 200_000]) {
      const shares = splitFiles(files, limit);
      assert.deepEqual(shares.flat().sort(), [...files].sort());
      for (const share of shares) {
        assert.ok(share.join('   ').length <= limit);
      }
    }
    assert.equal(splitFiles(['a.ts']).length, 1);
  });
});
