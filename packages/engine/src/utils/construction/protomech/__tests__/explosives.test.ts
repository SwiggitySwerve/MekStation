import { createHash } from 'node:crypto';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { calculateProtoMechBV } from '../protoMechBV';
import sources from './fixtures/bv-residual-sources.json';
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
  },
);

it.each([
  [
    'protomeks/WoR/Hobgoblin Ultraheavy ProtoMech.blk',
    'b09bb39f629f91fe738b02ff5daca34b9bb7acbc',
  ],
  [
    'protomeks/WoR/Hobgoblin Ultraheavy ProtoMech 2.blk',
    '1e65378d278a563f5acb4e7738f752093e3716bb',
  ],
])('matches actual Java defensive BV for %s', (path, blob) => {
  const fixture = sources.find((source) => source.path === path);
  if (!fixture) throw new Error(`Missing pinned source: ${path}`);
  const bytes = Buffer.from(fixture.content);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.sha256);
  expect(
    createHash('sha1')
      .update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]))
      .digest('hex'),
  ).toBe(blob);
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
      defensiveBV: fixture.javaDefensive,
      final,
    }),
  );
});
