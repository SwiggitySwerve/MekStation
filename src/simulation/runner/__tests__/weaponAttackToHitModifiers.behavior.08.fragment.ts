import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { SAMPLE_VEHICLE_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import {
  ActuatorType,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  TerrainType,
  UnitType,
  addC3Network,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
  createEnvironmentalConditions,
  calculateLOS,
  getTerrainToHitModifier,
  SeededRandom,
  InvariantRunner,
  CANONICAL_SPA_COMBAT_SCOPE_SUPPORT,
  SPA_COMBAT_SUPPORT,
  PILOT_MODIFIER_RESOLVER_COMBAT_SUPPORT,
  RUNNER_TO_HIT_MODIFIER_COMBAT_SUPPORT,
  TERRAIN_ENVIRONMENT_COMBAT_SUPPORT,
  runAttackPhase,
  DEFAULT_COMPONENT_DAMAGE,
  IAttackDeclaredPayload,
  CriticalSlotManifest,
  IGameEvent,
  IGameState,
  IHexGrid,
  IEnvironmentalConditions,
  IMovementCapability,
  IUnitGameState,
  IAIPlayer,
  IAIUnitState,
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatEvent,
  IWeapon,
  IViolation,
  MEDIUM_LASER_ID,
  LRM_ID,
  BASE_ARMOR,
  BASE_STRUCTURE,
  DeclaresWeaponAttackAI,
  createLrm,
  createMediumLaser,
  createUnit,
  createHex,
  createGrid,
  createWeaponAttackState,
  runModifierScenario,
  attackDeclaredPayload,
  attackDeclaredPayloads,
  expectModifier,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

describe('runAttackPhase to-hit modifier integration', () => {
  it('applies source-backed Shaky Stick only for ground-to-air attacks', () => {
    const nativeAero = (altitude: number) => ({
      kind: 'aero' as const,
      state: createAerospaceCombatState({
        maxSI: 8,
        armorByArc: { nose: 20, aft: 10 },
        heatSinks: 10,
        fuelPoints: 400,
        safeThrust: 5,
        maxThrust: 8,
        altitude,
      }),
    });
    const groundToAirPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            abilities: ['shaky_stick'],
            isAirborne: true,
            combatState: nativeAero(1),
          },
        }),
      }),
    );
    const airToAirPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          attacker: { isAirborne: true },
          target: {
            abilities: ['shaky_stick'],
            isAirborne: true,
            combatState: nativeAero(1),
          },
        }),
      }),
    );
    const groundedTargetPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            abilities: ['shaky_stick'],
            isAirborne: false,
            combatState: nativeAero(0),
          },
        }),
      }),
    );

    const representedAirToAirPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          attacker: { isAirborne: true, combatState: nativeAero(1) },
          target: {
            abilities: ['shaky_stick'],
            isAirborne: true,
            combatState: nativeAero(1),
          },
        }),
      }),
    );
    const groundToVtolPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            abilities: ['shaky_stick'],
            unitType: UnitType.VEHICLE,
            motionType: GroundMotionType.VTOL,
            isAirborne: true,
            combatState: {
              kind: 'vehicle' as const,
              state: createVehicleCombatState({
                ...SAMPLE_VEHICLE_INIT,
                unitId: 'opponent-1',
                motionType: GroundMotionType.VTOL,
                altitude: 1,
              }),
            },
          },
        }),
      }),
    );

    // OpenSpec aerospace-deployment: low altitude (1) adds +1 Ground-to-air altitude
    // alongside +1 Shaky Stick (4 base + 1 Shaky Stick + 1 Ground-to-air altitude = 6).
    expect(groundToAirPayload.toHitNumber).toBe(6);
    expectModifier(groundToAirPayload, {
      name: 'Shaky Stick',
      value: 1,
      source: 'spa',
    });
    expectModifier(groundToAirPayload, {
      name: 'Ground-to-air altitude',
      value: 1,
      source: 'other',
    });
    expect(airToAirPayload.toHitNumber).toBe(4);
    expect(representedAirToAirPayload.toHitNumber).toBe(4);
    // Shaky Stick and VTOL hover each add one. MegaMek 48fcb2f64,
    // Compute.java:3049-3053,3139-3145. No aerospace altitude penalty.
    expect(groundToVtolPayload.toHitNumber).toBe(6);
    expectModifier(groundToVtolPayload, {
      name: 'Target Movement (TMM)',
      value: 1,
      source: 'target_movement',
    });
    expectModifier(groundToVtolPayload, {
      name: 'Shaky Stick',
      value: 1,
      source: 'spa',
    });
    expect(
      groundToVtolPayload.modifiers.some(
        (modifier) => modifier.name === 'Ground-to-air altitude',
      ),
    ).toBe(false);
    expect(groundedTargetPayload.toHitNumber).toBe(4);
    expect(
      airToAirPayload.modifiers.some(
        (modifier) =>
          modifier.name === 'Shaky Stick' ||
          modifier.name === 'Ground-to-air altitude',
      ),
    ).toBe(false);
    expect(
      representedAirToAirPayload.modifiers.some(
        (modifier) =>
          modifier.name === 'Shaky Stick' ||
          modifier.name === 'Ground-to-air altitude',
      ),
    ).toBe(false);
    expect(
      groundedTargetPayload.modifiers.some(
        (modifier) =>
          modifier.name === 'Shaky Stick' ||
          modifier.name === 'Ground-to-air altitude',
      ),
    ).toBe(false);
    expect(SPA_COMBAT_SUPPORT.shaky_stick).toMatchObject({
      level: 'integrated',
      evidence: expect.stringContaining('airborne target'),
    });
  });

  it.each<readonly [string, string, number, number, string]>([
    ['vdni', 'VDNI', -1, 3, 'vdni-bvdni-ranged-to-hit-application'],
    ['bvdni', 'VDNI', -1, 3, 'vdni-bvdni-ranged-to-hit-application'],
    [
      'proto_dni',
      'Prototype DNI',
      -2,
      2,
      'proto-dni-ranged-to-hit-application',
    ],
  ])(
    'applies source-backed %s ranged to-hit relief',
    (abilityId, modifierName, modifierValue, toHitNumber, supportRef) => {
      const payload = attackDeclaredPayload(
        runModifierScenario({
          state: createWeaponAttackState({
            attacker: {
              abilities: [abilityId],
            },
          }),
        }),
      );

      expect(payload.toHitNumber).toBe(toHitNumber);
      expectModifier(payload, {
        name: modifierName,
        value: modifierValue,
        source: 'spa',
      });
      expect(
        PILOT_MODIFIER_RESOLVER_COMBAT_SUPPORT[
          supportRef as keyof typeof PILOT_MODIFIER_RESOLVER_COMBAT_SUPPORT
        ],
      ).toMatchObject({
        level: 'integrated',
        evidence: expect.stringContaining(abilityId),
      });
    },
  );

  it.each<readonly [string, string]>([
    ['vdni', 'VDNI'],
    ['bvdni', 'VDNI'],
    ['proto_dni', 'Prototype DNI'],
  ])(
    'suppresses source-backed %s ranged to-hit relief when neural interface is disconnected',
    (abilityId, modifierName) => {
      const payload = attackDeclaredPayload(
        runModifierScenario({
          state: createWeaponAttackState({
            attacker: {
              abilities: [abilityId],
              neuralInterfaceActive: false,
            },
          }),
        }),
      );

      expect(payload.toHitNumber).toBe(4);
      expect(
        payload.modifiers.some((modifier) => modifier.name === modifierName),
      ).toBe(false);
    },
  );

  it('hydrates target terrain for source-backed Terrain Master defender to-hit variants', () => {
    const forestRangerPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            abilities: ['tm_forest_ranger'],
            movementThisTurn: MovementType.Walk,
          },
        }),
        grid: createGrid(TerrainType.LightWoods),
      }),
    );
    const swampBeastPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            abilities: ['tm_swamp_beast'],
            movementThisTurn: MovementType.Run,
          },
        }),
        grid: createGrid(TerrainType.Mud),
      }),
    );
    const wrongMovementPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            abilities: ['tm_forest_ranger'],
            movementThisTurn: MovementType.Run,
          },
        }),
        grid: createGrid(TerrainType.LightWoods),
      }),
    );

    expect(forestRangerPayload.toHitNumber).toBe(6);
    expectModifier(forestRangerPayload, {
      name: 'Forest Ranger',
      value: 1,
      source: 'spa',
    });
    expectModifier(forestRangerPayload, {
      name: 'Target Terrain',
      value: 1,
      source: 'terrain',
    });
    expect(swampBeastPayload.toHitNumber).toBe(5);
    expectModifier(swampBeastPayload, {
      name: 'Swamp Beast',
      value: 1,
      source: 'spa',
    });
    expect(
      wrongMovementPayload.modifiers.some(
        (modifier) => modifier.name === 'Forest Ranger',
      ),
    ).toBe(false);
    expect(SPA_COMBAT_SUPPORT.tm_forest_ranger).toMatchObject({
      level: 'integrated',
    });
    expect(SPA_COMBAT_SUPPORT.tm_swamp_beast).toMatchObject({
      level: 'integrated',
      evidence: expect.stringContaining('to-hit'),
    });
    expect(
      PILOT_MODIFIER_RESOLVER_COMBAT_SUPPORT['ranged-to-hit-state-hydration'],
    ).toMatchObject({
      level: 'integrated',
    });
  });
});
