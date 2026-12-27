/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  Facing,
  GameEventType,
  GameSide,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { chooseBestPhysicalAttack } from '@/utils/gameplay/physicalAttacks';

import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import { Loaded } from './loadedDice.test-helpers';
import {
  runPhase,
  damageEventsFor,
  resolvedPayload,
  declaredByPlayer1,
} from './physicalAttackRunner.behavior.test-helpers';

it('honors an injected source-backed jump jet attack declaration as selected-leg damage without PSR side effects', () => {
  const { events, result } = runPhase('jump-jet-attack', {
    attacker: { facing: Facing.Southeast },
    movementCapabilitiesByUnit: new Map([
      ['player-1', { walkMP: 4, runMP: 6, jumpMP: 2 }],
    ]),
    optionalRules: ['tacops_jump_jet_attack'],
  });

  expect(events.map((event) => event.type)).toEqual([
    GameEventType.PhysicalAttackDeclared,
    GameEventType.DamageApplied,
    GameEventType.PhysicalAttackResolved,
  ]);

  const resolved = resolvedPayload(events);
  expect(resolved).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    attackType: 'jump-jet-attack',
    toHitNumber: 7,
    hit: true,
    damage: 6,
  });
  expect(damageEventsFor(events, 'opponent-1')).toEqual([
    expect.objectContaining({
      unitId: 'opponent-1',
      damage: 6,
      sourceUnitId: 'player-1',
    }),
  ]);
  expect(result.units['player-1'].pendingPSRs).toHaveLength(0);
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
});

it('honors an injected source-backed brush-off declaration as swarmer damage and dislodgement', () => {
  const { events, result } = runPhase('brush-off', {
    attacker: { piloting: 1 },
    target: {
      isSwarming: true,
      unitType: UnitType.INFANTRY,
    },
  });

  expect(events.map((event) => event.type)).toEqual([
    GameEventType.PhysicalAttackDeclared,
    GameEventType.DamageApplied,
    GameEventType.PhysicalAttackResolved,
  ]);

  const resolved = resolvedPayload(events);
  expect(resolved).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    attackType: 'brush-off',
    toHitNumber: 5,
    hit: true,
    damage: 7,
  });
  expect(damageEventsFor(events, 'opponent-1')).toEqual([
    expect.objectContaining({
      unitId: 'opponent-1',
      damage: 7,
      sourceUnitId: 'player-1',
    }),
  ]);
  expect(result.units['opponent-1'].isSwarming).toBe(false);
});

it('removes exactly one attached iNARC pod on a successful brush-off', () => {
  const iNarcPods = [
    { teamId: GameSide.Player, podType: 'homing' as const },
    { teamId: GameSide.Player, podType: 'ecm' as const },
  ];
  const { events, result } = runPhase('brush-off', {
    attacker: { piloting: 1 },
    target: { iNarcPods },
  });

  expect(resolvedPayload(events)).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    attackType: 'brush-off',
    toHitNumber: 5,
    hit: true,
  });
  expect(result.units['opponent-1'].iNarcPods).toEqual([iNarcPods[1]]);
});

it('removes the selected attached iNARC pod on a successful brush-off', () => {
  const selectedINarcPod = {
    teamId: GameSide.Player,
    podType: 'ecm' as const,
    location: 'left_torso',
  };
  const iNarcPods = [
    { teamId: GameSide.Player, podType: 'homing' as const },
    selectedINarcPod,
    { teamId: GameSide.Opponent, podType: 'ecm' as const },
  ];
  const { events, result } = runPhase('brush-off', {
    attacker: { piloting: 1 },
    target: { iNarcPods },
    selectedINarcPod,
  });

  const declared = events.find(
    (event) => event.type === GameEventType.PhysicalAttackDeclared,
  )?.payload as IPhysicalAttackDeclaredPayload | undefined;
  expect(declared).toMatchObject({
    attackType: 'brush-off',
    selectedINarcPod,
  });
  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'brush-off',
    hit: true,
    selectedINarcPod,
  });
  expect(result.units['opponent-1'].iNarcPods).toEqual([
    iNarcPods[0],
    iNarcPods[2],
  ]);
});

it('honors an injected source-backed brush-off miss as attacker self-damage', () => {
  const { events, result } = runPhase('brush-off', {
    target: {
      isSwarming: true,
      unitType: UnitType.INFANTRY,
    },
  });

  expect(events.map((event) => event.type)).toEqual([
    GameEventType.PhysicalAttackDeclared,
    GameEventType.DamageApplied,
    GameEventType.PhysicalAttackResolved,
  ]);

  const resolved = resolvedPayload(events);
  expect(resolved).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    attackType: 'brush-off',
    toHitNumber: 9,
    hit: false,
    damage: 0,
  });
  expect(damageEventsFor(events, 'player-1')).toEqual([
    expect.objectContaining({
      unitId: 'player-1',
      damage: 7,
      sourceUnitId: 'player-1',
    }),
  ]);
  expect(result.units['opponent-1'].isSwarming).toBe(true);
});

it('preserves attached iNARC pods on a missed brush-off', () => {
  const iNarcPods = [
    { teamId: GameSide.Player, podType: 'haywire' as const },
    { teamId: GameSide.Player, podType: 'nemesis' as const },
  ];
  const { events, result } = runPhase('brush-off', {
    target: { iNarcPods },
  });

  expect(resolvedPayload(events)).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    attackType: 'brush-off',
    toHitNumber: 9,
    hit: false,
  });
  expect(result.units['opponent-1'].iNarcPods).toEqual(iNarcPods);
});

it('ranks brush-off best against attached iNARC pods, and takes one off on a hit', () => {
  const iNarcPods = [{ teamId: GameSide.Player, podType: 'homing' as const }];
  const componentDamage = {
    ...DEFAULT_COMPONENT_DAMAGE,
    actuators: { [ActuatorType.HIP]: true },
  };
  expect(
    chooseBestPhysicalAttack(80, 1, componentDamage, {
      targetIsINarcPod: true,
    }),
  ).toBe('brush-off');

  const { events, result } = runPhase('brush-off', {
    attacker: { piloting: 1, componentDamage },
    target: { iNarcPods },
    random: new Loaded(6),
  });

  const declared = declaredByPlayer1(events);

  expect(declared).toMatchObject({
    attackerId: 'player-1',
    targetId: 'opponent-1',
    attackType: 'brush-off',
    selectedINarcPod: iNarcPods[0],
  });
  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'brush-off',
    hit: true,
    selectedINarcPod: iNarcPods[0],
  });
  expect(result.units['opponent-1'].iNarcPods).toEqual([]);
});

it('rejects injected jump jet attacks without the TacOps option before side effects', () => {
  const { events, result } = runPhase('jump-jet-attack', {
    attacker: { facing: Facing.Southeast },
    movementCapabilitiesByUnit: new Map([
      ['player-1', { walkMP: 4, runMP: 6, jumpMP: 2 }],
    ]),
  });

  expect(resolvedPayload(events)).toMatchObject({
    attackType: 'jump-jet-attack',
    roll: 0,
    toHitNumber: Infinity,
    hit: false,
    damage: 0,
    location: 'TacOpsJumpJetAttackDisabled',
  });
  expect(damageEventsFor(events, 'opponent-1')).toHaveLength(0);
  expect(result.units['player-1'].pendingPSRs).toHaveLength(0);
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
});
