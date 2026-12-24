import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildIdentity, fingerprintFiles } from '../next/build-identity.mjs';

test('the fingerprint changes with a rule or its name, not with a test', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-identity-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  const fingerprint = () =>
    fingerprintFiles(dir, /\.ts$/, /(^|\/)__[a-z]+__\//);

  write('rules/heat.ts', 'one');
  write('rules/__tests__/heat.ts', 'a test');
  const before = fingerprint();
  write('rules/__tests__/heat.ts', 'another test');
  write('rules/heat.md', 'a note');
  assert.equal(fingerprint(), before);

  write('rules/heat.ts', 'two');
  const changed = fingerprint();
  assert.notEqual(changed, before);
  fs.renameSync(path.join(dir, 'rules/heat.ts'), path.join(dir, 'heat.ts'));
  assert.notEqual(fingerprint(), changed);

  assert.equal(fingerprintFiles(path.join(dir, 'none'), /./), undefined);
});

test('a folder that is not there gives no fingerprint, however often it is asked', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-identity-'));
  const names = ['NEXT_PUBLIC_RULES_FINGERPRINT', 'CATALOG_FINGERPRINT'];
  const before = names.map((name) => process.env[name]);
  for (const name of names) delete process.env[name];
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    names.forEach((name, index) => {
      if (before[index] === undefined) delete process.env[name];
      else process.env[name] = before[index];
    });
  });

  buildIdentity(dir);
  assert.deepEqual(Object.values(buildIdentity(dir)), [undefined, undefined]);
});
