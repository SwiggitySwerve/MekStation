import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { SAMPLE_VEHICLE_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import {
  MovementType,
  TerrainType,
  UnitType,
  createGrid,
  createWeaponAttackState,
  runModifierScenario,
  attackDeclaredPayload,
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

    // MegaMek 48fcb2f64, Compute.java:2018-2065: range 3 + 2x1 = 5, medium.
    // 4 gunnery + 2 range + 1 nose-on (ComputeTargetToHitMods.java:348-369)
    // + 1 Shaky Stick = 8.
    expect(groundToAirPayload.toHitNumber).toBe(8);
    expectModifier(groundToAirPayload, {
      name: 'Shaky Stick',
      value: 1,
      source: 'spa',
    });
    expectModifier(groundToAirPayload, {
      name: 'Aircraft',
      value: 1,
      source: 'other',
    });
    // In the air 3 hexes are 1 of range: 4 + 1 nose-on.
    expect(airToAirPayload.toHitNumber).toBe(5);
    // The same with an attacker at altitude 1, which adds 2 more: 4 + 2 + 1.
    expect(representedAirToAirPayload.toHitNumber).toBe(7);
    // Shaky Stick and VTOL hover each add one. MegaMek 48fcb2f64,
    // Compute.java:3049-3053,3139-3145. No aircraft line and no added range.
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
        (modifier) => modifier.name === 'Aircraft',
      ),
    ).toBe(false);
    expect(groundedTargetPayload.toHitNumber).toBe(4);
    for (const payload of [airToAirPayload, representedAirToAirPayload]) {
      expect(
        payload.modifiers.some(
          (modifier) =>
            modifier.name === 'Shaky Stick' || modifier.name === 'Aircraft',
        ),
      ).toBe(false);
    }
    expect(
      groundedTargetPayload.modifiers.some(
        (modifier) =>
          modifier.name === 'Shaky Stick' || modifier.name === 'Aircraft',
      ),
    ).toBe(false);
  });

  it.each<readonly [string, string, number, number]>([
    ['vdni', 'VDNI', -1, 3],
    ['bvdni', 'VDNI', -1, 3],
    ['proto_dni', 'Prototype DNI', -2, 2],
  ])(
    'applies source-backed %s ranged to-hit relief',
    (abilityId, modifierName, modifierValue, toHitNumber) => {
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
  });
});
