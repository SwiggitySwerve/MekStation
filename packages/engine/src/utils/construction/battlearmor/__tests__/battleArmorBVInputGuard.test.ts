import { readFileSync } from 'node:fs';
import path from 'node:path';

import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  BAArmorType,
  BAManipulator,
  BAWeightClass,
} from '@/types/unit/BattleArmorInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
  ManipulatorType,
  type IBattleArmor,
} from '@/types/unit/PersonnelInterfaces';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import {
  calculateBADefensiveBV,
  calculateBAOffensiveBV,
  calculateBattleArmorBV,
} from '../battleArmorBV';
import {
  buildBattleArmorBVInput,
  calculateBattleArmorBVFromState,
  calculateBattleArmorBVFromUnit,
} from '../battleArmorBVAdapter';

function loadCatalogBA(file: string) {
  return UnitContract.parse(
    JSON.parse(
      readFileSync(
        path.join(process.cwd(), 'public/data/units/battlearmor', file),
        'utf8',
      ),
    ),
  );
}

function makeSavedBA(
  editorOverrides: Record<string, unknown> = {},
  sourceFile?: string,
) {
  const baseState = sourceFile
    ? mapBattleArmorDefinitionToState(loadCatalogBA(sourceFile))
    : createDefaultBattleArmorState({
        chassis: 'Guard Test BA',
        model: 'Sqd4',
        squadSize: 4,
      });
  const saved = serializeCustomSmallUnitState(baseState, {
    id: 'saved-ba-guard-test',
    chassis: baseState.chassis,
    variant: baseState.model || 'Custom',
    era: Era.CLAN_INVASION,
  });
  return {
    ...saved,
    smallUnitEditor: {
      ...saved.smallUnitEditor,
      ...editorOverrides,
    },
  };
}

function makeDomainBA(overrides: Record<string, unknown> = {}): IBattleArmor {
  return {
    unitType: UnitType.BATTLE_ARMOR,
    baWeightClass: BattleArmorWeightClass.PA_L,
    chassisType: BattleArmorChassisType.BIPED,
    motionType: SquadMotionType.FOOT,
    techBase: 'INNER_SPHERE',
    squadSize: 4,
    movement: { groundMP: 1, jumpMP: 0, umuMP: 0 },
    jumpMP: 0,
    umuMP: 0,
    armorPerTrooper: 0,
    armorType: 28,
    leftManipulator: ManipulatorType.NONE,
    rightManipulator: ManipulatorType.NONE,
    equipment: [],
    ...overrides,
  } as unknown as IBattleArmor;
}

describe('BattleArmor construction BV input guards', () => {
  describe('valid baseline, explicit zero armor, and legacy sparse shapes', () => {
    it('accepts canonical zero-armor Ailette Exoskeleton through calculateUnitBV and saved boundary', () => {
      const ailette = loadCatalogBA(
        'Ailette Zero-G Engineering Exoskeleton (Sqd4).json',
      );
      const catalogBV = calculateUnitBV(ailette);
      expect(catalogBV).toBe(6);

      const savedAilette = makeSavedBA(
        {},
        'Ailette Zero-G Engineering Exoskeleton (Sqd4).json',
      );
      expect(calculateUnitBV(savedAilette)).toBe(catalogBV);
    });

    it('accepts explicit zero armor, zero ground/jump/umu MP, and sparse optional fields', () => {
      const sparseDomain = {
        unitType: UnitType.BATTLE_ARMOR,
        baWeightClass: BattleArmorWeightClass.PA_L,
        chassisType: BattleArmorChassisType.BIPED,
        motionType: SquadMotionType.FOOT,
        techBase: 'INNER_SPHERE',
        squadSize: 1,
        movement: { groundMP: 0 },
        armorPerTrooper: 0,
        armorType: 28,
        leftManipulator: ManipulatorType.NONE,
        rightManipulator: ManipulatorType.NONE,
      };
      // (1 + 0 * 2.5) * 1.1 * 1.0 = 1.1 -> rounds to 1
      expect(calculateUnitBV(sparseDomain)).toBe(1);
    });

    it('does not apply speculative upper thresholds on squadSize', () => {
      const largeSquad = makeDomainBA({ squadSize: 10, armorPerTrooper: 5 });
      expect(calculateUnitBV(largeSquad)).toBeGreaterThan(0);
    });
  });

  describe('empty BattleArmor squads fail closed (no silent clamp to 1)', () => {
    it('rejects domain BattleArmor with squadSize 0 via calculateUnitBV and calculateBattleValueForUnit', () => {
      const empty = makeDomainBA({ squadSize: 0 });
      expect(() => calculateUnitBV(empty)).toThrow(/squadSize/i);
      expect(() => calculateBattleValueForUnit(empty)).toThrow(/squadSize/i);
      expect(() => calculateBattleArmorBVFromUnit(empty)).toThrow(/squadSize/i);
    });

    it('rejects real saved BattleArmor design with smallUnitEditor.squadSize = 0 via calculateUnitBV', () => {
      const savedEmpty = makeSavedBA({ squadSize: 0 });
      expect(() => calculateUnitBV(savedEmpty)).toThrow(/squadSize/i);
    });

    it('rejects BattleArmorState with squadSize = 0 via calculateBattleArmorBVFromState and buildBattleArmorBVInput', () => {
      const state = {
        ...createDefaultBattleArmorState(),
        squadSize: 0,
      };
      expect(() => calculateBattleArmorBVFromState(state)).toThrow(
        /squadSize/i,
      );
      expect(() => buildBattleArmorBVInput(state)).toThrow(/squadSize/i);
    });
  });

  describe('missing, negative, nonfinite, and fractional required counts fail closed', () => {
    it.each([
      ['missing squadSize', { squadSize: undefined }, /squadSize/i],
      ['null squadSize', { squadSize: null }, /squadSize/i],
      ['negative squadSize', { squadSize: -2 }, /squadSize/i],
      ['NaN squadSize', { squadSize: Number.NaN }, /squadSize/i],
      [
        'Infinity squadSize',
        { squadSize: Number.POSITIVE_INFINITY },
        /squadSize/i,
      ],
      ['fractional squadSize', { squadSize: 2.5 }, /squadSize/i],
      [
        'missing armorPerTrooper',
        { armorPerTrooper: undefined },
        /armorPerTrooper/i,
      ],
      ['negative armorPerTrooper', { armorPerTrooper: -1 }, /armorPerTrooper/i],
      [
        'NaN armorPerTrooper',
        { armorPerTrooper: Number.NaN },
        /armorPerTrooper/i,
      ],
      [
        'fractional armorPerTrooper',
        { armorPerTrooper: 3.5 },
        /armorPerTrooper/i,
      ],
      ['missing movement/groundMP', { movement: undefined }, /groundMP/i],
      [
        'negative groundMP',
        { movement: { groundMP: -1, jumpMP: 0, umuMP: 0 } },
        /groundMP/i,
      ],
      [
        'NaN groundMP',
        { movement: { groundMP: Number.NaN, jumpMP: 0, umuMP: 0 } },
        /groundMP/i,
      ],
      [
        'fractional groundMP',
        { movement: { groundMP: 1.5, jumpMP: 0, umuMP: 0 } },
        /groundMP/i,
      ],
      ['negative jumpMP', { jumpMP: -1 }, /jumpMP/i],
      ['fractional jumpMP', { jumpMP: 1.5 }, /jumpMP/i],
      ['NaN jumpMP', { jumpMP: Number.NaN }, /jumpMP/i],
      ['null jumpMP', { jumpMP: null }, /jumpMP/i],
      ['negative umuMP', { umuMP: -1 }, /umuMP/i],
      ['fractional umuMP', { umuMP: 0.5 }, /umuMP/i],
      ['Infinity umuMP', { umuMP: Number.POSITIVE_INFINITY }, /umuMP/i],
      ['null umuMP', { umuMP: null }, /umuMP/i],
    ])(
      'rejects domain BattleArmor with %s via calculateUnitBV',
      (_label, overrides, pattern) => {
        const unit = makeDomainBA(overrides);
        expect(() => calculateUnitBV(unit)).toThrow(pattern);
      },
    );

    it.each([
      ['negative squadSize', { squadSize: -1 }, /squadSize/i],
      ['fractional squadSize', { squadSize: 4.5 }, /squadSize/i],
      ['negative armorPerTrooper', { armorPerTrooper: -2 }, /armorPerTrooper/i],
      [
        'fractional armorPerTrooper',
        { armorPerTrooper: 2.5 },
        /armorPerTrooper/i,
      ],
      ['negative groundMP', { groundMP: -1 }, /groundMP/i],
      ['fractional groundMP', { groundMP: 1.25 }, /groundMP/i],
      ['negative jumpMP', { jumpMP: -1 }, /jumpMP/i],
      ['fractional jumpMP', { jumpMP: 2.5 }, /jumpMP/i],
      ['negative umuMP', { umuMP: -1 }, /umuMP/i],
      ['fractional umuMP', { umuMP: 0.5 }, /umuMP/i],
    ])(
      'rejects real saved BattleArmor design with %s via calculateUnitBV',
      (_label, editorOverrides, pattern) => {
        const saved = makeSavedBA(editorOverrides);
        expect(() => calculateUnitBV(saved)).toThrow(pattern);
      },
    );
  });

  describe('partial estimators and direct low-level formula compatibility remain unchanged', () => {
    it('keeps calculateBADefensiveBV and calculateBAOffensiveBV working as per-trooper partial estimates', () => {
      const raw = {
        weightClass: BAWeightClass.MEDIUM,
        squadSize: 0,
        groundMP: 1,
        jumpMP: 3,
        umuMP: 0,
        armorPointsPerTrooper: 0,
        armorType: BAArmorType.STANDARD,
        manipulators: { left: BAManipulator.NONE, right: BAManipulator.NONE },
        weapons: [],
      };
      expect(calculateBADefensiveBV(raw).total).toBeCloseTo(1.3, 10);
      expect(calculateBAOffensiveBV(raw).total).toBe(0);
      expect(calculateBattleArmorBV(raw).squadSize).toBe(1);
    });
  });
});
