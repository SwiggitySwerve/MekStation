/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import {
  GameEventType,
  type IRepresentedMinefieldState,
  type IUnitDestroyedPayload,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import {
  scriptedD6Random,
  createPhysicalGrid,
  createDominoChargeGrid,
  createBlockedDominoChargeGrid,
  runPhase,
  runPhaseWithState,
  damageEventsFor,
  resolvedPayload,
  expectPendingPSR,
  expectUnmoved,
  createDominoChargeState,
} from './physicalAttackRunner.behavior.test-helpers';

it('applies represented emp coordinate minefield effects during domino fallout without conventional damage', () => {
  const mineCoord = { q: 1, r: 3 };
  const empMinefield: IRepresentedMinefieldState = {
    type: 'emp',
    damagePerLeg: 5,
    source: 'scenario',
  };
  const state = createDominoChargeState({
    minefields: {
      '1,3': empMinefield,
    },
  });
  const { events, result } = runPhaseWithState(
    'charge',
    state,
    createDominoChargeGrid(),
    {
      // Allow for 2d6 per normal charge location before the minefield check.
      random: scriptedD6Random(Array.from({ length: 48 }, () => 6)),
    },
  );

  expect(resolvedPayload(events).displacements).toContainEqual({
    unitId: 'domino-tail',
    from: { q: 1, r: 2 },
    to: mineCoord,
    reason: 'domino',
  });
  expect(result.units['domino-tail']).toMatchObject({
    position: mineCoord,
    damageThisPhase: 0,
    armor: state.units['domino-tail'].armor,
    shutdown: true,
    empShutdownTurns: expect.any(Number),
  });
  expect(damageEventsFor(events, 'domino-tail')).toEqual([]);
  expect(
    events.find(
      (event) => event.type === GameEventType.EmpMinefieldEffectApplied,
    )?.payload,
  ).toMatchObject({
    unitId: 'domino-tail',
    hex: mineCoord,
    effect: 'shutdown',
    source: 'minefield',
  });
  expect(
    events.find((event) => event.type === GameEventType.MinefieldChanged)
      ?.payload,
  ).toEqual({
    hex: mineCoord,
    operation: 'remove',
    reason: 'movement_detonation',
    // Everybody sees a field go off, so the event names it.
    minefield: expect.objectContaining({ type: 'emp' }),
    sourceUnitId: 'domino-tail',
  });
  // One EMP pulse uses the field up (TWGameManager.checkEMPMines :8532-8581).
  expect(result.minefields?.['1,3']).toBeUndefined();
  expectPendingPSR(result, 'domino-tail', PSRTrigger.DominoEffect, {
    reason: 'Domino effect',
    additionalModifier: 0,
  });
});

it('does not emit partial charge domino displacement when the downstream chain is blocked', () => {
  const state = createDominoChargeState();
  const { events, result } = runPhaseWithState(
    'charge',
    state,
    createBlockedDominoChargeGrid(),
  );

  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'charge',
    hit: true,
    damage: 26,
  });
  expect(resolvedPayload(events).displacements).toBeUndefined();
  expect(result.units['opponent-1'].position).toEqual({ q: 1, r: 0 });
  expect(result.units['domino-blocker'].position).toEqual({ q: 1, r: 1 });
  expect(result.units['domino-tail'].position).toEqual({ q: 1, r: 2 });
  expect(result.units['player-1'].position).toEqual({ q: 0, r: 0 });
  expect(result.units['domino-blocker'].pendingPSRs).not.toContainEqual(
    expect.objectContaining({ reasonCode: PSRTrigger.DominoEffect }),
  );
  expect(result.units['domino-tail'].pendingPSRs).not.toContainEqual(
    expect.objectContaining({ reasonCode: PSRTrigger.DominoEffect }),
  );
  expect(result.units['opponent-1'].pendingPSRs).not.toContainEqual(
    expect.objectContaining({ reasonCode: PSRTrigger.Charged }),
  );
  expect(result.units['player-1'].pendingPSRs).not.toContainEqual(
    expect.objectContaining({ reasonCode: PSRTrigger.Charged }),
  );
});

it('keeps a successful charge in place when target displacement is blocked', () => {
  const { events, result } = runPhase('charge', {
    attacker: {
      movementThisTurn: MovementType.Run,
      hexesMovedThisTurn: 5,
    },
    grid: createPhysicalGrid({ blockChargeDisplacement: true }),
  });
  const destroyed = events.find(
    (event) =>
      event.type === GameEventType.UnitDestroyed &&
      (event.payload as IUnitDestroyedPayload).cause ===
        'impossible_displacement',
  );

  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'charge',
    hit: true,
    damage: 26,
  });
  expect(resolvedPayload(events).displacements).toBeUndefined();
  expect(damageEventsFor(events, 'opponent-1')).toHaveLength(6);
  expect(damageEventsFor(events, 'player-1').length).toBeGreaterThan(0);
  expect(destroyed).toBeUndefined();
  expectUnmoved(result);
  expect(result.units['opponent-1'].pendingPSRs).not.toContainEqual(
    expect.objectContaining({ reasonCode: PSRTrigger.Charged }),
  );
  expect(result.units['player-1'].pendingPSRs).not.toContainEqual(
    expect.objectContaining({ reasonCode: PSRTrigger.Charged }),
  );
});

it.each([
  ['too high to climb', { displacementElevation: 3 }],
  ['impassable terrain', { chargeDisplacementTerrain: 'impassable' }],
  [
    'overgrown woods terrain',
    {
      chargeDisplacementTerrain: JSON.stringify([
        { type: TerrainType.HeavyWoods, level: 3 },
      ]),
    },
  ],
])(
  'keeps a successful charge in place when displacement destination is %s',
  (_label, destination) => {
    const { events, result } = runPhase('charge', {
      attacker: {
        movementThisTurn: MovementType.Run,
        hexesMovedThisTurn: 5,
      },
      grid: createPhysicalGrid(destination),
    });

    expect(resolvedPayload(events)).toMatchObject({
      attackType: 'charge',
      hit: true,
      damage: 26,
    });
    expect(resolvedPayload(events).displacements).toBeUndefined();
    expectUnmoved(result);
    expect(result.units['opponent-1'].pendingPSRs).not.toContainEqual(
      expect.objectContaining({ reasonCode: PSRTrigger.Charged }),
    );
    expect(result.units['player-1'].pendingPSRs).not.toContainEqual(
      expect.objectContaining({ reasonCode: PSRTrigger.Charged }),
    );
  },
);
