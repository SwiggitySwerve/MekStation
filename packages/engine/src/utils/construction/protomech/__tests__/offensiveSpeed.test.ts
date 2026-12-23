import {
  calculateProtoMechBV,
  calculateProtoSpeedFactor,
} from '../protoMechBV';
import { buildProto } from './protoMechBV.test.helpers';

// Actual BVCalculator component observations at MegaMek 48fcb2f6.
const cases = [
  [0, 0, 0.44],
  [2, 1, 0.77],
  [5, 0, 1],
  [6, 0, 1.12],
  [6, -3, 1.12],
  [8, 0, 1.37],
  [9, 5, 1.89],
  [10, 0, 1.63],
  [12, 5, 2.3],
  [60, 40, 13.04],
];

it.each(cases)(
  'uses Run %s and Jump %s for speed factor %s',
  (runMP, jumpMP, factor) => {
    expect(calculateProtoSpeedFactor(runMP, jumpMP)).toBe(factor);
    const unit = buildProto({ tonnage: 5, walkMP: 1, runMP, jumpMP });
    const before = JSON.stringify(unit);
    const result = calculateProtoMechBV(unit);
    expect(result.speedFactor).toBe(factor);
    expect(result.offensiveBV).toBe(
      (result.weaponBV +
        result.ammoBV +
        result.physicalWeaponBV +
        result.offensiveEquipmentBV) *
        factor,
    );
    expect(JSON.stringify(unit)).toBe(before);
  },
);

it('uses explicit Run independently of Walk or a booster flag', () => {
  const unit = buildProto({
    tonnage: 5,
    walkMP: 5,
    runMP: 6,
    myomerBooster: true,
  });
  expect(calculateProtoMechBV(unit).speedFactor).toBe(1.12);
  expect(calculateProtoMechBV({ ...unit, walkMP: 20 }).speedFactor).toBe(1.12);
  expect(calculateProtoMechBV({ ...unit, runMP: 10 }).speedFactor).toBe(1.63);
});
