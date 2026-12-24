/**
 * A tonnage edit keeps the unit's walk MP. The walk is read with the cockpit rule
 * (MegaMek 48fcb2f64 Mek.java:1720-1734: a primitive cockpit's rating / 1.2, rounded
 * up to five) and the engine is re-sized for the new tonnage as MegaMekLab 62bf193
 * BMStructureTab.recalculateEngineRating does (:618-622: walk x tonnage, x 1.2 rounded
 * up to five for a primitive cockpit).
 */
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { TechBase } from '@/types/enums/TechBase';
import { calculateWalkMP } from '@/utils/construction/engineCalculations';
import { JumpJetType } from '@/utils/construction/movementCalculations';

import { applyTonnageChange } from '../useUnitStructureStore.helpers';

function resize(
  engineRating: number,
  oldTonnage: number,
  newTonnage: number,
  cockpitType: CockpitType,
): number {
  return applyTonnageChange({
    equipment: [],
    oldTonnage,
    newTonnage,
    engineRating,
    engineType: EngineType.STANDARD,
    gyroType: GyroType.STANDARD,
    cockpitType,
    enhancement: null,
    techBase: TechBase.INNER_SPHERE,
    jumpMP: 0,
    jumpJetType: JumpJetType.STANDARD,
  }).engineRating;
}

describe('applyTonnageChange keeps walk MP', () => {
  it('standard cockpit: rating = walk x new tonnage', () => {
    expect(resize(200, 40, 50, CockpitType.STANDARD)).toBe(250);
  });

  it.each([CockpitType.PRIMITIVE, CockpitType.PRIMITIVE_INDUSTRIAL])(
    '%s cockpit: walk read and engine sized with the primitive rule',
    (cockpit) => {
      // 200 / 1.2 = 166.7 -> 170 -> walk 4 at 40 t; at 50 t: ceil5(4 x 50 x 1.2) = 240.
      expect(calculateWalkMP(200, 40, cockpit)).toBe(4);
      const rating = resize(200, 40, 50, cockpit);
      expect(rating).toBe(240);
      expect(calculateWalkMP(rating, 50, cockpit)).toBe(4);
    },
  );
});
