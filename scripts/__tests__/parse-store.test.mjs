import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { nameSuffix, openParseStore } from '../qc/parse-store.cjs';

const MODULE = fileURLToPath(new URL('../qc/parse-store.cjs', import.meta.url));

let folder;
let source;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'parse-store-'));
  source = path.join(folder, 'parser.js');
  fs.writeFileSync(source, 'one');
  process.env.MEKSTATION_PARSE_STORE = path.join(folder, 'store');
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const packs = () =>
  fs
    .readdirSync(process.env.MEKSTATION_PARSE_STORE)
    .map((name) => path.join(process.env.MEKSTATION_PARSE_STORE, name));

/** Looks `files` up in one run and returns the texts that had to be parsed. */
function lookUp(files, options) {
  const store = openParseStore('test', [source], options);
  const parsed = [];
  for (const [file, text] of Object.entries(files)) {
    const result = store.get(file, text, (suffix, given) => {
      parsed.push(given);
      return { suffix, text: given };
    });
    assert.deepEqual(result, { suffix: nameSuffix(file), text });
  }
  store.save();
  return parsed;
}

test('parses unchanged text once, wherever the file is', () => {
  assert.deepEqual(lookUp({ 'a/x.ts': 'x\n\ty', 'a/y.ts': 'y' }).length, 2);
  assert.deepEqual(lookUp({ 'a/x.ts': 'x\n\ty', 'b/z.ts': 'y' }), []);
});

test('parses changed text, and the same text under another kind of name', () => {
  lookUp({ 'x.ts': 'x' });
  assert.deepEqual(lookUp({ 'x.ts': 'changed' }), ['changed']);
  assert.deepEqual(lookUp({ 'x.tsx': 'x', 'x.d.ts': 'x' }), ['x', 'x']);
});

test('parses everything again when the parsing code changes', () => {
  lookUp({ 'x.ts': 'x' });
  fs.writeFileSync(source, 'two');
  assert.deepEqual(lookUp({ 'x.ts': 'x' }), ['x']);
});

test('ignores a damaged pack and replaces it', () => {
  for (const damage of [
    () => '',
    (text) => text.slice(0, -3),
    (text) => text.replace('"text":"x"', '"text":"y"'),
    (text) => text.slice(text.indexOf('\n') + 1),
  ]) {
    lookUp({ 'x.ts': 'x' });
    const [pack] = packs();
    fs.writeFileSync(pack, damage(fs.readFileSync(pack, 'utf8')));
    assert.deepEqual(lookUp({ 'x.ts': 'x' }), ['x']);
    assert.deepEqual(lookUp({ 'x.ts': 'x' }), []);
  }
});

test('works without a folder it can write to', () => {
  process.env.MEKSTATION_PARSE_STORE = path.join(source, 'below-a-file');
  assert.deepEqual(lookUp({ 'x.ts': 'x' }), ['x']);
  assert.deepEqual(lookUp({ 'x.ts': 'x' }), ['x']);
});

test('drops the entries that went unused longest above the limit', () => {
  const limit = { maxEntries: 2 };
  lookUp({ 'a.ts': 'a', 'b.ts': 'b' }, limit);
  lookUp({ 'a.ts': 'a', 'c.ts': 'c' }, limit);
  assert.deepEqual(lookUp({ 'a.ts': 'a', 'c.ts': 'c' }, limit), []);
  assert.deepEqual(lookUp({ 'b.ts': 'b' }, limit), ['b']);
});

test('keeps the packs of four code versions', () => {
  for (let version = 0; version < 6; version += 1) {
    fs.writeFileSync(source, `version ${version}`);
    lookUp({ 'x.ts': 'x' });
  }
  assert.equal(packs().length, 4);
  assert.deepEqual(lookUp({ 'x.ts': 'x' }), []);
});

test('stays whole while several processes write it', async () => {
  const script = `
    const { openParseStore } = require(${JSON.stringify(MODULE)});
    for (let round = 0; round < 15; round += 1) {
      const store = openParseStore('test', [${JSON.stringify(source)}]);
      for (const text of ['shared', process.argv[1] + round]) {
        const got = store.get('x.ts', text, (_, given) => ({ given }));
        if (got.given !== text) process.exit(1);
      }
      store.save();
    }`;
  const codes = await Promise.all(
    ['a', 'b', 'c', 'd'].map(
      (name) =>
        new Promise((resolve) => {
          spawn(process.execPath, ['-e', script, name], {
            stdio: 'inherit',
          }).on('close', resolve);
        }),
    ),
  );
  assert.deepEqual(codes, [0, 0, 0, 0]);
  const [pack, ...others] = packs();
  assert.deepEqual(others, [], 'no temporary file is left');
  assert.match(fs.readFileSync(pack, 'utf8'), /"given":"shared"/);
  const store = openParseStore('test', [source]);
  store.get('x.ts', 'shared', () => assert.fail('the pack is damaged'));
});
