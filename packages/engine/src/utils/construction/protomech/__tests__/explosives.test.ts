import { createHash } from 'node:crypto';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { calculateProtoMechBV } from '../protoMechBV';
import fixtures from './fixtures/explosive-sources.json';
import { armor, buildProto, mount } from './protoMechBV.test.helpers';

jest.mock('../protoMechBV', () => {
  const actual =
    jest.requireActual<typeof import('../protoMechBV')>('../protoMechBV');
  return {
    ...actual,
    calculateProtoMechBV: jest.fn(actual.calculateProtoMechBV),
  };
});

afterEach(() => {
  jest.clearAllMocks();
});

describe.each(Object.values(ProtoChassis))(
  '%s native explosive stage',
  (chassisType) => {
    it.each([0, 6, 10, 25])(
      'does not subtract weapon penalties at Run %s',
      (runMP) => {
        const unit = buildProto({
          tonnage: 5,
          chassisType,
          runMP,
          armorByLocation: armor({ [ProtoLocation.TORSO]: 7 }),
        });
        const unarmed = calculateProtoMechBV(unit);
        for (const count of [1, 3]) {
          const equipped = {
            ...unit,
            equipment: Array.from({ length: count }, (_, i) => ({
              ...mount('CLAPGaussRifle', ProtoLocation.MAIN_GUN, true),
              id: `gauss-${i}`,
            })),
          };
          const before = JSON.stringify(equipped);
          const bv = calculateProtoMechBV(equipped);
          expect(bv.weaponBV).toBeGreaterThan(0);
          expect(bv.explosivePenalty).toBe(0);
          expect(bv.defensiveBV).toBe(unarmed.defensiveBV);
          expect(JSON.stringify(equipped)).toBe(before);
        }
      },
    );

    it('keeps a zero defensive pool exactly zero even with a Gauss weapon', () => {
      const bv = calculateProtoMechBV(
        buildProto({
          tonnage: 5,
          chassisType,
          equipment: [mount('CLAPGaussRifle', ProtoLocation.MAIN_GUN, true)],
        }),
      );
      expect(bv.weaponBV).toBeGreaterThan(0);
      expect(bv.explosivePenalty).toBe(0);
      expect(bv.defensiveBV).toBe(0);
    });
  },
);

it.each(fixtures)('matches actual Java defensive BV for $path', (fixture) => {
  const bytes = Buffer.from(fixture.content);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.sha256);
  expect(
    createHash('sha1')
      .update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]))
      .digest('hex'),
  ).toBe(fixture.blob);
  const parsed = new BlkParserService().parse(fixture.content);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  const handler = new ProtoMechUnitHandler();
  const result = handler.parse(parsed.data.document);
  if (!result.success) throw new Error(result.error.errors.join('; '));
  const final = handler.calculateBV(result.data.unit);
  expect(calculateProtoMechBV).toHaveBeenCalledTimes(1);
  expect(calculateProtoMechBV).toHaveReturnedWith(
    expect.objectContaining({
      explosivePenalty: 0,
      defensiveBV: fixture.defensiveBV,
      final,
    }),
  );
});
