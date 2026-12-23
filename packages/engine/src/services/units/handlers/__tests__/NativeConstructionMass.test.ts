/**
 * Source -> handler -> public calculations, including changes to native inputs.
 * MegaMek 48fcb2f64 TestEntity.java:993-1003,1063-1095, TestAero.java:604-626,
 * TestSmallCraft.java:514-528, TestAdvancedAerospace.java:617-631,
 * TestBattleArmor.java:1033-1063,1293-1314, TestInfantry.java:550-596.
 * Input files are pinned in the adjacent mm-data 50f7efef0 fixtures.
 */
import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getUnitTypeRegistry } from '@/services/units/UnitTypeRegistry';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantrySpecialization } from '@/types/unit/PersonnelInterfaces';
import {
  calculateInfantryTransportWeight,
  createDefaultInfantryState,
} from '@/unit-editor/infantryState';
import {
  constructionCharge,
  incompleteSourceMassReason,
  measureBlkSourceMass,
} from '@/utils/construction/blkSourceMass';

import { initializeUnitTypeHandlers } from '../initializeHandlers';
import aerospace from './fixtures/aerospace-capital-validity.json';
import support from './fixtures/fixed-wing-support.json';
import personnel from './fixtures/personnel-validity.json';

const parser = new BlkParserService();
beforeAll(() => initializeUnitTypeHandlers());

function source(fragment: string) {
  const row = [...aerospace.rows, ...support.rows, ...personnel.rows].find(
    (r) => r.path.includes(fragment),
  );
  if (!row) throw new Error('Missing source ' + fragment);
  return row.content;
}

function load(content: string) {
  const parsed = parser.parse(content);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  const doc = parsed.data.document;
  const handler = getUnitTypeRegistry().getHandlerForDocument(doc);
  if (!handler) throw new Error(doc.unitType);
  const result = handler.parse(doc);
  if (!result.success) throw new Error(JSON.stringify(result.error));
  const unit = result.data.unit;
  const validation = handler.validate(unit);
  expect(unit.isValid).toBe(validation.isValid);
  expect(unit.validationErrors).toEqual(validation.errors);
  return { doc, handler, unit, validation };
}

it.each([
  ['Boomerang Spotter Plane', 4.999, 4.999],
  ['King Karnov Transport KC-6', 200, 200],
  ['M3 Drone CASPAR', 4000, 3967.5],
  ['Scytha A.blk', 90, 92],
  ['Quetzalcoatl-Scout', 90000, 90000],
  ['Intrepid Assault Craft (2331)', 150, 171],
  ['Drake SDS Control Station', 12000, 12000],
  ['Vincent Corvette Mk42', 420000, 420000],
  ['Achileus BA (Sqd 4) [David]', 3, 2.56],
  ['Water Elemental Mining Suit (Sqd4)', 4, 3.56],
  ['Hipposaur)(Auto-Rifle_Auto-Cannon)', 144, 144],
] as const)(
  'keeps stable family totals and remaining capacity for %s',
  (name, design, rounded) => {
    const { unit, handler } = load(source(name));
    expect(unit.totalWeight).toBe(rounded);
    expect(unit.remainingTonnage).toBeCloseTo(design - rounded, 9);
    expect(handler.calculateWeight(unit)).toBe(rounded);
    expect(handler.calculateWeight({ ...unit, totalWeight: 0 })).toBe(rounded);
  },
);

it.each([
  [59.501, 200, 0, true],
  [59.504999, 200, 0, true],
  [59.505, 200.01, -0.01, false],
  [59.51, 200.01, -0.01, false],
  [59.99, 200.49, -0.49, false],
] as const)(
  'keeps native and local final rounding separate on King Karnov with %s t of cargo',
  (cargo, charged, remaining, valid) => {
    const { doc, unit, validation, handler } = load(
      source('King Karnov Transport KC-6').replace(
        'cargobay:59.5:',
        'cargobay:' + cargo + ':',
      ),
    );
    const measured = measureBlkSourceMass(doc);
    expect(measured?.weightExact).toBeCloseTo(140.5 + cargo, 10);
    expect(measured?.weightRounded).toBe(200.5);
    expect(handler.calculateWeight(unit)).toBe(charged);
    expect(unit.totalWeight).toBe(charged);
    expect(unit.remainingTonnage).toBe(remaining);
    expect(validation.isValid).toBe(valid);
    expect(
      validation.errors.filter((e) => /Weight:|exceeds tonnage/.test(e)),
    ).toHaveLength(valid ? 0 : 1);
  },
);

it('rejects 300t on a 200t support aircraft even when the supplied total conceals added cargo', () => {
  const original = source('King Karnov Transport KC-6');
  expect(load(original).validation.isValid).toBe(true);
  const { unit, validation, handler } = load(
    original.replace('cargobay:59.5:', 'cargobay:159.5:'),
  );
  expect(validation.isValid).toBe(false);
  expect(
    validation.errors.filter(
      (e) => e.includes('greater than') || e.includes('exceeds tonnage'),
    ),
  ).toEqual(['Weight: 300.0 is greater than 200.0']);
  expect(unit.totalWeight).toBe(300);
  expect(unit.remainingTonnage).toBe(-100);
  expect(handler.validate({ ...unit, totalWeight: 200 }).isValid).toBe(false);
});

it('does not silently replace unresolved equipment with nominal tonnage', () => {
  const { unit, validation, handler } = load(
    source('Scytha A.blk').replaceAll('CLLRM20:OMNI', 'NoSuchMount:OMNI'),
  );
  expect(validation.isValid).toBe(false);
  expect(validation.errors.join(' ')).toContain('NoSuchMount');
  expect(() => handler.calculateWeight(unit)).toThrow(/NoSuchMount/);
});

it('rejects a fighter over the overall armor cap even with balanced arcs', () => {
  const { validation } = load(
    source('Scytha A.blk').replace('89\n66\n66\n47', '181\n180\n180\n180'),
  );
  expect(validation.errors).toContain(
    'Total armor,721, is greater than the maximum: 720',
  );
});

it('checks actual armor tonnage on a capital ship', () => {
  const { validation } = load(
    source('Quetzalcoatl-Scout') + '\n<armorWeight>\n50000\n</armorWeight>\n',
  );
  expect(validation.errors.join(' ')).toMatch(
    /Total armor, 50000\.0 tons, is greater than the maximum/,
  );
});

it('rejects a capital ship that spends fewer tons than its allocated armor requires', () => {
  const { validation } = load(
    source('Quetzalcoatl-Scout') + '\n<armorWeight>\n0\n</armorWeight>\n',
  );
  expect(validation.errors).toContain(
    'More armor allocated than is available according to armor tonnage.',
  );
});

it('rejects an overloaded individual suit when the remaining squad is below capacity', () => {
  const text = source('Achileus BA (Sqd 4) [David]').replace(
    '<Trooper 1 Equipment>',
    '<Trooper 1 Equipment>\nMission Equipment Storage:Body:SIZE:200.0',
  );
  const { unit, validation } = load(text);
  expect(validation.errors.join(' ')).toMatch(
    /Trooper 1 Weight: 0.84 is greater than 0.75/,
  );
  // BLKBattleArmorFile.java:90: squad transport tonnage is squadSize (4 t),
  // distinct from class budget weightDesign (3.0 t) and actual squad total (2.76 t).
  expect(unit.tonnage).toBe(4);
  expect(unit.totalWeight).toBe(2.76);
  expect(unit.remainingTonnage).toBeCloseTo(0.24, 9);
});

it('applies the squad allowance separately from the individual suit cap', () => {
  const base = source('Achileus BA (Sqd 4) [David]');
  const extra = (kg: number) =>
    load(
      base.replace(
        '</Squad Equipment>',
        'Mission Equipment Storage:Body:SIZE:' + kg + '\n</Squad Equipment>',
      ),
    );
  // 2.56 + (4 x 0.172) = 3.248, while the individual limit remains 0.75.
  expect(
    extra(172).validation.errors.some((e) => e.includes('Trooper 1 Weight')),
  ).toBe(true);
  expect(
    extra(172).validation.errors.some((e) => /^Squad Weight:/.test(e)),
  ).toBe(false);
  // 4 x 173 kg brings 2,560 kg to 3,252 kg, 2 kg beyond the squad allowance.
  const aboveAllowance = extra(173);
  expect(aboveAllowance.unit.remainingTonnage).toBe(-0.252);
  expect(aboveAllowance.validation.errors).toContain(
    'Squad Weight: 3.252 is greater than 3.0',
  );
  expect(aboveAllowance.validation.errors).toContain(
    'Trooper 1 Weight: 0.813 is greater than 0.75',
  );
  const over = extra(174);
  expect(over.unit.remainingTonnage).toBe(-0.256);
  expect(over.validation.errors).toContain(
    'Squad Weight: 3.256 is greater than 3.0',
  );
});

it('reports a one-kilogram suit overload with room left in the squad', () => {
  const text = source('Achileus BA (Sqd 4) [David]').replace(
    '<Trooper 1 Equipment>',
    '<Trooper 1 Equipment>\nMission Equipment Storage:Body:SIZE:111.0',
  );
  const { unit, validation } = load(text);
  expect(unit.remainingTonnage).toBe(0.329);
  expect(validation.errors).toContain(
    'Trooper 1 Weight: 0.751 is greater than 0.75',
  );
  expect(validation.errors.some((e) => /^Squad Weight:/.test(e))).toBe(false);
});

describe('Conventional Infantry carrying weight vs raw Java design (F2)', () => {
  // MegaMek 48fcb2f64: ConvInfantry.java:2153-2155, TestInfantry.java:538-553,601-658,
  // TestEntity.java:339-341,355-357,993-1003.
  const BOUNDARY_PARATROOPER_BLK = [
    '<UnitType>',
    'Infantry',
    '</UnitType>',
    '<Name>',
    'Boundary Paratroopers',
    '</Name>',
    '<Model>',
    'Probe',
    '</Model>',
    '<year>',
    '3050',
    '</year>',
    '<type>',
    'IS Level 3',
    '</type>',
    '<motion_type>',
    'Leg',
    '</motion_type>',
    '<Troopers Equipment>',
    'AntiMekGear',
    '</Troopers Equipment>',
    '<squad_size>',
    '5',
    '</squad_size>',
    '<squadn>',
    '2',
    '</squadn>',
    '<Primary>',
    'InfantryAssaultRifle',
    '</Primary>',
    '<specialization>',
    '512',
    '</specialization>',
  ].join('\n');

  // Custom beast mount (InfantryMount.java:213-261): (1.3004 + 0.2) * 1 = 1.5004 t.
  // Genuine +400 g over 1.5 t: TestEntity.calculateWeight rounds down to 1.5 t,
  // whereas carryingTons and TestInfantry.getWeight both ceil to 2.0 t.
  const REAL_OVERAGE_MOUNT =
    'Beast:Custom:ProbeMount,LARGE,1.3004,3,INF_LEG,0,0,1.0,0,0,0';
  const REAL_OVERAGE_BEAST_BLK = [
    '<UnitType>',
    'Infantry',
    '</UnitType>',
    '<Name>',
    'Real Overage Beast Probe',
    '</Name>',
    '<Model>',
    'Probe',
    '</Model>',
    '<year>',
    '3050',
    '</year>',
    '<type>',
    'IS Level 3',
    '</type>',
    '<motion_type>',
    REAL_OVERAGE_MOUNT,
    '</motion_type>',
    '<squad_size>',
    '1',
    '</squad_size>',
    '<squadn>',
    '1',
    '</squadn>',
  ].join('\n');

  it('uses carryingTons (1.5 t) on the 1.5000000000000002 IEEE-754 boundary without leaking weightDesign (2 t) or phantom remaining tonnage', () => {
    const { doc, handler, unit, validation } = load(BOUNDARY_PARATROOPER_BLK);
    const measured = measureBlkSourceMass(doc);
    expect(measured).toBeDefined();
    // Raw Java reference quantities remain untouched.
    expect(measured?.weightExact).toBe(1.5000000000000002);
    expect(measured?.weightRounded).toBe(1.5);
    expect(measured?.weightDesign).toBe(2);
    // Local Infantry carrying comes from sourceWeight.ts carryingTons.
    expect(measured?.weightCharged).toBe(1.5);
    expect(constructionCharge(measured!)).toBe(1.5);

    expect(validation.isValid).toBe(true);
    expect(unit.tonnage).toBe(1.5);
    expect(unit.totalWeight).toBe(1.5);
    expect(unit.remainingTonnage).toBe(0);
    expect(handler.calculateWeight(unit)).toBe(1.5);

    const { nativePersonnelConstruction: _, ...nonBlkUnit } = unit as IInfantry;
    expect(handler.calculateWeight(nonBlkUnit as IInfantry)).toBe(1.5);

    const state = {
      ...createDefaultInfantryState({
        platoonComposition: { squads: 2, troopersPerSquad: 5 },
      }),
      specialization: InfantrySpecialization.PARATROOPER,
      hasAntiMechTraining: true,
    };
    expect(calculateInfantryTransportWeight(state)).toBe(1.5);
  });

  it('agrees across native BLK, non-BLK handler, and editor state at 1.5004 t (2 t carrying vs 1.5 t weightRounded)', () => {
    const { doc, handler, unit, validation } = load(REAL_OVERAGE_BEAST_BLK);
    const measured = measureBlkSourceMass(doc);
    expect(measured).toBeDefined();
    expect(measured?.weightExact).toBe(1.5004);
    expect(measured?.weightRounded).toBe(1.5);
    expect(measured?.weightDesign).toBe(2);
    expect(measured?.weightCharged).toBe(2);
    expect(constructionCharge(measured!)).toBe(2);

    expect(validation.isValid).toBe(true);
    expect(unit.tonnage).toBe(2);
    expect(unit.totalWeight).toBe(2);
    expect(unit.remainingTonnage).toBe(0);
    expect(handler.calculateWeight(unit)).toBe(2);

    const { nativePersonnelConstruction: _, ...nonBlkUnit } = unit as IInfantry;
    expect(handler.calculateWeight(nonBlkUnit as IInfantry)).toBe(2);

    const state = {
      ...createDefaultInfantryState({
        platoonComposition: { squads: 1, troopersPerSquad: 1 },
      }),
      motionType: SquadMotionType.BEAST,
      beastMount: REAL_OVERAGE_MOUNT,
    };
    expect(calculateInfantryTransportWeight(state)).toBe(2);
  });

  it('fails closed on unresolved native Infantry equipment and never falls back to weightRounded', () => {
    const unresolvedBlk =
      BOUNDARY_PARATROOPER_BLK +
      '\n<Field Guns Equipment>\nNoSuchInfantryFieldGun\n</Field Guns Equipment>\n';
    const { doc, handler, unit, validation } = load(unresolvedBlk);
    const measured = measureBlkSourceMass(doc);
    expect(measured?.weightCharged).toBeUndefined();
    expect(measured?.weightDesign).toBeUndefined();
    expect(measured?.weightRounded).toBeUndefined();
    expect(constructionCharge(measured!)).toBeUndefined();

    expect(validation.isValid).toBe(false);
    expect(validation.errors.join(' ')).toMatch(
      /Construction weight unavailable:.*NoSuchInfantryFieldGun/,
    );
    expect(Number.isNaN(unit.tonnage)).toBe(true);
    expect(Number.isNaN(unit.totalWeight)).toBe(true);
    expect(Number.isNaN(unit.remainingTonnage)).toBe(true);
    expect(() => handler.calculateWeight(unit)).toThrow(
      /Construction weight unavailable:.*NoSuchInfantryFieldGun/,
    );

    const partialInfantryMass = {
      family: 'infantry' as const,
      terms: { 'mount.weight': 1.3004, 'mount.trooperGear': 0.2 },
      weightExact: 1.5004,
      weightRounded: 1.5,
      weightDesign: 2,
    };
    expect(constructionCharge(partialInfantryMass)).toBeUndefined();
    expect(incompleteSourceMassReason(partialInfantryMass)).toBeTruthy();
  });
});
