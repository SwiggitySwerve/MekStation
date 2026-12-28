/**
 * Regression tests for F3: Conventional Infantry malformed/nonfinite/fractional
 * individual counts must fail closed at the shared validation boundary.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `loaders/BLKInfantryFile.java:78-87` (required integer `squad_size` and `squadn`)
 *   - `units/ConvInfantry.java:2724-2726` (`autoSetInternal()` uses `squadSize * squadCount`)
 *   - `verifier/TestInfantry.java:189-299` (squad, platoon, secondary weapon, armor kit, field gun crew limits)
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985` (embedded in `personnel-validity.json`)
 */
import { BlkParserService } from '@/services/conversion/BlkParserService';
import personnelFixtures from '@/services/units/handlers/__tests__/fixtures/personnel-validity.json';
import { createInfantryHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  InfantryMotive,
  type IInfantryFieldGun,
} from '@/types/unit/InfantryInterfaces';
import { isInfantry, type IInfantry } from '@/types/unit/PersonnelInterfaces';

import { buildFieldGun, findFieldGunById } from '../fieldGuns';
import {
  validateFieldGuns,
  validateInfantrySource,
  validateMotiveCompatibility,
  validatePlatoonDefaultWarning,
  validatePlatoonSize,
} from '../validation';

const parser = new BlkParserService();
const handler = createInfantryHandler();

const AC5_FIELD_GUN: IInfantryFieldGun = {
  weaponId: 'ac5',
  equipmentId: 'ac5',
  name: 'Autocannon/5',
  crewCount: 3,
  crew: 3,
  ammoRounds: 20,
};

function loadPinnedInfantry(pathFragment: string): IInfantry {
  const row = personnelFixtures.rows.find((entry) =>
    entry.path.includes(pathFragment),
  );
  if (!row) throw new Error(`Missing pinned fixture: ${pathFragment}`);
  const parsed = parser.parse(row.content);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  const handled = handler.parse(parsed.data.document);
  if (!handled.success) throw new Error(handled.error.errors.join('; '));
  if (!isInfantry(handled.data.unit)) {
    throw new Error('Expected IInfantry unit');
  }
  return handled.data.unit;
}

describe('Infantry construction count validation (F3)', () => {
  const malformedCounts: readonly [string, number][] = [
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['fractional 12.5', 12.5],
    ['fractional 7.5', 7.5],
    ['undefined', undefined as unknown as number],
    ['null', null as unknown as number],
    ['numeric string', '28' as unknown as number],
  ];

  it.each(malformedCounts)(
    'rejects %s in validatePlatoonSize, validateMotiveCompatibility, and validateFieldGuns',
    (_label, badCount) => {
      const platoonErrors = validatePlatoonSize(badCount);
      expect(platoonErrors).toHaveLength(1);
      expect(platoonErrors[0]).toContain('[VAL-INF-PLATOON]');

      const vtolErrors = validateMotiveCompatibility(
        InfantryMotive.MECHANIZED_VTOL,
        badCount,
      );
      expect(vtolErrors).toHaveLength(1);
      expect(vtolErrors[0]).toContain('[VAL-INF-PLATOON]');

      const footErrors = validateMotiveCompatibility(
        InfantryMotive.FOOT,
        badCount,
      );
      expect(footErrors).toHaveLength(1);
      expect(footErrors[0]).toContain('[VAL-INF-PLATOON]');

      const fieldGunErrors = validateFieldGuns(badCount, [AC5_FIELD_GUN]);
      expect(
        fieldGunErrors.some((message) => message.includes('[VAL-INF-PLATOON]')),
      ).toBe(true);

      expect(
        validatePlatoonDefaultWarning(InfantryMotive.FOOT, badCount),
      ).toEqual([]);
    },
  );

  it('rejects malformed field gun crewCount on approved and unapproved guns', () => {
    for (const badCrew of [Number.NaN, Number.POSITIVE_INFINITY, 2.5, 0, -1]) {
      const approvedErrors = validateFieldGuns(20, [
        { ...AC5_FIELD_GUN, crewCount: badCrew },
      ]);
      expect(
        approvedErrors.some((message) =>
          message.includes('[VAL-INF-FIELD-GUN]'),
        ),
      ).toBe(true);

      const unapprovedErrors = validateFieldGuns(20, [
        {
          weaponId: 'custom-cannon',
          equipmentId: 'custom-cannon',
          name: 'Custom Cannon',
          crewCount: badCrew,
          crew: badCrew,
          ammoRounds: 10,
        },
      ]);
      expect(
        unapprovedErrors.some((message) =>
          message.includes('not a weapon in the catalog'),
        ),
      ).toBe(true);
      expect(
        unapprovedErrors.some((message) =>
          message.includes('positive whole number'),
        ),
      ).toBe(true);
    }
  });
});

describe('Infantry source individual count validation (F3)', () => {
  it('preserves valid pinned BLKs and valid sparse stock records', () => {
    const police = loadPinnedInfantry('Clan Jade Falcon Police.blk');
    expect(police.isValid).toBe(true);
    expect(police.validationErrors).toEqual([]);

    const ac10Platoon = loadPinnedInfantry('Motorized AC10 3067+)');
    expect(ac10Platoon.isValid).toBe(true);
    expect(ac10Platoon.validationErrors).toEqual([]);

    const sparse: IInfantry = {
      ...police,
      constructionSource: undefined,
      bvOffense: undefined,
      armorKitCount: undefined,
      motionType: SquadMotionType.FOOT,
      squadSize: 7,
      numberOfSquads: 4,
      platoonStrength: 28,
      secondaryWeaponCount: 0,
      fieldGuns: [],
    };
    expect(validateInfantrySource(sparse)).toEqual([]);
  });

  it.each<[string, Partial<IInfantry>]>([
    ['squadSize NaN', { squadSize: Number.NaN }],
    ['squadSize Infinity', { squadSize: Number.POSITIVE_INFINITY }],
    [
      'squadSize fractional even with integer product',
      { squadSize: 2.5, numberOfSquads: 4, platoonStrength: 10 },
    ],
    ['squadSize undefined', { squadSize: undefined as unknown as number }],
    ['numberOfSquads NaN', { numberOfSquads: Number.NaN }],
    ['numberOfSquads Infinity', { numberOfSquads: Number.POSITIVE_INFINITY }],
    [
      'numberOfSquads fractional even with integer product',
      { squadSize: 4, numberOfSquads: 2.5, platoonStrength: 10 },
    ],
    ['numberOfSquads zero', { numberOfSquads: 0 }],
    ['numberOfSquads negative', { numberOfSquads: -4 }],
    ['platoonStrength NaN', { platoonStrength: Number.NaN }],
    ['platoonStrength Infinity', { platoonStrength: Number.POSITIVE_INFINITY }],
    ['platoonStrength fractional', { platoonStrength: 14.5 }],
    ['platoonStrength zero', { platoonStrength: 0 }],
    ['platoonStrength negative', { platoonStrength: -7 }],
    ['secondaryWeaponCount NaN', { secondaryWeaponCount: Number.NaN }],
    ['secondaryWeaponCount fractional', { secondaryWeaponCount: 1.5 }],
    ['secondaryWeaponCount negative', { secondaryWeaponCount: -1 }],
    ['armorKitCount NaN', { armorKitCount: Number.NaN }],
    ['armorKitCount fractional', { armorKitCount: 0.5 }],
    ['armorKitCount negative', { armorKitCount: -1 }],
  ])(
    'rejects malformed individual count (%s) in validateInfantrySource and InfantryUnitHandler.validate',
    (_label, overrides) => {
      const police = loadPinnedInfantry('Clan Jade Falcon Police.blk');
      const mutated: IInfantry = { ...police, ...overrides };

      const sourceErrors = validateInfantrySource(mutated);
      expect(sourceErrors.length).toBeGreaterThan(0);

      const validation = handler.validate(mutated);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toEqual(expect.arrayContaining(sourceErrors));
    },
  );

  it('rejects malformed editor field gun crew while preserving over-crew and unrelated errors', () => {
    const police = loadPinnedInfantry('Clan Jade Falcon Police.blk');
    const editorBase: IInfantry = {
      ...police,
      constructionSource: { motion_type: 'Leg', 'Field Guns Equipment': [] },
      motionType: SquadMotionType.JUMP,
      squadSize: 5,
      numberOfSquads: 4,
      platoonStrength: 20,
      fieldGuns: [
        { equipmentId: 'heavy-gun', name: 'Heavy Gun', crew: 21 },
        { equipmentId: 'bad-gun', name: 'Bad Gun', crew: Number.NaN },
      ],
    };

    const sourceErrors = validateInfantrySource(editorBase);
    expect(
      sourceErrors.some((message) =>
        message.includes('Invalid field gun crew for bad-gun'),
      ),
    ).toBe(true);
    expect(sourceErrors).toContain(
      'Insufficient troopers to operate the field guns!',
    );

    const validation = handler.validate(editorBase);
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toContain(
      'Insufficient troopers to operate the field guns!',
    );
  });
});

// TestInfantry.java:276-299,361-363 (MegaMek 48fcb2f64).
describe('field guns', () => {
  const gun = (id: string) => buildFieldGun(findFieldGunById(id)!);
  const errors = (troopers: number, ...guns: ReturnType<typeof gun>[]) =>
    validateFieldGuns(troopers, guns);
  const tooFew =
    '[VAL-INF-FIELD-GUN] Insufficient troopers to operate the field guns!';

  it('need a trooper per ton of each gun, at least two', () => {
    expect(errors(24, ...Array(4).fill(gun('ac2')))).toEqual([]);
    expect(errors(28, ...Array(5).fill(gun('ac2')))).toEqual([tooFew]);
    expect(errors(4, gun('mg'), gun('mg'))).toEqual([]);
  });

  it('take the crew from the gun, not from a saved number', () => {
    const saved = { ...gun('ac2'), crewCount: 2, crew: 2 };
    expect(errors(5, saved)).toEqual([tooFew]);
  });

  it('are all of one type', () => {
    expect(errors(28, gun('mg'), gun('flamer'))).toEqual([
      '[VAL-INF-FIELD-GUN] All field guns must be of the same type and size!',
    ]);
  });

  it('include only one artillery piece', () => {
    const thumper = {
      ...gun('mg'),
      weaponId: 'ISThumper',
      equipmentId: 'ISThumper',
      name: 'ISThumper',
    };
    expect(errors(30, thumper, thumper)).toContain(
      '[VAL-INF-FIELD-GUN] Infantry may only use a single field artillery weapon!',
    );
  });
});
