/** A made-up 50 ton BattleMech design. */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

export const CANONICAL_REF = 'test-medium-tmd-1a';

/**
 * 50-ton canonical fixture: 9 + 20 front + 6 rear + 12 = 47 armor points,
 * and the standard 50-ton structure row (head 3, CT 16, side torso 12,
 * arm 8, leg 12).
 */
export function canonicalUnit(): IFullUnit {
  return {
    id: CANONICAL_REF,
    chassis: 'Testmech',
    variant: 'TMD-1A',
    tonnage: 50,
    techBase: 'INNER_SPHERE',
    era: 'SUCCESSION_WARS',
    unitType: 'BattleMech',
    engine: { type: 'FUSION', rating: 250 },
    armor: {
      type: 'STANDARD',
      allocation: {
        HEAD: 9,
        CENTER_TORSO: { front: 20, rear: 6 },
        LEFT_ARM: 12,
      },
    },
    structure: { type: 'STANDARD' },
    heatSinks: { type: 'SINGLE', count: 10 },
    movement: { walk: 5, jump: 0 },
    equipment: [{ id: 'medium-laser', location: 'CENTER_TORSO' }],
  } as unknown as IFullUnit;
}
