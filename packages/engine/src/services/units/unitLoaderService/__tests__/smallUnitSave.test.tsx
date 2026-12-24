import fs from 'fs';

import {
  exportBattleArmor,
  exportProtoMech,
} from '@/services/conversion/BlkExportServiceCore.exporters';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { createBattleArmorHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import { createProtoMechHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { UnitContract } from '@/types/contracts';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { createDefaultProtoMechState } from '@/unit-editor/protoMechState';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { isDefinitionForFamily } from '../definitionTypes';
import { loadUnitDefinition } from '../loadUnitDefinition';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '../smallUnitDefinitionMapper';
import {
  families,
  type SmallState,
  semantic,
  identity,
  rows,
} from './smallUnitSave.test-helpers';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  },
}));
function inspected(state: SmallState) {
  const exported =
    state.unitType === UnitType.PROTOMECH
      ? exportProtoMech(state)
      : exportBattleArmor(state);
  if (!exported.success || !exported.content)
    throw new Error(JSON.stringify(exported));
  const document = new BlkParserService().parse(exported.content);
  if (!document.success) throw new Error(JSON.stringify(document.error));
  if (state.unitType === UnitType.PROTOMECH) {
    const handler = createProtoMechHandler();
    const result = handler.parse(document.data.document);
    if (!result.success) throw new Error(JSON.stringify(result.error));
    const unit = {
      ...result.data.unit,
      engineRating: state.engineRating,
      armorType: state.armorType,
    };
    return {
      bv: calculateBattleValueForUnit(unit),
      validity: handler.validate(unit),
    };
  }
  const handler = createBattleArmorHandler();
  const result = handler.parse(document.data.document);
  if (!result.success) throw new Error(JSON.stringify(result.error));
  // The legacy BLK exporter omits mount locations and native armor tech. Feed
  // those retained facts into the current handler rules rather than losing them.
  const source = state.librarySource;
  const unit = {
    ...result.data.unit,
    equipment: state.equipment,
    armorType: state.armorType,
    sourceArmorTech:
      source && isDefinitionForFamily('battlearmor', source)
        ? source.armor?.sourceTechLevel
        : undefined,
    umuMP: state.umuMP,
    hasMechanicalJumpBoosters: state.hasMechanicalJumpBoosters,
  };
  return {
    bv: calculateBattleValueForUnit(unit),
    validity: handler.validate(unit),
  };
}

it('loads an actual family-less saved definition as a BattleMech', async () => {
  const definition = rows('battlemechs')[0].definition();
  expect(definition.family).toBeUndefined();
  jest
    .mocked(customUnitApiService.getById)
    .mockResolvedValue(JSON.parse(JSON.stringify(definition)));
  expect(
    await loadUnitDefinition('battlemechs', 'legacy-mech', 'custom'),
  ).toMatchObject({
    success: true,
    family: 'battlemechs',
    definition: { unitType: definition.unitType },
  });
});

it.each([createDefaultProtoMechState, createDefaultBattleArmorState])(
  'saves a newly created draft without inventing a catalog source',
  (create) => {
    const state = create();
    const saved = UnitContract.parse(
      JSON.parse(
        JSON.stringify(serializeCustomSmallUnitState(state, identity(state))),
      ),
    );
    const reopened =
      state.unitType === UnitType.PROTOMECH
        ? mapProtoMechDefinitionToState(saved)
        : mapBattleArmorDefinitionToState(saved);
    expect(semantic(reopened)).toEqual(semantic(state));
    expect(reopened.librarySource).toBeUndefined();
  },
);

it.each(families)(
  'round trips committed $family facts and provenance',
  ({ family, map }) => {
    const all = rows(family);
    const selected = process.env.UL25C_ALL
      ? all
      : all
          .filter((_, i) => i % Math.max(1, Math.floor(all.length / 8)) === 0)
          .slice(0, 8);
    const results = selected.map((row) => {
      try {
        const definition = row.definition();
        const original = map(definition);
        const saved = UnitContract.parse(
          JSON.parse(
            JSON.stringify(
              serializeCustomSmallUnitState(original, identity(original)),
            ),
          ),
        );
        expect(saved.family).toBe(family);
        const reopened = map(saved);
        expect(semantic(reopened)).toEqual(semantic(original));
        expect(reopened.librarySource).toEqual(definition);
        const before = inspected(original);
        const after = inspected(reopened);
        expect(after).toEqual(before);
        expect(after.bv?.breakdown.final).toBeGreaterThanOrEqual(0);
        return { id: row.id, result: 'pass', before, after };
      } catch (error) {
        return { id: row.id, result: 'fail', error: String(error) };
      }
    });
    if (process.env.UL25C_REPORT)
      fs.writeFileSync(
        `${process.env.UL25C_REPORT}/${family}.json`,
        JSON.stringify(results, null, 2),
      );
    expect(results.filter((row) => row.result === 'fail')).toEqual([]);
  },
);
