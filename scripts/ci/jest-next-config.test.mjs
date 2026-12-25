import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

// next.config.ts is not in the keys of the saved test passes
// (GLOBAL_FILES in scripts/jest/cached-tests.js). That holds only while nothing
// from it reaches a test: neither through Jest's settings nor the environment.
const run = (args) =>
  execFileSync(process.execPath, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, JEST_SPLIT_CORPUS: 'true' },
  });

test('no Jest project takes a setting that next/jest makes from next.config.ts', () => {
  const { configs } = JSON.parse(
    run([
      'node_modules/jest/bin/jest.js',
      '--showConfig',
      '--runTestsByPath',
      'x',
    ]),
  );
  assert.deepEqual(configs.map((config) => config.displayName.name).sort(), [
    'a11y',
    'corpus',
    'unit',
  ]);
  for (const { displayName, moduleNameMapper, transform } of configs) {
    assert.equal(moduleNameMapper.length, 2, displayName.name);
    assert.equal(transform.length, 1, displayName.name);
    assert.match(transform[0][1], /config\/jest\/lazy-swc-transform\.js$/);
  }
});

test('loading next.config.ts changes no variable that a test could read', () => {
  const changed = JSON.parse(
    run([
      '-e',
      `const before = { ...process.env };
       const { default: load } = require('next/dist/server/config');
       const { PHASE_TEST } = require('next/constants');
       load(PHASE_TEST, process.cwd(), { silent: true }).then(() => {
         const names = new Set([...Object.keys(before), ...Object.keys(process.env)]);
         console.log(JSON.stringify([...names].filter((n) => before[n] !== process.env[n])));
       });`,
    ])
      .trim()
      .split('\n')
      .at(-1),
  );
  // Next sets this one itself, whatever our file says.
  assert.deepEqual(
    changed.filter((name) => name !== 'RUST_MIN_STACK'),
    [],
  );
});
