/**
 * Source -> handler -> public calculations, including changes to native inputs.
 * MegaMek 48fcb2f64 TestEntity.java:993-1003,1063-1095, TestAero.java:604-626,
 * TestSmallCraft.java:514-528, TestAdvancedAerospace.java:617-631,
 * TestBattleArmor.java:1033-1063,1293-1314, TestInfantry.java:550-596.
 * Input files are pinned in the adjacent mm-data 50f7efef0 fixtures.
 */
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getUnitTypeRegistry } from '@/services/units/UnitTypeRegistry';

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
  'uses rounded verifier mass and remaining capacity for %s',
  (name, design, rounded) => {
    const { unit, handler } = load(source(name));
    expect(unit.totalWeight).toBe(rounded);
    expect(unit.remainingTonnage).toBeCloseTo(design - rounded, 9);
    expect(handler.calculateWeight(unit)).toBe(rounded);
    expect(handler.calculateWeight({ ...unit, totalWeight: 0 })).toBe(rounded);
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
  expect(unit.tonnage).toBe(0);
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
  expect(extra(173).validation.errors).toContain(
    'Squad Weight: 3.252 is greater than 3.0',
  );
});
