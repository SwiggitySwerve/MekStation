/**
 * A melee hit on a vehicle uses the vehicle's own hit table and damage
 * (MegaMek 48fcb2f64 TWGameManager.java:12796, Tank.java:1314), and its events
 * can be read back.
 */
import type { IGameUnit } from '@/types/gameplay';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { EngineType } from '@/types/construction/EngineType';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { FiringArc, GameEventType, GameSide } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createGameSession } from '../gameSession';
import { appendPhysicalAttackDamageEvents } from '../gameSessionPhysicalDamageEvents';
import { resolvePhysicalAttack } from '../physicalAttacks';

const vehicle = {
  id: 'tank',
  name: 'Tank',
  side: GameSide.Opponent,
  unitRef: 'tank',
  pilotRef: 'crew',
  unitType: UnitType.VEHICLE,
  gunnery: 4,
  piloting: 5,
  vehicleInit: {
    motionType: GroundMotionType.TRACKED,
    engineType: EngineType.STANDARD,
    originalCruiseMP: 4,
    armor: { [VehicleLocation.FRONT]: 30, [VehicleLocation.REAR]: 10 },
    structure: { [VehicleLocation.FRONT]: 5, [VehicleLocation.REAR]: 5 },
  },
} as unknown as IGameUnit;
const mech = {
  id: 'mech',
  name: 'Mech',
  side: GameSide.Player,
  unitRef: 'mech',
  pilotRef: 'pilot',
  unitType: UnitType.BATTLEMECH,
  gunnery: 4,
  piloting: 5,
} as IGameUnit;

/** A blow that lands on the vehicle; every die shows the given number. */
function strike(
  hitArc: FiringArc,
  damage: number,
  die: number,
  target: IGameUnit = vehicle,
) {
  const session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [mech, target],
  );
  const { units } = session.currentState;
  const after = appendPhysicalAttackDamageEvents({
    session,
    turn: 1,
    payload: {
      attackerId: 'mech',
      targetId: 'tank',
      attackType: 'kick',
      toHitNumber: 4,
    },
    result: {
      attackType: 'kick',
      toHitNumber: 4,
      roll: 7,
      hit: true,
      hitTable: 'kick',
      hitArc,
      targetDamage: damage,
      attackerDamage: 0,
      targetPSR: false,
      attackerPSR: false,
      attackerPSRModifier: 0,
      targetDisplaced: false,
    },
    attackerState: units.mech,
    targetState: units.tank,
    d6Roller: () => die,
  });
  return { after, added: after.events.slice(session.events.length) };
}

describe('melee on a vehicle', () => {
  it.each([
    [FiringArc.Front, VehicleLocation.FRONT, 18],
    [FiringArc.Rear, VehicleLocation.REAR, -2],
  ])('hits the %s side armor', (arc, location, left) => {
    const { added, after } = strike(arc, 12, 3);
    const damage = added.filter((e) => e.type === GameEventType.DamageApplied);
    expect(damage).toHaveLength(1);
    expect(damage[0].payload).toMatchObject({
      unitId: 'tank',
      location,
      damage: 12,
      armorRemaining: Math.max(0, left),
      structureRemaining: left < 0 ? 5 + left : 5,
      sourceUnitId: 'mech',
    });
    expect(added.some((e) => e.type === GameEventType.AttackResolved)).toBe(
      false,
    );
    const combat = after.currentState.units.tank.combatState;
    expect(combat?.kind === 'vehicle' && combat.state.armor).toMatchObject({
      [location]: Math.max(0, left),
    });
  });

  it('takes the rotor off a VTOL it hits (TWGameManager.java:12861-12868)', () => {
    const vtol = {
      ...vehicle,
      vehicleInit: {
        ...vehicle.vehicleInit,
        motionType: GroundMotionType.VTOL,
        armor: { ...vehicle.vehicleInit?.armor, [VTOLLocation.ROTOR]: 2 },
        structure: {
          ...vehicle.vehicleInit?.structure,
          [VTOLLocation.ROTOR]: 2,
        },
      },
    } as IGameUnit;
    const { added, after } = strike(FiringArc.Front, 5, 3, vtol);
    expect(
      added.filter((e) => e.type === GameEventType.VehicleImmobilized),
    ).toHaveLength(1);
    expect(
      added.find((e) => e.type === GameEventType.CriticalHitResolved)?.payload,
    ).toMatchObject({ unitId: 'tank', effect: 'rotor_destroyed' });
    const combat = after.currentState.units.tank.combatState;
    expect(combat?.kind === 'vehicle' && combat.state.motive.immobilized).toBe(
      true,
    );
  });

  it('writes a log the replay can read', () => {
    const { after } = strike(FiringArc.Front, 12, 3);
    const log = after.events.map((event) => JSON.stringify(event)).join('\n');
    expect(loadReplayLibraryNdjson(log, 'melee').kind).toBe('loaded');
  });

  it('names no Mech location and asks for no piloting roll', () => {
    const input = {
      attackerId: 'mech',
      targetId: 'tank',
      attackerTonnage: 100,
      pilotingSkill: 0,
      attackType: 'kick' as const,
      componentDamage: strike(FiringArc.Front, 1, 3).after.currentState.units
        .mech.componentDamage!,
      targetHitArc: FiringArc.Front,
    };
    const onVehicle = resolvePhysicalAttack(
      { ...input, targetHasNativeHitTable: true },
      () => 6,
    );
    const onMech = resolvePhysicalAttack(input, () => 6);
    expect([onVehicle.hit, onVehicle.hitLocation, onVehicle.targetPSR]).toEqual(
      [true, undefined, false],
    );
    expect([onMech.hitLocation, onMech.targetPSR]).toEqual(['left_leg', true]);
  });
});
