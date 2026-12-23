import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  load,
  bvInput,
} from '@/services/construction/__tests__/editableMechProjection.sourceMarkers.test-helpers';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { buildDuplicateUnitState } from '@/stores/unit/duplicateUnitState';
import { Era } from '@/types/temporal/Era';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { serializePortableUnitDocument } from '@/utils/serialization/portableUnitDocument';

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
});

// mm-data 50f7efef0 XTRs/RISC/*.mtf, lines 38, 43, 42 and 39 respectively.
// MegaMek 48fcb2f64 MekBVCalculator.java:456-497 and reference-full.jsonl.gz.
describe('a source heat sink kit in a renamed library design', () => {
  it.each([
    ['BattleAxe BKX-RISC', 2415],
    ['Emperor EMP-6X', 3114],
    ['Mad Cat Mk IV PR RISC', 2876],
    ['Malice MAL-Y-SH-RISC', 3597],
  ] as const)('preserves %s through a new library ID', (name, expected) => {
    const initial = load('6-dark-age/standard/' + name);
    const original = bvInput(initial);
    const saved = serializeCustomUnitState(
      {
        ...initial,
        sourceDefinition: { source: 'canonical', id: original.id },
      },
      {
        id: 'library-copy',
        chassis: 'Renamed',
        variant: 'Copy',
        era: Era.DARK_AGE,
      },
    );
    const custom = {
      ...saved,
      sourceDefinition: { source: 'custom' as const, id: original.id },
    };
    const unlinked = { ...saved, sourceDefinition: undefined };
    const portable = JSON.parse(
      serializePortableUnitDocument(unlinked, {
        id: saved.id,
        family: 'battlemechs',
      }),
    );
    const loader = new UnitLoaderService();
    const reopened = bvInput(loader.mapToUnitState(parseUnit(portable), false));
    const duplicate = bvInput(
      buildDuplicateUnitState(initial, 'Independent copy'),
    );
    expect(reopened.id).toBe('library-copy');
    for (const design of [
      original,
      saved,
      custom,
      unlinked,
      duplicate,
      reopened,
    ]) {
      expect(design.riscHeatSinkOverrideKit).toBe(true);
      expect(calculateUnitBV(design, design.id).bv).toBe(expected);
    }
    // Neither a matching id nor a link to an early library copy proves a kit.
    const absent = { ...saved, riscHeatSinkOverrideKit: undefined };
    const disabled = { ...saved, riscHeatSinkOverrideKit: false };
    const control = calculateUnitBV(
      { ...absent, sourceDefinition: undefined },
      'plain',
    ).bv;
    expect(control).toBeLessThan(expected);
    expect(calculateUnitBV(absent, original.id).bv).toBe(control);
    expect(calculateUnitBV(disabled, original.id).bv).toBe(control);
    const disabledState = loader.mapToUnitState(parseUnit(disabled), false);
    expect(
      serializeCustomUnitState(disabledState, {
        id: saved.id,
        chassis: saved.chassis,
        variant: saved.model,
        era: Era.DARK_AGE,
      }),
    ).not.toHaveProperty('riscHeatSinkOverrideKit');
  });
});
