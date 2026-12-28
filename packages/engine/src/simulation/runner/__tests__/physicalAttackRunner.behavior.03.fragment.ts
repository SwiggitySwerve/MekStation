/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { Facing, MovementType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createPhysicalGrid,
  createSameHexPhysicalGrid,
  runPhase,
  damageEventsFor,
  resolvedPayload,
  expectRefused,
  expectUnmoved,
} from './physicalAttackRunner.behavior.test-helpers';

it.each<{
  name: string;
  attackType: PhysicalAttackType;
  location: string;
  options: Parameters<typeof runPhase>[1];
}>([
  {
    name: 'rejects injected thrash declarations in non-clear same-hex terrain before side effects',
    attackType: 'thrash',
    location: 'TerrainNotClearOrPavement',
    options: {
      attacker: { prone: true },
      target: { position: { q: 0, r: 0 }, unitType: UnitType.INFANTRY },
      grid: createSameHexPhysicalGrid(TerrainType.LightWoods),
    },
  },
  {
    name: 'rejects injected physical declarations against swarming targets before side effects',
    attackType: 'kick',
    location: 'TargetSwarming',
    options: { target: { isSwarming: true } },
  },
  {
    name: 'rejects injected physical declarations against targets making DFA before side effects',
    attackType: 'kick',
    location: 'TargetMakingDFA',
    options: { target: { isMakingDFA: true } },
  },
  {
    name: 'rejects injected charge declarations against targets making displacement attacks before side effects',
    attackType: 'charge',
    location: 'TargetMakingDisplacementAttack',
    options: {
      attacker: { movementThisTurn: MovementType.Run, hexesMovedThisTurn: 5 },
      target: { isMakingDisplacementAttack: true },
    },
  },
  {
    name: 'rejects injected push declarations against targets pushing another unit before side effects',
    attackType: 'push',
    location: 'TargetPushingAnotherMek',
    options: {
      attacker: { facing: Facing.Southeast },
      target: {
        isMakingDisplacementAttack: true,
        isPushing: true,
        displacementAttackTargetId: 'third-unit',
      },
    },
  },
  {
    name: 'rejects injected physical declarations against targets inside another building before side effects',
    attackType: 'kick',
    location: 'TargetInsideBuilding',
    options: { target: { occupiedBuildingId: 'building-east' } },
  },
  {
    name: 'rejects injected physical declarations against airborne targets before side effects',
    attackType: 'kick',
    location: 'TargetAirborne',
    options: { target: { isAirborne: true } },
  },
])('$name', ({ attackType, location, options }) => {
  expectRefused(runPhase(attackType, options), attackType, location);
});

it('removes ejected units from runner physical target selection', () => {
  const { events, result } = runPhase('kick', {
    target: { hasEjected: true },
  });

  expect(events).toHaveLength(0);
  expect(damageEventsFor(events, 'opponent-1')).toHaveLength(0);
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it('removes retreated units from runner physical target selection', () => {
  const { events, result } = runPhase('kick', {
    target: { hasRetreated: true },
  });

  expect(events).toHaveLength(0);
  expect(damageEventsFor(events, 'opponent-1')).toHaveLength(0);
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it('hydrates runner jump MP for DFA reach against airborne VTOL targets', () => {
  const reachable = runPhase('dfa', {
    attacker: {
      movementThisTurn: MovementType.Jump,
      hexesMovedThisTurn: 4,
      piloting: 0,
    },
    target: { isAirborne: true, unitType: UnitType.VTOL },
    grid: createPhysicalGrid({ targetElevation: 5 }),
    movementCapabilitiesByUnit: new Map([
      ['player-1', { walkMP: 4, runMP: 6, jumpMP: 4 }],
    ]),
  });
  const reachablePayload = resolvedPayload(reachable.events);

  expect(reachablePayload.attackType).toBe('dfa');
  expect(Number.isFinite(reachablePayload.toHitNumber)).toBe(true);
  expect(reachablePayload.location).not.toBe('TargetAirborne');
  expect(reachablePayload.location).not.toBe('ElevationMismatch');

  const unreachable = runPhase('dfa', {
    attacker: {
      movementThisTurn: MovementType.Jump,
      hexesMovedThisTurn: 4,
    },
    target: { isAirborne: true, unitType: UnitType.VTOL },
    grid: createPhysicalGrid({ targetElevation: 5 }),
    movementCapabilitiesByUnit: new Map([
      ['player-1', { walkMP: 4, runMP: 6, jumpMP: 3 }],
    ]),
  });

  expect(resolvedPayload(unreachable.events)).toMatchObject({
    attackType: 'dfa',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    damage: 0,
    location: 'ElevationMismatch',
  });
  expect(damageEventsFor(unreachable.events, 'opponent-1')).toHaveLength(0);
  expect(damageEventsFor(unreachable.events, 'player-1')).toHaveLength(0);
  expect(unreachable.result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expect(unreachable.result.units['player-1'].pendingPSRs).toHaveLength(0);
});
