/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { Facing, MovementType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  runPhase,
  resolvedPayload,
  expectRefused,
} from './physicalAttackRunner.behavior.test-helpers';

it.each<{
  name: string;
  attackType: PhysicalAttackType;
  location: string;
  options: Parameters<typeof runPhase>[1];
}>([
  {
    name: 'rejects injected push declarations by explicit non-Mek attackers',
    attackType: 'push',
    location: 'AttackerNotMek',
    options: {
      attacker: { facing: Facing.Southeast, unitType: UnitType.VEHICLE },
    },
  },
  {
    name: 'rejects injected push declarations against explicit non-Mek targets',
    attackType: 'push',
    location: 'TargetNotMek',
    options: {
      attacker: { facing: Facing.Southeast },
      target: { unitType: UnitType.BATTLE_ARMOR },
    },
  },
  {
    name: 'rejects injected push declarations from quad BattleMechs before side effects',
    attackType: 'push',
    location: 'AttackerQuad',
    options: { attacker: { facing: Facing.Southeast, isQuad: true } },
  },
  {
    name: 'rejects injected push declarations from airborne attackers before side effects',
    attackType: 'push',
    location: 'AttackerAirborne',
    options: { attacker: { facing: Facing.Southeast, isAirborne: true } },
  },
  {
    name: 'rejects injected push declarations with rear-flipped arms before side effects',
    attackType: 'push',
    location: 'ArmsFlipped',
    options: { attacker: { facing: Facing.Southeast, armsFlipped: true } },
  },
  {
    name: 'rejects injected charge declarations against non-Mek targets before side effects',
    attackType: 'charge',
    location: 'TargetNotMek',
    options: {
      attacker: { movementThisTurn: MovementType.Run, hexesMovedThisTurn: 5 },
      target: { unitType: UnitType.BATTLE_ARMOR },
    },
  },
  {
    name: 'rejects injected charge declarations against prone targets before side effects',
    attackType: 'charge',
    location: 'TargetProne',
    options: {
      attacker: { movementThisTurn: MovementType.Run, hexesMovedThisTurn: 5 },
      target: { prone: true },
    },
  },
])('$name', ({ attackType, location, options }) => {
  expectRefused(runPhase(attackType, options), attackType, location);
});

it('gives no automatic hit on a charge against a gun emplacement', () => {
  const run = runPhase('charge', {
    attacker: { movementThisTurn: MovementType.Run, hexesMovedThisTurn: 5 },
    target: { unitType: 'Gun Emplacement' },
  });

  expectRefused(run, 'charge', 'TargetNotMek');
  expect(resolvedPayload(run.events).automaticHit).toBeUndefined();
});
