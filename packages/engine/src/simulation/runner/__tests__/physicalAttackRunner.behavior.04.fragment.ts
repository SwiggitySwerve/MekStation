/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { Facing, MovementType, PSRTrigger } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createPhysicalGrid,
  runPhase,
  damageEventsFor,
  resolvedPayload,
  expectRefused,
  expectUnmoved,
} from './physicalAttackRunner.behavior.test-helpers';

it('uses target motion type for runner DFA reach against airborne WIGE vehicles', () => {
  const unreachable = runPhase('dfa', {
    attacker: {
      movementThisTurn: MovementType.Jump,
      hexesMovedThisTurn: 4,
    },
    target: {
      isAirborne: true,
      unitType: UnitType.VEHICLE,
      motionType: GroundMotionType.WIGE,
    },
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
});

it('rejects injected physical declarations by evading attackers before side effects', () => {
  const { events, result } = runPhase('kick', {
    attacker: { isEvading: true },
  });

  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'kick',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    damage: 0,
    location: 'AttackerEvading',
  });
  expect(damageEventsFor(events, 'opponent-1')).toHaveLength(0);
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it('rejects injected physical declarations by cargo-interacting attackers before side effects', () => {
  const { events, result } = runPhase('kick', {
    attacker: { isLoadingOrUnloadingCargo: true },
  });

  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'kick',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    damage: 0,
    location: 'AttackerCargoInteraction',
  });
  expect(damageEventsFor(events, 'opponent-1')).toHaveLength(0);
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it('rejects injected physical declarations against different-board targets before side effects', () => {
  const { events, result } = runPhase('kick', {
    attacker: { boardId: 'board-alpha' },
    target: { boardId: 'board-beta' },
  });

  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'kick',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    damage: 0,
    location: 'DifferentBoard',
  });
  expect(damageEventsFor(events, 'opponent-1')).toHaveLength(0);
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it('rejects source-backed push legality gates before displacement side effects', () => {
  const { events, result } = runPhase('push', {
    target: { prone: true },
  });

  const resolved = resolvedPayload(events);
  expect(resolved).toMatchObject({
    attackType: 'push',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    damage: 0,
  });
  expect(resolved.displacements).toBeUndefined();
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it('keeps injected push declarations conservative when fired weapon locations are unknown', () => {
  const { events, result } = runPhase('push', {
    attacker: {
      facing: Facing.Southeast,
      weaponsFiredThisTurn: ['right-arm-medium-laser'],
    },
  });

  const resolved = resolvedPayload(events);
  expect(resolved).toMatchObject({
    attackType: 'push',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    damage: 0,
    location: 'WeaponFiredThisTurn',
  });
  expect(resolved.displacements).toBeUndefined();
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it('rejects injected push declarations after hydrated arm-mounted weapon fire', () => {
  const { events, result } = runPhase('push', {
    attacker: {
      facing: Facing.Southeast,
      weaponsFiredThisTurn: ['right-arm-medium-laser'],
      weaponLocationById: {
        'right-arm-medium-laser': 'RIGHT_ARM',
      },
    },
  });

  const resolved = resolvedPayload(events);
  expect(resolved).toMatchObject({
    attackType: 'push',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    damage: 0,
    location: 'WeaponFiredThisTurn',
  });
  expect(resolved.displacements).toBeUndefined();
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it('allows injected push declarations after hydrated torso-mounted weapon fire', () => {
  const { events, result } = runPhase('push', {
    attacker: {
      facing: Facing.Southeast,
      weaponsFiredThisTurn: ['center-torso-laser'],
      weaponLocationById: {
        'center-torso-laser': 'CENTER_TORSO',
      },
    },
  });

  const resolved = resolvedPayload(events);
  expect(resolved).toMatchObject({
    attackType: 'push',
    roll: 8,
    toHitNumber: 4,
    hit: true,
    damage: 0,
  });
  expect(result.units['opponent-1'].pendingPSRs).toEqual([
    expect.objectContaining({ reasonCode: PSRTrigger.Pushed }),
  ]);
});

it.each<{
  name: string;
  attackType: PhysicalAttackType;
  location: string;
  options: Parameters<typeof runPhase>[1];
}>([
  {
    name: 'rejects injected push declarations when either attacker arm is missing',
    attackType: 'push',
    location: 'LimbMissing',
    options: {
      attacker: { facing: Facing.Southeast, destroyedLocations: ['left_arm'] },
    },
  },
  {
    name: 'rejects injected punch declarations when the punching arm is missing',
    attackType: 'punch',
    location: 'LimbMissing',
    options: { attacker: { destroyedLocations: ['right_arm'] } },
  },
  {
    name: 'rejects injected kick declarations when a leg is missing',
    attackType: 'kick',
    location: 'LimbMissing',
    options: { attacker: { destroyedLocations: ['left_leg'] } },
  },
])('$name', ({ attackType, location, options }) => {
  expectRefused(runPhase(attackType, options), attackType, location);
});
