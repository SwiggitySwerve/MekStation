import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getCalculationService } from '@/services/construction/CalculationService';
import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { Era } from '@/types/temporal/Era';
import { mechBVTerms } from '@/utils/construction/mechBV/bvTrace';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { parseUnit } from '../unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '../unitLoaderService/unitLoader';
import { fixtures, load } from './UnitLoaderService.frankenBV.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function reopen(state: UnitState): UnitState {
  const saved = serializeCustomUnitState(state, {
    id: state.id,
    chassis: state.chassis,
    variant: state.model,
    era: Era.CIVIL_WAR,
  });
  return new UnitLoaderService().mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
}

function runtimeBV(state: UnitState) {
  const mech = projectEditableMech(buildEditableMechProjectionInput(state), 0);
  const input = buildEditableMechBVInput(mech);
  const result = calculateUnitBV(input, input.id);
  if (!result.breakdown) throw new Error('Expected runtime BV breakdown');
  // Java's structure term includes gyro. Use the trace owner to name that sum.
  return {
    structureBV: mechBVTerms(result.breakdown).structureBV,
    bv: result.bv,
    serviceBV: getCalculationService().calculateBattleValue(mech),
  };
}

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

describe.each(['loaded', 'saved and reopened'] as const)(
  '%s runtime BV',
  (stage) => {
    const atStage = (state: UnitState) =>
      stage === 'loaded' ? state : reopen(state);

    it.each(fixtures)('$file agrees with Java structure BV', (fixture) => {
      const state = atStage(load(fixture.file));
      expect(state.frankenStructure?.locationTonnage).toBeDefined();
      const result = runtimeBV(state);
      expect(result.structureBV).toBe(fixture.structureBV);
      // Reopened total parity is tracked in the weapon/save/chassis lanes.
      if (stage === 'loaded') {
        expect(result.bv).toBe(fixture.bv);
        expect(result.serviceBV).toBe(fixture.bv);
      }
    });

    it('keeps the ordinary Atlas control unchanged', () => {
      const state = atStage(load('2-star-league/standard/Atlas AS7-D.json'));
      expect(state.frankenStructure).toBeUndefined();
      expect(runtimeBV(state)).toEqual({
        structureBV: 278,
        bv: 1897,
        serviceBV: 1897,
      });
    });
  },
);

it('uses live donor metadata rather than falling back to the source context', () => {
  const state = load(fixtures[0].file);
  expect(state.bvContext?.source.structure?.locationTonnage).toBeDefined();
  expect(runtimeBV({ ...state, frankenStructure: undefined })).toEqual({
    structureBV: 178.5,
    bv: 1245,
    serviceBV: 1245,
  });
});
