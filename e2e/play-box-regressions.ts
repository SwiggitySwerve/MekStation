import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recordedRoster } from '../scripts/e2e/play-box-sheets';
import { checkResult, waitForActivationChange } from './play-box-checks';
import { openingWalkPending, verifyRosterViews } from './play-box-combat';

test('the phone walks once whether it goes first or Alpha holds first', () => {
  const hold = {
    type: 'movement_declared',
    payload: { movementType: 'stationary', hexesMoved: 0 },
  };
  const lock = { type: 'movement_locked', payload: {} };
  const walk = {
    type: 'movement_declared',
    payload: { movementType: 'walk', hexesMoved: 2 },
  };
  for (const opening of [[], [hold, lock, hold, lock]]) {
    assert.equal(openingWalkPending(opening), true);
    assert.equal(
      openingWalkPending([...opening, walk, lock, hold, lock]),
      false,
    );
  }
});

const draw = {
  type: 'game_ended',
  turn: 5,
  payload: { winner: 'draw', reason: 'turn_limit', turns: 5 },
};
function screens(round: number, host: string, guest = host, phone = host) {
  return [host, guest, phone].map((phase) => ({ round: String(round), phase }));
}

test('three agreeing labels still have to match the actual result', () => {
  checkResult(draw, screens(5, 'Draw'), true);
  for (const results of [
    screens(4, 'Draw'),
    screens(5, 'Shooting'),
    screens(5, 'Alpha wins'),
  ])
    assert.throws(() => checkResult(draw, results, true));
  assert.throws(() =>
    checkResult(
      { ...draw, payload: { ...draw.payload, reason: 'destruction' } },
      screens(5, 'Draw'),
      true,
    ),
  );
});

const win = {
  type: 'game_ended',
  turn: 4,
  payload: { winner: 'player', reason: 'destruction', turns: 4 },
};
const alphaWin = screens(4, 'You won', 'You won', 'You lost');
const bravoWin = screens(4, 'You lost', 'You lost', 'You won');

test('both Alpha seats and the Bravo phone see their own recorded result', () => {
  checkResult(win, alphaWin, false);
  checkResult(
    { ...win, payload: { ...win.payload, winner: 'opponent' } },
    bravoWin,
    false,
  );
  assert.throws(() => checkResult(win, alphaWin, true));
});

test('a reversed result or named winner fails even on just one seated page', () => {
  assert.throws(() => checkResult(win, bravoWin, false));
  assert.throws(() => checkResult(win, screens(4, 'Alpha wins'), false));
  for (const index of alphaWin.keys()) {
    for (const wrong of [bravoWin[index], { round: '4', phase: 'Alpha wins' }])
      assert.throws(() => checkResult(win, alphaWin.with(index, wrong), false));
  }
});

test('a delayed mirror cannot release a second order on the same activation', async () => {
  const readings = [4, 4, 3];
  await waitForActivationChange(4, async () => readings.shift()!);
  assert.equal(readings.length, 0);
  await waitForActivationChange(1, async () => 0);
});

function recordedHits() {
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
    actorId: 'locust',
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
  return hits;
}

test('the sheet follows direct hits and the arm and rear armor lost with a torso', () => {
  const hits = recordedHits();
  assert.deepEqual(recordedRoster(hits).locust.cells, [
    'location-armor-left_arm=2/4',
    'location-armor-left_torso=8',
    'location-armor-left_torso_rear=2',
    'location-structure-left_arm=3',
    'location-structure-left_torso=5',
  ]);
  hits.push({
    ...hits[1],
    id: '2',
    sequence: 2,
    payload: {
      unitId: 'locust',
      location: 'left_torso',
      damage: 13,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    },
  });
  assert.deepEqual(recordedRoster(hits).locust.cells, [
    'location-armor-left_arm=0/4',
    'location-armor-left_torso=0/8',
    'location-armor-left_torso_rear=0/2',
    'location-structure-left_arm=0/3',
    'location-structure-left_torso=0/5',
  ]);
});

const summary = ['destroyed'];
const sheet = [
  'destroyed',
  'heat-value=0',
  'location-armor-left_arm=2/4',
  'location-armor-left_torso=8',
  'location-armor-left_torso_rear=2',
  'location-structure-left_arm=3',
  'location-structure-left_torso=5',
];
function verifyLoss(alpha: string[], bravo: string[]) {
  const rows = recordedHits();
  rows.push({
    ...rows[1],
    id: '2',
    sequence: 2,
    type: 'unit_destroyed',
    payload: { unitId: 'locust', cause: 'pilot_death' },
  });
  verifyRosterViews(
    rows,
    [{ locust: alpha }, { locust: alpha }, { locust: bravo }],
    true,
  );
}
test('the two Alpha viewers get only the destruction sign for a Bravo loss', () => {
  verifyLoss(summary, sheet);
  assert.throws(() => verifyLoss(sheet, summary));
});
test('any opposing band on a wreck fails even when both viewers agree', () => {
  assert.throws(() => verifyLoss(['destroyed', 'Lightly Damaged'], sheet));
});
test('a surviving opponent still requires the correct damage band', () => {
  const verifyBand = (band: string) =>
    verifyRosterViews(
      recordedHits(),
      [{ locust: [band] }, { locust: [band] }, { locust: sheet.slice(1) }],
      true,
    );
  verifyBand('Lightly Damaged');
  assert.throws(() => verifyBand('Pristine'));
});
test('a wrong armor maximum fails even when the remaining points agree', () => {
  assert.throws(() =>
    verifyLoss(
      summary,
      sheet.map((line) => line.replace('2/4', '2/8')),
    ),
  );
});
