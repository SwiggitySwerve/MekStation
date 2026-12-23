/**
 * Special-frame limits through the customizer's path: the real loader, the
 * editor's validation projection and the unit validation orchestrator.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { initializeUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  initializeUnitValidationRules();
});

interface IStored {
  criticalSlots: Record<string, (string | null)[]>;
}

/** Load a catalog design, optionally with one leg's cells rewritten. */
function load(path: string, edit?: (stored: IStored) => void): UnitState {
  const stored = JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', path),
      'utf8',
    ),
  ) as IStored;
  edit?.(stored);
  return new UnitLoaderService().mapToUnitState(parseUnit(stored), true);
}

/** Messages of one rule for the design as the customizer would validate it. */
function messages(state: UnitState, ruleId: string): string[] {
  const result = validateUnit(
    projectMechValidation(state, {
      totalStructuralWeight: 0,
      equipmentRegistryReady: true,
      equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
    }),
  );
  return result.results
    .flatMap((rule) => rule.errors)
    .filter((error) => error.ruleId === ruleId)
    .map((error) => error.message);
}

const stinger = () =>
  load('2-star-league/experimental/Stinger LAM STG-A5.json');

describe('LandAirMech limits', () => {
  it('accepts a published LandAirMech', () => {
    expect(messages(stinger(), 'VAL-BM-014')).toEqual([]);
  });

  it.each<[string, Partial<UnitState>, string]>([
    [
      'weight',
      { tonnage: 60 },
      'A LandAirMech cannot be heavier than 55 tons.',
    ],
    [
      'engine',
      { engineType: EngineType.XL_IS },
      'A LandAirMech takes a standard or compact fusion engine only, not XL Engine (IS).',
    ],
    [
      'structure',
      { internalStructureType: InternalStructureType.ENDO_STEEL_IS },
      `A LandAirMech cannot use ${InternalStructureType.ENDO_STEEL_IS} structure.`,
    ],
    [
      'armor with critical slots',
      { armorType: ArmorTypeEnum.FERRO_FIBROUS_IS },
      `A LandAirMech cannot use ${ArmorTypeEnum.FERRO_FIBROUS_IS} armor.`,
    ],
    [
      'hardened armor',
      { armorType: ArmorTypeEnum.HARDENED },
      'A LandAirMech cannot use Hardened armor.',
    ],
  ])('refuses its %s', (_name, change, message) => {
    expect(messages({ ...stinger(), ...change }, 'VAL-BM-014')).toEqual([
      message,
    ]);
  });
});

describe('tracks and talons in every leg', () => {
  const quadVee = '6-dark-age/experimental/Arion Unknown.json';
  const tripod = "6-dark-age/experimental/'Scout Tripod' R-H3L-1X.json";

  it('accepts a QuadVee with tracks in all four legs', () => {
    expect(messages(load(quadVee), 'VAL-BM-015')).toEqual([]);
  });

  it('refuses a QuadVee with tracks missing from one leg', () => {
    const state = load(quadVee, (stored) => {
      stored.criticalSlots.REAR_LEFT_LEG![5] = null;
    });
    expect(messages(state, 'VAL-BM-015')).toEqual([
      'Tracks need 1 critical slot in each leg.',
    ]);
  });

  it.each([
    [['LEFT_LEG', 'RIGHT_LEG', 'CENTER_LEG'], []],
    [['LEFT_LEG', 'RIGHT_LEG'], ['Talons need 2 critical slots in each leg.']],
  ])('judges tripod talons in %j', (legs, expected) => {
    const state = load(tripod, (stored) => {
      for (const leg of legs) {
        stored.criticalSlots[leg]![4] = 'Talons';
        stored.criticalSlots[leg]![5] = 'Talons';
      }
    });
    expect(messages(state, 'VAL-BM-015')).toEqual(expected);
  });

  it.each([
    '5-civil-war/standard/Turkina U.json',
    '6-dark-age/standard/Sarath SRTH-1OB.json',
  ])('accepts the published talons of %s', (path) => {
    expect(messages(load(path), 'VAL-BM-015')).toEqual([]);
  });
});

describe('superheavy gyro', () => {
  // The published Orca has a standard cockpit: MegaMek accepts it.
  const orca = () => load('6-dark-age/standard/Orca OC-1X.json');

  it('accepts a superheavy with a superheavy gyro and a standard cockpit', () => {
    expect(messages(orca(), 'VAL-BM-016')).toEqual([]);
  });

  it('refuses a superheavy with a standard gyro', () => {
    expect(
      messages({ ...orca(), gyroType: GyroType.STANDARD }, 'VAL-BM-016'),
    ).toEqual(["A 'Mech over 100 tons needs a superheavy gyro."]);
  });

  it('refuses a superheavy gyro on a lighter design', () => {
    expect(
      messages({ ...stinger(), gyroType: GyroType.SUPERHEAVY }, 'VAL-BM-016'),
    ).toEqual(["Only a 'Mech over 100 tons can use a superheavy gyro."]);
  });
});
