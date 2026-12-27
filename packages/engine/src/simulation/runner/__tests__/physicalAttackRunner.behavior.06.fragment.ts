/**
 * Behavior-class coverage for runner physical attacks that are supported by
 * the shared physical-attack rules but historically skipped by the runner.
 */

import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { MovementType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createPhysicalGrid,
  runPhase,
  expectRefused,
  expectUnmoved,
} from './physicalAttackRunner.behavior.test-helpers';

it.each<{
  name: string;
  attackType: PhysicalAttackType;
  attacker: NonNullable<Parameters<typeof runPhase>[1]>['attacker'];
}>([
  {
    name: 'skips prone charge attackers before injected physical declarations',
    attackType: 'charge',
    attacker: {
      movementThisTurn: MovementType.Run,
      hexesMovedThisTurn: 5,
      prone: true,
    },
  },
  {
    name: 'declares no DFA after mechanical jump booster movement',
    attackType: 'dfa',
    attacker: {
      movementThisTurn: MovementType.Jump,
      hexesMovedThisTurn: 4,
      usedMechanicalJumpBoosterThisTurn: true,
    },
  },
  {
    name: 'declares no charge after backward movement',
    attackType: 'charge',
    attacker: {
      movementThisTurn: MovementType.Run,
      hexesMovedThisTurn: 5,
      movedBackwardThisTurn: true,
    },
  },
  {
    name: 'declares no charge after jump movement',
    attackType: 'charge',
    attacker: { movementThisTurn: MovementType.Jump, hexesMovedThisTurn: 5 },
  },
])('$name', ({ attackType, attacker }) => {
  const { events, result } = runPhase(attackType, { attacker });

  expect(events).toEqual([]);
  expect(result.units['opponent-1'].pendingPSRs).toHaveLength(0);
  expect(result.units['player-1'].pendingPSRs).toHaveLength(0);
  expectUnmoved(result);
});

it.each<{
  name: string;
  attackType: PhysicalAttackType;
  location: string;
  options: Parameters<typeof runPhase>[1];
}>([
  {
    name: 'rejects injected charge declarations when target elevation does not overlap the attacker',
    attackType: 'charge',
    location: 'ElevationMismatch',
    options: {
      attacker: { movementThisTurn: MovementType.Run, hexesMovedThisTurn: 5 },
      grid: createPhysicalGrid({ targetElevation: 2 }),
    },
  },
  {
    name: 'rejects injected non-Mek charge declarations against infantry or ProtoMech targets',
    attackType: 'charge',
    location: 'TargetInfantryOrProtoMek',
    options: {
      attacker: {
        movementThisTurn: MovementType.Run,
        hexesMovedThisTurn: 5,
        unitType: UnitType.VEHICLE,
      },
      target: { unitType: UnitType.PROTOMECH },
    },
  },
  {
    name: 'rejects injected DFA declarations by infantry-family attackers before side effects',
    attackType: 'dfa',
    location: 'AttackerInfantry',
    options: {
      attacker: {
        movementThisTurn: MovementType.Jump,
        hexesMovedThisTurn: 4,
        unitType: UnitType.INFANTRY,
      },
    },
  },
  {
    name: 'rejects injected DFA declarations against DropShip targets before side effects',
    attackType: 'dfa',
    location: 'TargetDropShip',
    options: {
      attacker: { movementThisTurn: MovementType.Jump, hexesMovedThisTurn: 4 },
      target: { unitType: UnitType.DROPSHIP },
    },
  },
])('$name', ({ attackType, location, options }) => {
  expectRefused(runPhase(attackType, options), attackType, location);
});
