/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import { MovementType, PSRTrigger } from '@/types/gameplay';

import {
  createPhysicalGrid,
  createDominoChargeGrid,
  runPhase,
  runPhaseWithState,
  damageEventsFor,
  resolvedPayload,
  expectPendingPSR,
  createDominoChargeState,
} from './physicalAttackRunner.behavior.test-helpers';

it('applies charge target clusters, attacker self-damage, and both PSRs', () => {
  const { events, result } = runPhase('charge', {
    attacker: {
      movementThisTurn: MovementType.Run,
      hexesMovedThisTurn: 5,
    },
  });

  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'charge',
    roll: 8,
    toHitNumber: 7,
    hit: true,
    // 65 t after 5 hexes: ceil(65 / 10.0 * 4) = 26 (TWRulesPhysical.java:257-266).
    damage: 26,
  });
  expect(damageEventsFor(events, 'opponent-1')).toHaveLength(6);
  expect(damageEventsFor(events, 'player-1').length).toBeGreaterThan(0);
  expectPendingPSR(result, 'opponent-1', PSRTrigger.Charged, {
    additionalModifier: 2,
  });
  expectPendingPSR(result, 'player-1', PSRTrigger.Charged, {
    additionalModifier: 2,
  });
});

it('applies source-backed charge displacement after a successful charge', () => {
  const { events, result } = runPhase('charge', {
    attacker: {
      movementThisTurn: MovementType.Run,
      hexesMovedThisTurn: 5,
    },
    grid: createPhysicalGrid(),
  });

  expect(resolvedPayload(events).displacements).toEqual([
    {
      unitId: 'opponent-1',
      from: { q: 1, r: 0 },
      to: { q: 1, r: 1 },
      reason: 'charge',
    },
    {
      unitId: 'player-1',
      from: { q: 0, r: 0 },
      to: { q: 1, r: 0 },
      reason: 'charge',
    },
  ]);
  expect(result.units['opponent-1'].position).toEqual({ q: 1, r: 1 });
  expect(result.units['player-1'].position).toEqual({ q: 1, r: 0 });
});

it('cascades source-backed charge displacement through occupied destinations', () => {
  const state = createDominoChargeState();
  const { events, result } = runPhaseWithState(
    'charge',
    state,
    createDominoChargeGrid(),
  );

  expect(resolvedPayload(events).displacements).toEqual([
    {
      unitId: 'opponent-1',
      from: { q: 1, r: 0 },
      to: { q: 1, r: 1 },
      reason: 'charge',
    },
    {
      unitId: 'domino-blocker',
      from: { q: 1, r: 1 },
      to: { q: 1, r: 2 },
      reason: 'domino',
    },
    {
      unitId: 'domino-tail',
      from: { q: 1, r: 2 },
      to: { q: 1, r: 3 },
      reason: 'domino',
    },
    {
      unitId: 'player-1',
      from: { q: 0, r: 0 },
      to: { q: 1, r: 0 },
      reason: 'charge',
    },
  ]);
  expect(result.units['domino-blocker'].position).toEqual({ q: 1, r: 2 });
  expect(result.units['domino-tail'].position).toEqual({ q: 1, r: 3 });
  expect(result.units['opponent-1'].position).toEqual({ q: 1, r: 1 });
  expect(result.units['player-1'].position).toEqual({ q: 1, r: 0 });
  expectPendingPSR(result, 'domino-blocker', PSRTrigger.DominoEffect, {
    reason: 'Domino effect',
    additionalModifier: 0,
  });
  expectPendingPSR(result, 'domino-tail', PSRTrigger.DominoEffect, {
    reason: 'Domino effect',
    additionalModifier: 0,
  });
});
