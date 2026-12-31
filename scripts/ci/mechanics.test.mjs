import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { mechanicsFiles, verifyMechanics } from '../jest/test-mechanics.mjs';

test('one focused run covers both areas, or exactly the requested area', () => {
  const battle = mechanicsFiles(['battle']);
  const campaign = mechanicsFiles(['campaign']);
  assert.ok(battle.length && campaign.length);
  assert.ok(battle.every((file) => file.startsWith('packages/engine/')));
  assert.ok(
    campaign.every((file) => file.startsWith('src/__tests__/integration/')),
  );
  assert.deepEqual(mechanicsFiles([]), [...battle, ...campaign]);
  for (const file of mechanicsFiles([])) assert.ok(existsSync(file), file);
  for (const args of [
    ['battel'],
    ['--listTests'],
    ['battle', 'extra'],
    ['constructor'],
  ])
    assert.throws(() => mechanicsFiles(args), /battle.*campaign/);
});

test('delivery exercises real combat recovery, campaign views and trade settlement on demand', () => {
  const delivery = mechanicsFiles(['delivery']);
  const names = delivery.map((file) => file.split('/').at(-1));
  for (const suite of [
    'combatReconnectSocket.test.ts',
    'ServerMatchHost.generationRecovery.test.ts',
    'campaignGuestViews.socket.test.ts',
    'handleRoomCodeGuestJoin.guestMirror.test.ts',
    'campaignCommandsRoute.liveHost.test.ts',
    'lateTradeSave.test.ts',
    'campaignOutcomeDuringFailedCommit.test.ts',
  ])
    assert.ok(names.includes(suite), suite);
  assert.equal(new Set(delivery).size, delivery.length);
  for (const file of delivery) assert.ok(existsSync(file), file);
  assert.throws(() => mechanicsFiles(['delivery', 'battle']), /Usage/);
});

test('each requested file must report passing assertions, even when Jest exits zero', () => {
  const files = ['first.test.ts', 'second.test.ts'];
  const passed = (file) => ({
    name: resolve(file),
    status: 'passed',
    assertionResults: [{ status: 'passed' }],
  });
  const [a, b] = files.map(passed);
  const check = (...testResults) =>
    verifyMechanics(files, JSON.stringify({ success: true, testResults }));
  check(b, a);
  assert.throws(() => verifyMechanics(files, ''), /report/);
  assert.throws(() => check(a), /second.test.ts/);
  assert.throws(() => check(a, a), /second.test.ts/);
  assert.throws(
    () => check(a, { ...b, assertionResults: [] }),
    /second.test.ts/,
  );
  for (const status of ['pending', 'todo', 'failed']) {
    assert.throws(
      () =>
        check(a, {
          ...b,
          assertionResults: [...b.assertionResults, { status }],
        }),
      /second.test.ts/,
    );
  }
});
