import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recordedSheetCells } from '../scripts/e2e/play-box-sheets';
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

test('the sheet follows direct hits and the arm and rear armor lost with a torso', () => {
  const unit = {
    id: 'locust',
    side: 'opponent',
    armorByLocation: { left_arm: 4, left_torso: 8, left_torso_rear: 2 },
    structureByLocation: { left_arm: 3, left_torso: 5 },
  };
  const event = (
    sequence: number,
    type: string,
    payload: Record<string, unknown>,
  ) => ({
    id: String(sequence),
    gameId: 'roster',
    timestamp: '2026-12-26T00:00:00Z',
    sequence,
    turn: 1,
    phase: 'weapon_attack',
    type,
    payload,
  });
  const hits = [
    event(0, 'game_created', {
      units: [unit],
      config: { mapRadius: 4, optionalRules: [] },
      wholeTorsoLoss: true,
    }),
    event(1, 'damage_applied', {
      unitId: unit.id,
      location: 'left_arm',
      damage: 2,
      armorRemaining: 2,
      structureRemaining: 3,
      locationDestroyed: false,
    }),
  ];
  assert.deepEqual(recordedSheetCells(hits).locust, [
    'location-armor-left_arm=2',
    'location-armor-left_torso=8',
    'location-armor-left_torso_rear=2',
    'location-structure-left_arm=3',
    'location-structure-left_torso=5',
  ]);
  hits.push(
    event(2, 'damage_applied', {
      unitId: unit.id,
      location: 'left_torso',
      damage: 13,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
  );
  assert.deepEqual(recordedSheetCells(hits).locust, [
    'location-armor-left_arm=0',
    'location-armor-left_torso=0',
    'location-armor-left_torso_rear=0',
    'location-structure-left_arm=0',
    'location-structure-left_torso=0',
  ]);
});
