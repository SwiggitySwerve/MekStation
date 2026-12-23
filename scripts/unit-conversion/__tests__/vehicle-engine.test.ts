/**
 * Engine rating and engine code of vehicles. Port of test_vehicle_suspension.py,
 * test_support_vehicle_engine.py and the vehicle cases of
 * test_blk_engine_codes.py.
 */
import engineCodes from '@/types/formats/blk-engine-codes.json';

import { validate } from '../schema';
import { convertVehicle, vehicleText } from './vehicle-helpers';

type Blocks = Parameters<typeof vehicleText>[0];

function rating(blocks: Blocks): number {
  return convertVehicle(vehicleText(blocks)).engine.rating;
}

function support(family: string, tonnage: number, cruiseMP: number) {
  const sides = { LargeSupportTank: 6, SupportVTOL: 5 }[family] ?? 4;
  const unit = convertVehicle(
    vehicleText({
      UnitType: family,
      tonnage,
      cruiseMP,
      motion_type: family === 'SupportVTOL' ? 'VTOL' : 'Tracked',
      armor: Array<number>(sides).fill(1).join('\n'),
    }),
  );
  expect(validate('unit', unit as never)).toStrictEqual([]);
  return unit.engine.rating;
}

describe('Combat vehicle engine rating', () => {
  const hover = { tonnage: 20, cruiseMP: 12, motion_type: 'Hover' };

  it('subtracts the suspension factor', () => {
    expect(rating(hover)).toBe(155);
  });

  it('rounds up to the next five', () => {
    expect(rating({ tonnage: 52, cruiseMP: 3 })).toBe(160);
    expect(rating({ tonnage: '52.9', cruiseMP: 3 })).toBe(160);
  });

  it('is at least 10, and 0 only for a standing unit without an engine', () => {
    expect(rating({ ...hover, cruiseMP: 0 })).toBe(10);
    expect(rating({ ...hover, cruiseMP: 0, engine_type: 8 })).toBe(0);
  });
});

describe('Support vehicle engine rating', () => {
  it('is tonnage times cruise', () => {
    expect(
      rating({
        UnitType: 'SupportTank',
        tonnage: 20,
        cruiseMP: 12,
        motion_type: 'Hover',
      }),
    ).toBe(240);
    expect(support('LargeSupportTank', 120, 3)).toBe(360);
    expect(support('SupportTank', 20, 0)).toBe(0);
  });

  it.each(['SupportTank', 'SupportVTOL'])(
    'keeps the fraction of a %s tonnage',
    (family) => {
      expect(support(family, 4.999, 6)).toBeCloseTo(29.994, 9);
    },
  );

  it.each(['SupportTank', 'SupportVTOL', 'LargeSupportTank'])(
    'is at most 500 for a %s',
    (family) => {
      expect(support(family, 200, 4)).toBe(500);
    },
  );
});

describe('Vehicle engine codes', () => {
  it.each(Object.entries(engineCodes))('reads code %s as %s', (code, name) => {
    for (const UnitType of ['Tank', 'SupportTank'])
      expect(
        convertVehicle(vehicleText({ UnitType, engine_type: code })).engine
          .type,
      ).toBe(name);
  });

  it('takes an absent code as fusion and rejects an unknown one', () => {
    expect(convertVehicle(vehicleText({})).engine.type).toBe('FUSION');
    for (const code of ['-1', '99', '1.5', 'junk', ''])
      expect(() => rating({ engine_type: code })).toThrow('engine_type');
  });
});
