/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import {
  GameEventType,
  GamePhase,
  type IMinefieldChangedPayload,
  type IRepresentedMinefieldState,
  PSRTrigger,
} from '@/types/gameplay';

import {
  EXPLICIT_UNSUPPORTED_MINEFIELD_VARIANT_TYPES,
  scriptedD6Random,
  createDominoChargeGrid,
  runPhaseWithState,
  damageEventsFor,
  resolvedPayload,
  expectPendingPSR,
  createDominoChargeState,
} from './physicalAttackRunner.behavior.test-helpers';

it('queues represented inferno coordinate minefield heat when domino displacement enters it', () => {
  const mineCoord = { q: 1, r: 3 };
  const state = createDominoChargeState({
    minefields: {
      '1,3': {
        type: 'inferno',
        damagePerLeg: 10,
        density: 10,
        source: 'scenario',
      },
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
  const minefieldChanged = events.find(
    (event) =>
      event.type === GameEventType.MinefieldChanged &&
      (event.payload as IMinefieldChangedPayload).operation === 'set',
  );
  const minefieldPayload = minefieldChanged?.payload as
    | IMinefieldChangedPayload
    | undefined;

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
    pendingExternalHeat: 10,
    infernoBurning: true,
  });
  expect(damageEventsFor(events, 'domino-tail')).toEqual([]);
  expect(minefieldChanged?.phase).toBe(GamePhase.PhysicalAttack);
  expect(minefieldPayload).toMatchObject({
    operation: 'set',
    hex: mineCoord,
    reason: 'movement_detonation',
    sourceUnitId: 'domino-tail',
    minefield: {
      type: 'inferno',
      damagePerLeg: 10,
      density: 5,
      detonated: false,
      source: 'event',
    },
  });
  expectPendingPSR(result, 'domino-tail', PSRTrigger.DominoEffect, {
    reason: 'Domino effect',
    additionalModifier: 0,
  });
});

it.each<{ name: string; minefield: IRepresentedMinefieldState }>([
  {
    name: 'suppresses represented coordinate minefield fallout for detonated state during domino displacement',
    minefield: {
      type: 'conventional',
      damagePerLeg: 5,
      detonated: true,
      source: 'event',
    },
  },
  ...EXPLICIT_UNSUPPORTED_MINEFIELD_VARIANT_TYPES.map((type) => ({
    name: `does not treat ${type} coordinate minefield variants as represented domino fallout`,
    minefield: {
      type,
      damagePerLeg: 5,
      source: 'scenario',
    } satisfies IRepresentedMinefieldState,
  })),
])('$name', ({ minefield }) => {
  const mineCoord = { q: 1, r: 3 };
  const state = createDominoChargeState({
    minefields: { '1,3': minefield },
  });
  const { events, result } = runPhaseWithState(
    'charge',
    state,
    createDominoChargeGrid(),
    {
      random: scriptedD6Random(Array.from({ length: 28 }, () => 6)),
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
  });
  expect(damageEventsFor(events, 'domino-tail')).toEqual([]);
  expect(
    events.filter((event) => event.type === GameEventType.MinefieldChanged),
  ).toEqual([]);
  expect(result.minefields?.['1,3']).toEqual(minefield);
  expectPendingPSR(result, 'domino-tail', PSRTrigger.DominoEffect, {
    reason: 'Domino effect',
    additionalModifier: 0,
  });
});
