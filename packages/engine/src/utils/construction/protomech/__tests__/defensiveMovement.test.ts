import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { calculateProtoMechBV } from '../protoMechBV';
import { armor, buildProto } from './protoMechBV.test.helpers';

// Actual pinned Java getRunningTMM/getJumpingTMM/tmmFactor observations.
// Local Ultraheavy enum has the same non-Glider modifier as the native Biped.
const cases: [ProtoChassis, number, number, number][] = [
  [ProtoChassis.BIPED, 0, 0, 1.1],
  [ProtoChassis.BIPED, 2, 1, 1.2000000000000002],
  [ProtoChassis.BIPED, 4, 0, 1.2000000000000002],
  [ProtoChassis.BIPED, 4, 6, 1.4000000000000001],
  [ProtoChassis.BIPED, 10, 0, 1.5],
  [ProtoChassis.BIPED, 24, 0, 1.6],
  [ProtoChassis.BIPED, 25, 0, 1.7000000000000002],
  [ProtoChassis.BIPED, 60, 40, 1.8],
  [ProtoChassis.QUAD, 0, 0, 1.1],
  [ProtoChassis.QUAD, 2, 1, 1.2000000000000002],
  [ProtoChassis.QUAD, 4, 0, 1.2000000000000002],
  [ProtoChassis.QUAD, 4, 6, 1.4000000000000001],
  [ProtoChassis.QUAD, 10, 0, 1.5],
  [ProtoChassis.QUAD, 24, 0, 1.6],
  [ProtoChassis.QUAD, 25, 0, 1.7000000000000002],
  [ProtoChassis.QUAD, 60, 40, 1.8],
  [ProtoChassis.GLIDER, 0, 0, 1.2000000000000002],
  [ProtoChassis.GLIDER, 2, 1, 1.2000000000000002],
  [ProtoChassis.GLIDER, 4, 0, 1.3],
  [ProtoChassis.GLIDER, 4, 6, 1.4000000000000001],
  [ProtoChassis.GLIDER, 10, 0, 1.6],
  [ProtoChassis.GLIDER, 24, 0, 1.7000000000000002],
  [ProtoChassis.GLIDER, 25, 0, 1.8],
  [ProtoChassis.GLIDER, 60, 40, 1.8],
  [ProtoChassis.ULTRAHEAVY, 0, 0, 1.1],
  [ProtoChassis.ULTRAHEAVY, 2, 1, 1.2000000000000002],
  [ProtoChassis.ULTRAHEAVY, 4, 0, 1.2000000000000002],
  [ProtoChassis.ULTRAHEAVY, 4, 6, 1.4000000000000001],
  [ProtoChassis.ULTRAHEAVY, 10, 0, 1.5],
  [ProtoChassis.ULTRAHEAVY, 24, 0, 1.6],
  [ProtoChassis.ULTRAHEAVY, 25, 0, 1.7000000000000002],
  [ProtoChassis.ULTRAHEAVY, 60, 40, 1.8],
];

it.each(cases)(
  '%s Run %s Jump %s has native defensive factor %s',
  (chassisType, runMP, jumpMP, factor) => {
    const unit = buildProto({
      tonnage: 5,
      chassisType,
      runMP,
      jumpMP,
      armorByLocation: armor({ [ProtoLocation.HEAD]: 7 }),
    });
    const before = JSON.stringify(unit);
    const bv = calculateProtoMechBV(unit);
    expect(bv.defensiveFactor).toBe(factor);
    expect(bv.defensiveBV).toBe(17.5 * factor);
    expect(JSON.stringify(unit)).toBe(before);
  },
);

it('uses chassis and explicit Run without inferring booster or Walk', () => {
  const unit = buildProto({
    tonnage: 5,
    chassisType: ProtoChassis.GLIDER,
    walkMP: 5,
    runMP: 6,
    myomerBooster: true,
  });
  expect(calculateProtoMechBV(unit).defensiveFactor).toBe(1.4000000000000001);
  expect(
    calculateProtoMechBV({ ...unit, walkMP: 10, myomerBooster: false })
      .defensiveFactor,
  ).toBe(1.4000000000000001);
  expect(calculateProtoMechBV({ ...unit, runMP: 10 }).defensiveFactor).toBe(
    1.6,
  );
});
