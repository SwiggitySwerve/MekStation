/**
 * Pinned MegaMek 48fcb2f6 ProtoMek BV on real mm-data sources (UL-16b oracle).
 * Java totals are the oracle `battleValue.total` (ignoreC3, ignoreSkill, ignoreTAG).
 */
import * as fs from 'fs';
import * as path from 'path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { getProtoAmmo } from '@/utils/construction/protomech/protoMechAmmo';

const parser = new BlkParserService();
const handler = new ProtoMechUnitHandler();

/** Gameplay fields of the pinned BLK; prose sections are dropped. */
function blk(fields: Record<string, string>): string {
  return Object.entries({
    UnitType: 'ProtoMek',
    type: 'Clan Level 2',
    ...fields,
  })
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n');
}

function dispatcherBV(text: string) {
  const parsed = parser.parse(text);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  const result = handler.parse(parsed.data.document);
  if (!result.success) throw new Error(result.error.errors.join('; '));
  const unit = result.data.unit;
  const dispatched = calculateBattleValueForUnit(unit);
  if (dispatched?.kind !== 'protomech') throw new Error('not dispatched');
  return {
    dispatched: dispatched.breakdown,
    handler: handler.calculateBV(unit),
  };
}

const CENTAUR_2 = blk({
  Name: 'Centaur',
  Model: '2',
  year: '3063',
  motion_type: 'Biped',
  cruiseMP: '6',
  jumpingMP: '0',
  armor: '3\n7\n2\n2\n4\n3',
  tonnage: '5.0',
  'Body Equipment': 'Clan Ammo SRM-2 (10)\nEIInterface',
  'Torso Equipment': 'CLSRM2',
  'Main Gun Equipment': 'CLHeavySmallLaser',
});
const CENTAUR_4 = blk({
  Name: 'Centaur',
  Model: '4',
  year: '3071',
  motion_type: 'Biped',
  cruiseMP: '6',
  jumpingMP: '0',
  armor: '4\n10\n2\n2\n6\n3',
  tonnage: '5.0',
  'Body Equipment':
    'Clan Ammo SRM-1 (20)\nCLMyomerBooster\nCLAPGaussRifle Ammo (13)\nEIInterface',
  'Torso Equipment': 'CLSRM1\nCLSRM1',
  'Main Gun Equipment': 'CLAPGaussRifle',
});
const GORGON_3 = blk({
  Name: 'Gorgon',
  Model: '3',
  year: '3066',
  motion_type: 'Biped',
  cruiseMP: '5',
  jumpingMP: '0',
  armor: '4\n16\n4\n4\n10',
  tonnage: '8.0',
  'Body Equipment': 'Clan Ammo SRM-4 (20)\nEIInterface',
  'Torso Equipment': 'CLSRM4\nCLSRM4',
});

describe('ProtoMek dispatcher Run (Entity.getRunMP, ProtoMek.java:612-627)', () => {
  it('derives Run as ceil(1.5 x Walk), or 2 x Walk with the booster', () => {
    expect(dispatcherBV(CENTAUR_2).dispatched.speedFactor).toBe(1.5); // Run 9
    expect(dispatcherBV(CENTAUR_4).dispatched.speedFactor).toBe(1.89); // Run 12
  });
});

describe('ProtoMek ammo BV (ProtoMekBVCalculator.getAmmoBV, AmmoType.getKgPerShotBV)', () => {
  it('prices ammo per kilogram of shots, not per ton bin', () => {
    expect(dispatcherBV(GORGON_3).dispatched.ammoBV).toBeCloseTo(4, 10);
  });
});

describe('ProtoMek ammo facts come from the generated catalog record', () => {
  it.each([
    // AmmoType.java line of each kgPerShot; LRM-3 is not 1000 / shots per ton.
    ['Clan Ammo ProtoMech LRM-3', 24.99, 4, 'LRM:3'], // :9255
    ['Clan Ammo SRM-1', 10, 2, 'SRM:1'], // :9912
    ['Clan Streak SRM 2 Ammo', 10, 5, 'SRM_STREAK:2'], // :10443
    ['CLPlasmaCannonAmmo', 100, 21, 'PLASMA:2'], // :12230
    ['Clan Machine Gun Ammo - Proto', 5, 1, 'MG:2'], // :14376
  ])('%s', (name, kgPerShot, battleValue, group) => {
    expect(getProtoAmmo(name)).toEqual({ kgPerShot, battleValue, group });
  });

  it('leaves names without a generated per-shot record to the ton-bin path', () => {
    expect(getProtoAmmo('Not An Ammo')).toBeUndefined();
  });
});
