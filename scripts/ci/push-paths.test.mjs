// A push to main never starts a second workflow beside PR Checks, and every
// test file a workflow names exists.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const triggers = (file) =>
  parse(fs.readFileSync(`.github/workflows/${file}`, 'utf8')).on;

test('only PR Checks runs on a push to main, and what it leaves out runs daily', () => {
  const pushed = fs
    .readdirSync('.github/workflows')
    .filter((file) => triggers(file)?.push?.branches);
  assert.deepEqual(pushed, ['pr-checks.yml']);
  for (const file of ['pr-checks.yml', 'desktop-packs.yml']) {
    const on = triggers(file);
    assert.match(on.schedule?.[0]?.cron ?? '', /^\d+ \d+ \* \* \*$/, file);
    assert.ok('workflow_dispatch' in on, file);
  }
});

// Jest runs the files of --runTestsByPath that exist and says nothing of the
// rest, so a renamed test would leave its step unnoticed.
test('every test file a workflow names exists', () => {
  const missing = fs.readdirSync('.github/workflows').flatMap((workflow) => {
    const text = fs.readFileSync(`.github/workflows/${workflow}`, 'utf8');
    const named = text.match(
      /\b(?:src|packages|scripts|desktop)\/[\w./[\]-]+\.test\.\w+/g,
    );
    return (named ?? [])
      .filter((file) => !fs.existsSync(file))
      .map((file) => `${workflow}: ${file}`);
  });
  assert.deepEqual(missing, []);
});
