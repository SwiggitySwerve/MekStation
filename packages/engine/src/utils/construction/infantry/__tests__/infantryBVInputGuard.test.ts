import { readFileSync } from 'node:fs';
import path from 'node:path';

import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  type IInfantry,
} from '@/types/unit/PersonnelInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import {
  calculateInfantryBV,
  calculateInfantryFieldGunBV,
  calculateInfantryPrimaryBV,
  calculateInfantrySecondaryBV,
} from '../infantryBV';
import {
  calculateInfantryBVFromUnit,
  computeInfantryBVFromState,
  type InfantryStateLike,
} from '../infantryBVAdapter';
import { mapInfantryDefinition } from '../libraryMapping';

function loadCatalogInfantry(file: string) {
  return UnitContract.parse(
    JSON.parse(
      readFileSync(
        path.join(process.cwd(), 'public/data/units/infantry', file),
        'utf8',
      ),
    ),
  );
}

function makeSavedInfantry(
  editorOverrides: Record<string, unknown> = {},
  sourceFile?: string,
) {
  const baseState = sourceFile
    ? (() => {
        const config = mapInfantryDefinition(loadCatalogInfantry(sourceFile));
        return { ...createDefaultInfantryState(config), ...config };
      })()
    : createDefaultInfantryState({
        chassis: 'Guard Test Platoon',
        model: 'AC5',
      });
  const saved = serializeCustomSmallUnitState(baseState, {
    id: 'saved-infantry-guard-test',
    chassis: baseState.chassis,
    variant: baseState.model || 'Custom',
    era: Era.LATE_SUCCESSION_WARS,
  });
  return {
    ...saved,
    smallUnitEditor: {
      ...saved.smallUnitEditor,
      ...editorOverrides,
    },
  };
}

function makeDomainInfantry(
  overrides: Record<string, unknown> = {},
): IInfantry {
  return {
    unitType: UnitType.INFANTRY,
    motionType: SquadMotionType.FOOT,
    numberOfSquads: 4,
    squadSize: 7,
    armorKit: InfantryArmorKit.NONE,
    hasAntiMechTraining: false,
    primaryWeapon: 'Rifle',
    primaryWeaponId: 'inf-rifle',
    secondaryWeaponCount: 0,
    fieldGuns: [],
    ...overrides,
  } as unknown as IInfantry;
}

describe('Infantry construction BV input guards', () => {
  describe('valid baselines, explicit zeros, fractional damageDivisor, and legacy sparse shapes', () => {
    it('accepts canonical 1-trooper infantry and 0.5 damage divisor via calculateUnitBV', () => {
      const clanSupport = loadCatalogInfantry(
        'clan-support-person-1-person.json',
      );
      expect(calculateUnitBV(clanSupport)).toBe(2);

      const withLightClothing = {
        ...clanSupport,
        armorKit: 'Clothing, Light (e.g. Summer Wear/None)',
        customArmorDamageDivisor: 0.5,
        damageDivisor: 0.5,
        equipment: [
          {
            id: 'clothing,-light-(e.g.-summer-wear-none)',
            name: 'Clothing, Light (e.g. Summer Wear/None)',
            location: 'TROOPERS',
            isRearMounted: false,
          },
        ],
      };
      expect(calculateUnitBV(withLightClothing)).toBe(1);
    });

    it('accepts sparse legacy domain infantry omitting secondaryWeaponCount and fieldGuns', () => {
      const sparse = {
        unitType: UnitType.INFANTRY,
        motionType: SquadMotionType.FOOT,
        numberOfSquads: 1,
        squadSize: 1,
        armorKit: InfantryArmorKit.NONE,
        hasAntiMechTraining: false,
        primaryWeapon: 'Rifle',
        primaryWeaponId: 'inf-rifle',
      };
      expect(calculateUnitBV(sparse)).toBeGreaterThan(0);
    });

    it('accepts valid positive fractional damageDivisor without speculative 0.5 floor and explicit zero secondaryWeaponCount', () => {
      const unit = makeDomainInfantry({
        numberOfSquads: 1,
        squadSize: 10,
        damageDivisor: 0.4,
        secondaryWeaponCount: 0,
      });
      expect(calculateUnitBV(unit)).toBeGreaterThan(0);
    });
  });

  describe('zero infantry counts with equipment fail closed (no field-gun-only BV)', () => {
    it('rejects domain infantry with 0 troopers + AC/5 field gun via calculateUnitBV and calculateBattleValueForUnit', () => {
      const zeroWithGun = makeDomainInfantry({
        numberOfSquads: 0,
        squadSize: 0,
        fieldGuns: [{ equipmentId: 'ac5', name: 'AC/5', crew: 2 }],
      });
      expect(() => calculateUnitBV(zeroWithGun)).toThrow(/squads|troopers/i);
      expect(() => calculateBattleValueForUnit(zeroWithGun)).toThrow(
        /squads|troopers/i,
      );
      expect(() => calculateInfantryBVFromUnit(zeroWithGun)).toThrow(
        /squads|troopers/i,
      );
    });

    it('rejects domain infantry when either squads or squadSize alone is 0 even with field gun', () => {
      const zeroSquads = makeDomainInfantry({
        numberOfSquads: 0,
        squadSize: 7,
        fieldGuns: [{ equipmentId: 'ac5', name: 'AC/5', crew: 2 }],
      });
      const zeroSize = makeDomainInfantry({
        numberOfSquads: 4,
        squadSize: 0,
        fieldGuns: [{ equipmentId: 'ac5', name: 'AC/5', crew: 2 }],
      });
      expect(() => calculateUnitBV(zeroSquads)).toThrow(/squads/i);
      expect(() => calculateUnitBV(zeroSize)).toThrow(/troopersPerSquad/i);
    });

    it('rejects real saved custom infantry design with 0 troopers + AC/5 field gun via calculateUnitBV', () => {
      const saved = makeSavedInfantry({
        platoonComposition: { squads: 0, troopersPerSquad: 0 },
        numberOfSquads: 0,
        squadSize: 0,
        fieldGuns: [
          {
            weaponId: 'ac5',
            equipmentId: 'ac5',
            name: 'AC/5',
            ammoRounds: 20,
            crewCount: 2,
            crew: 2,
          },
        ],
      });
      expect(() => calculateUnitBV(saved)).toThrow(/squads|troopers/i);
    });

    it('rejects real saved library-backed field-gun infantry design when smallUnitEditor has 0 squads', () => {
      const saved = makeSavedInfantry(
        {
          platoonComposition: { squads: 0, troopersPerSquad: 5 },
          numberOfSquads: 0,
        },
        'clan-field-gun-point-motorized-ac5-basic.json',
      );
      expect(() => calculateUnitBV(saved)).toThrow(/squads/i);
    });

    it('rejects direct calculateInfantryBV with totalTroopers = 0 and field gun', () => {
      expect(() =>
        calculateInfantryBV({
          motive: InfantryMotive.FOOT,
          totalTroopers: 0,
          primaryWeapon: { id: 'inf-rifle', bvOverride: 10, damageDivisor: 1 },
          armorKit: InfantryArmorKit.NONE,
          fieldGuns: [{ id: 'ac5', bvOverride: 70 }],
        }),
      ).toThrow(/totalTroopers/i);
    });
  });

  describe('missing, negative, nonfinite, and fractional required counts fail closed', () => {
    it.each([
      ['missing numberOfSquads', { numberOfSquads: undefined }, /squads/i],
      ['null numberOfSquads', { numberOfSquads: null }, /squads/i],
      ['negative numberOfSquads', { numberOfSquads: -2 }, /squads/i],
      ['NaN numberOfSquads', { numberOfSquads: Number.NaN }, /squads/i],
      [
        'Infinity numberOfSquads',
        { numberOfSquads: Number.POSITIVE_INFINITY },
        /squads/i,
      ],
      [
        'fractional numberOfSquads',
        { numberOfSquads: 1.5, squadSize: 4 },
        /squads/i,
      ],
      ['missing squadSize', { squadSize: undefined }, /troopersPerSquad/i],
      ['null squadSize', { squadSize: null }, /troopersPerSquad/i],
      ['negative squadSize', { squadSize: -3 }, /troopersPerSquad/i],
      ['NaN squadSize', { squadSize: Number.NaN }, /troopersPerSquad/i],
      [
        'fractional squadSize',
        { numberOfSquads: 4, squadSize: 2.5 },
        /troopersPerSquad/i,
      ],
      // Negative * negative = positive totalTroopers (+6) must still be rejected!
      [
        'double-negative counts multiplying to positive total',
        { numberOfSquads: -2, squadSize: -3 },
        /squads/i,
      ],
      [
        'negative secondaryWeaponCount',
        { secondaryWeaponCount: -1 },
        /secondaryWeaponCount/i,
      ],
      [
        'fractional secondaryWeaponCount',
        { secondaryWeaponCount: 1.5 },
        /secondaryWeaponCount/i,
      ],
      [
        'NaN secondaryWeaponCount',
        { secondaryWeaponCount: Number.NaN },
        /secondaryWeaponCount/i,
      ],
      [
        'null secondaryWeaponCount',
        { secondaryWeaponCount: null },
        /secondaryWeaponCount/i,
      ],
      ['zero damageDivisor', { damageDivisor: 0 }, /damageDivisor/i],
      ['negative damageDivisor', { damageDivisor: -1 }, /damageDivisor/i],
      ['NaN damageDivisor', { damageDivisor: Number.NaN }, /damageDivisor/i],
      [
        'Infinity damageDivisor',
        { damageDivisor: Number.POSITIVE_INFINITY },
        /damageDivisor/i,
      ],
    ])(
      'rejects domain infantry with %s via calculateUnitBV',
      (_label, overrides, pattern) => {
        const unit = makeDomainInfantry(overrides);
        expect(() => calculateUnitBV(unit)).toThrow(pattern);
      },
    );

    it.each([
      [
        'fractional squads with integer product',
        { platoonComposition: { squads: 1.5, troopersPerSquad: 4 } },
        /squads/i,
      ],
      [
        'double-negative composition multiplying to +6',
        { platoonComposition: { squads: -2, troopersPerSquad: -3 } },
        /squads/i,
      ],
      [
        'negative secondaryWeaponCount',
        { secondaryWeaponCount: -1 },
        /secondaryWeaponCount/i,
      ],
      [
        'fractional secondaryWeaponCount',
        { secondaryWeaponCount: 0.5 },
        /secondaryWeaponCount/i,
      ],
    ])(
      'rejects real saved custom infantry design with %s via calculateUnitBV',
      (_label, editorOverrides, pattern) => {
        const saved = makeSavedInfantry(editorOverrides);
        expect(() => calculateUnitBV(saved)).toThrow(pattern);
      },
    );

    it.each([
      ['zero damageDivisor', { damageDivisor: 0 }, /damageDivisor/i],
      ['negative damageDivisor', { damageDivisor: -2 }, /damageDivisor/i],
      ['negative groundMP', { groundMP: -1 }, /runMP|mp/i],
      ['fractional groundMP', { groundMP: 1.5 }, /runMP|mp/i],
      ['negative jumpMP', { jumpMP: -1 }, /jumpMP/i],
      ['fractional jumpMP', { jumpMP: 1.5 }, /jumpMP/i],
    ])(
      'rejects real saved library-backed infantry design with %s via calculateUnitBV',
      (_label, editorOverrides, pattern) => {
        const saved = makeSavedInfantry(
          editorOverrides,
          'clan-support-person-1-person.json',
        );
        expect(() => calculateUnitBV(saved)).toThrow(pattern);
      },
    );

    it('rejects missing platoonComposition on computeInfantryBVFromState', () => {
      const broken = {
        infantryMotive: InfantryMotive.FOOT,
        platoonComposition: undefined,
        armorKit: InfantryArmorKit.NONE,
        hasAntiMechTraining: false,
        primaryWeapon: 'Rifle',
        primaryWeaponId: 'inf-rifle',
        secondaryWeaponCount: 0,
        fieldGuns: [],
      } as unknown as InfantryStateLike;
      expect(() => computeInfantryBVFromState(broken)).toThrow(
        /platoonComposition/i,
      );
    });

    it('rejects serialized infantry JSON with dropped platoon via calculateUnitBV', () => {
      const { platoon: _dropped, ...missingPlatoon } = loadCatalogInfantry(
        'clan-support-person-1-person.json',
      );
      expect(() => calculateUnitBV(missingPlatoon)).toThrow(/squads/i);
    });
  });

  describe('partial estimators remain unchanged', () => {
    it('keeps calculateInfantryPrimaryBV, calculateInfantrySecondaryBV, and calculateInfantryFieldGunBV behavior intact', () => {
      expect(
        calculateInfantryPrimaryBV({
          id: 'inf-broken',
          bvOverride: 50,
          damageDivisor: 0,
        }),
      ).toBe(0);
      expect(
        calculateInfantrySecondaryBV({
          id: 'inf-srm2',
          bvOverride: 25,
          damageDivisor: 1,
          secondaryRatio: 0,
        }),
      ).toBe(0);
      expect(
        calculateInfantryFieldGunBV([{ id: 'ac5', bvOverride: 70 }]).total,
      ).toBe(70);
    });
  });
});
