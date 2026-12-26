import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkResult, waitForActivationChange } from './play-box-checks';

const draw = {
  type: 'game_ended',
  turn: 5,
  payload: { winner: 'draw', reason: 'turn_limit', turns: 5 },
};
const screens = (status: string) => [status, status, status];
test('three agreeing labels still have to match the actual result', () => {
  checkResult(draw, screens('Round 5 Draw'), true);
  for (const label of [
    'Round 4 Draw',
    'Round 5 Shooting',
    'Round 5 Alpha wins',
  ])
    assert.throws(() => checkResult(draw, screens(label), true));
  const win = {
    type: 'game_ended',
    turn: 4,
    payload: { winner: 'player', reason: 'destruction', turns: 4 },
  };
  checkResult(win, screens('Round 4 Alpha wins'), false);
  assert.throws(() => checkResult(win, screens('Round 4 Alpha wins'), true));
  assert.throws(() =>
    checkResult(
      { ...draw, payload: { ...draw.payload, reason: 'destruction' } },
      screens('Round 5 Draw'),
      true,
    ),
  );
});
test('a delayed mirror cannot release a second order on the same activation', async () => {
  const readings = [4, 4, 3];
  await waitForActivationChange(4, async () => readings.shift()!);
  assert.equal(readings.length, 0);
  await waitForActivationChange(1, async () => 0);
});
