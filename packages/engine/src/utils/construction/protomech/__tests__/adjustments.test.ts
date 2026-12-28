import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { getPilotSkillModifier } from '@/types/validation/BattleValue';

import { calculateProtoMechBV } from '../protoMechBV';
import * as defense from '../protoMechBVDefensive';
import * as offense from '../protoMechBVOffensive';
import { buildProto } from './protoMechBV.test.helpers';

jest.mock('../protoMechBVDefensive', () => {
  const actual = jest.requireActual<typeof import('../protoMechBVDefensive')>(
    '../protoMechBVDefensive',
  );
  return {
    ...actual,
    calculateProtoDefensive: jest.fn(actual.calculateProtoDefensive),
  };
});
jest.mock('../protoMechBVOffensive', () => {
  const actual = jest.requireActual<typeof import('../protoMechBVOffensive')>(
    '../protoMechBVOffensive',
  );
  return {
    ...actual,
    calculateProtoOffensive: jest.fn(actual.calculateProtoOffensive),
  };
});

beforeEach(() => {
  jest
    .mocked(defense.calculateProtoDefensive)
    .mockImplementation(
      jest.requireActual<typeof import('../protoMechBVDefensive')>(
        '../protoMechBVDefensive',
      ).calculateProtoDefensive,
    );
  jest
    .mocked(offense.calculateProtoOffensive)
    .mockImplementation(
      jest.requireActual<typeof import('../protoMechBVOffensive')>(
        '../protoMechBVOffensive',
      ).calculateProtoOffensive,
    );
});

// Actual MegaMek 48fcb2f6 weight/type/summary/adjustBV observations.
// Reference pools isolate summary and skill rules from equipment resolution.
// [defensive BV, offensive BV, rounded base BV] before the skill factor.
const inputs = [
  [0.0, 0.0, 0],
  [0.0, 0.49, 0],
  [0.0, 0.5, 1],
  [0.49, 0.01, 1],
  [17.5, 23.49, 41],
  [125.0, 43.51, 169],
  [280.0, 0.0, 280],
  [600.0, 0.0, 600],
] as const;
// finals[i] is the Java result for inputs[i].
const reference = [
  { gunnery: 0, factor: 1.75, finals: [0, 0, 2, 2, 72, 296, 490, 1050] },
  { gunnery: 1, factor: 1.6, finals: [0, 0, 2, 2, 66, 270, 448, 960] },
  { gunnery: 2, factor: 1.4, finals: [0, 0, 1, 1, 57, 237, 392, 840] },
  { gunnery: 3, factor: 1.2, finals: [0, 0, 1, 1, 49, 203, 336, 720] },
  { gunnery: 4, factor: 1.0, finals: [0, 0, 1, 1, 41, 169, 280, 600] },
  { gunnery: 5, factor: 0.9, finals: [0, 0, 1, 1, 37, 152, 252, 540] },
  { gunnery: 6, factor: 0.85, finals: [0, 0, 1, 1, 35, 144, 238, 510] },
  { gunnery: 7, factor: 0.8, finals: [0, 0, 1, 1, 33, 135, 224, 480] },
  { gunnery: 8, factor: 0.75, finals: [0, 0, 1, 1, 31, 127, 210, 450] },
];

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each(Object.values(ProtoChassis))(
  '%s native adjustments',
  (chassisType) => {
    it.each([2, 2.5, 5, 9, 9.000000001, 9.5, 10, 15])(
      'has zero weight-only offense at %s tons',
      (tonnage) => {
        const bv = calculateProtoMechBV(buildProto({ tonnage, chassisType }));
        expect(bv.physicalWeaponBV).toBe(0);
        expect(bv.offensiveBV).toBe(0);
        expect(bv.baseBV).toBe(0);
        expect(bv.final).toBe(0);
      },
    );

    it.each(reference)(
      'uses Gunnery $gunnery with every Piloting and native rounding',
      (row) => {
        const unit = buildProto({ tonnage: 5, chassisType });
        const defensive = defense.calculateProtoDefensive(unit);
        const offensive = offense.calculateProtoOffensive(unit);
        const defSpy = jest.mocked(defense.calculateProtoDefensive);
        const offSpy = jest.mocked(offense.calculateProtoOffensive);
        for (const [index, sample] of inputs.entries()) {
          const [defensiveBefore, offensiveBefore, roundedBase] = sample;
          const final = row.finals[index];
          defSpy.mockReturnValue({
            ...defensive,
            defensiveBV: defensiveBefore,
          });
          offSpy.mockReturnValue({
            ...offensive,
            offensiveBV: offensiveBefore,
          });
          for (let piloting = 0; piloting <= 8; piloting++) {
            const options = { gunnery: row.gunnery, piloting };
            const before = JSON.stringify({ unit, options });
            const result = calculateProtoMechBV(unit, options);
            expect(result.chassisMultiplier).toBe(1);
            expect(result.pilotMultiplier).toBe(row.factor);
            expect(result.baseBV).toBe(roundedBase);
            expect(result.final).toBe(final);
            expect(JSON.stringify({ unit, options })).toBe(before);
          }
        }
      },
    );
  },
);

it('defaults Gunnery to four and keeps the generic skill owner unchanged', () => {
  const unit = buildProto({ tonnage: 5 });
  expect(calculateProtoMechBV(unit).pilotMultiplier).toBe(1);
  const withPiloting = { gunnery: 4, piloting: 0 };
  expect(calculateProtoMechBV(unit, withPiloting).pilotMultiplier).toBe(1);
  expect(getPilotSkillModifier(4, 0)).toBe(1.38);
  expect(getPilotSkillModifier(4, 8)).toBe(0.85);
});
