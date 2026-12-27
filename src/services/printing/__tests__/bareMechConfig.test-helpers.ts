import { type IUnitConfig } from '@/services/printing/recordsheet/types';

/** A 150 ton Tripod 'Mech with no equipment and no crew. */
export function bareMechConfig(
  overrides: Partial<IUnitConfig> = {},
): IUnitConfig {
  return {
    id: 'explicit-crew',
    name: 'Crew fixture',
    chassis: 'Fixture',
    model: 'Test',
    tonnage: 150,
    techBase: 'Inner Sphere',
    rulesLevel: 'Advanced',
    era: '3150',
    configuration: 'Tripod',
    engine: { type: 'Fusion', rating: 300 },
    gyro: { type: 'Standard' },
    structure: { type: 'Standard' },
    armor: {
      type: 'Standard',
      allocation: {
        head: 9,
        centerTorso: 30,
        centerTorsoRear: 10,
        leftTorso: 20,
        leftTorsoRear: 8,
        rightTorso: 20,
        rightTorsoRear: 8,
        leftArm: 20,
        rightArm: 20,
        leftLeg: 30,
        rightLeg: 30,
        centerLeg: 30,
      },
    },
    heatSinks: { type: 'Single', count: 10 },
    movement: { walkMP: 3, runMP: 5, jumpMP: 0 },
    equipment: [],
    ...overrides,
  };
}
