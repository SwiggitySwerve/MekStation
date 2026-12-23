/**
 * Phase 1.2.3a: the BV input drops a source-only armor or structure marker
 * once the live type of its kind changes, and keeps every other source cell.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { buildDuplicateUnitState } from '@/stores/unit/duplicateUnitState';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { Era } from '@/types/temporal/Era';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { serializePortableUnitDocument } from '@/utils/serialization/portableUnitDocument';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  isSourceMarkerRemoved,
  projectEditableMech,
} from '../editableMechProjection';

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

const load = (file: string) =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(
      JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
          'utf8',
        ),
      ),
    ),
    true,
  );

const bvInput = (state: UnitState) =>
  buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      Math.floor(state.engineRating / state.tonnage),
      state.id,
    ),
  );

/** "<grid key>:<slot>" of every BV-input cell spelled `token`. */
const cellsOf = (state: UnitState, token: string) =>
  Object.entries(bvInput(state).criticalSlots ?? {})
    .flatMap(([key, row]) =>
      row.flatMap((cell, slot) => (cell === token ? [`${key}:${slot}`] : [])),
    )
    .sort();

const RYOKEN = '6-dark-age/standard/Ryoken III-XP B';
const ARMOR_MARKER = 'Clan Ferro-Lamellor';
const STRUCTURE_MARKER = 'Clan Endo Steel';
const TSM = 'Triple Strength Myomer';

// mm-data 50f7efef0 XTRs/RISC/*.mtf, lines 38, 43, 42 and 39 respectively.
// MegaMek 48fcb2f64 MekBVCalculator.java:456-497 and reference-full.jsonl.gz.
describe('a source heat sink kit in a renamed library design', () => {
  it('retains an explicit kit through a portable edit without relying on a unit name', () => {
    const original = load(RYOKEN);
    const regular = serializeCustomUnitState(original, {
      id: 'unrelated-source',
      chassis: 'New chassis',
      variant: 'Plain',
      era: Era.DARK_AGE,
    });
    expect(regular).not.toHaveProperty('riscHeatSinkOverrideKit');
    const state = new UnitLoaderService().mapToUnitState(
      parseUnit({ ...regular, riscHeatSinkOverrideKit: true }),
      false,
    );
    expect(bvInput(state).riscHeatSinkOverrideKit).toBe(true);
    const saved = serializeCustomUnitState(state, {
      id: 'unique-copy',
      chassis: 'Renamed',
      variant: 'Kit',
      era: Era.DARK_AGE,
    });
    expect(saved.riscHeatSinkOverrideKit).toBe(true);
    const before = calculateUnitBV(regular, regular.id);
    const after = calculateUnitBV(saved, saved.id);
    expect(after.breakdown?.summaryModifier).toBeCloseTo(
      (before.breakdown?.summaryModifier ?? 0) * 1.01,
      8,
    );
  });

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

// mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985, Aquagladius AQS-5 MAM.mtf:46-57.
// MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, EquipmentType.java:89,
// BVCalculator.java:359-420,461-462,1489-1498. Hardened includes rear points.
describe('patchwork armor in the editor and after a library save', () => {
  const open = () => load('6-dark-age/standard/Aquagladius AQS-5 MAM');
  const reopen = (state: UnitState) => {
    const saved = serializeCustomUnitState(state, {
      id: state.id,
      chassis: state.chassis,
      variant: state.model,
      era: Era.DARK_AGE,
    });
    return new UnitLoaderService().mapToUnitState(
      parseUnit(JSON.parse(JSON.stringify(saved))),
      false,
    );
  };
  it('prices 96 hardened and 48 standard points on both loads', () => {
    const initial = open();
    for (const state of [initial, reopen(initial)]) {
      const input = bvInput(state);
      const { bv, breakdown } = calculateUnitBV(input, input.id);
      expect(breakdown?.armorBV).toBe(600);
      // Pinned reference-full.jsonl.gz, Aquagladius AQS-5 MAM battleValue.
      expect(breakdown?.offensiveBV).toBe(1043.28);
      expect(breakdown?.defensiveFactor).toBe(1.4);
      expect(bv).toBe(1946);
    }
  });

  // Same pin, TestEntity.java:588-615 and ArmorType.java:947-948.
  // Round once across sections. 96/8 + 48/16 = 15, then 97/8 + 47/16 = 15.0625.
  it('weighs patchwork sections before rounding to a half ton', () => {
    const state = open();
    expect(state.armorTonnage).toBe(15);
    expect(reopen(state).armorTonnage).toBe(15);
    const edited = {
      ...state,
      armorAllocation: {
        ...state.armorAllocation,
        centerTorsoRear: 5,
        [MechLocation.LEFT_LEG]: 23,
      },
    };
    expect(reopen(edited).armorTonnage).toBe(15.5);
  });

  it('prices a point moved from a standard leg to a hardened rear torso at its new location', () => {
    const state = open();
    const edited = {
      ...state,
      armorAllocation: {
        ...state.armorAllocation,
        centerTorsoRear: 5,
        [MechLocation.LEFT_LEG]: 23,
      },
    };
    for (const next of [edited, reopen(edited)]) {
      const input = bvInput(next);
      expect(calculateUnitBV(input, input.id).breakdown?.armorBV).toBe(602.5);
    }
  });

  it('retires the source map on replacement with uniform armor', () => {
    const edited = { ...open(), armorType: ArmorTypeEnum.REACTIVE };
    for (const next of [edited, reopen(edited)]) {
      const input = bvInput(next);
      expect(input.armor.typeByLocation).toBeUndefined();
      expect(calculateUnitBV(input, input.id).breakdown?.armorBV).toBe(540);
    }
  });
});

describe('isSourceMarkerRemoved', () => {
  const types = {
    armorType: ArmorTypeEnum.FERRO_LAMELLOR,
    internalStructureType: InternalStructureType.ENDO_STEEL_CLAN,
  } as Parameters<typeof isSourceMarkerRemoved>[1];

  it.each([
    [
      'armor-marker',
      ArmorTypeEnum.FERRO_LAMELLOR,
      InternalStructureType.STANDARD,
      false,
    ],
    [
      'armor-marker',
      ArmorTypeEnum.STANDARD,
      InternalStructureType.ENDO_STEEL_CLAN,
      true,
    ],
    [
      'structure-marker',
      ArmorTypeEnum.STANDARD,
      InternalStructureType.ENDO_STEEL_CLAN,
      false,
    ],
    [
      'structure-marker',
      ArmorTypeEnum.FERRO_LAMELLOR,
      InternalStructureType.STANDARD,
      true,
    ],
    ['mobility', ArmorTypeEnum.STANDARD, InternalStructureType.STANDARD, false],
    [
      'unclassified',
      ArmorTypeEnum.STANDARD,
      InternalStructureType.STANDARD,
      false,
    ],
  ] as const)(
    '%s with armor %s and structure %s: %s',
    (kind, armor, structure, removed) => {
      expect(isSourceMarkerRemoved({ kind }, types, armor, structure)).toBe(
        removed,
      );
    },
  );
});

describe('the BV input after armor and structure edits', () => {
  it('keeps every source-only cell of the unedited Ryoken', () => {
    const state = load(RYOKEN);
    expect(state.bvContext?.sourceOnlySlots?.length).toBeGreaterThan(0);
    expect(cellsOf(state, ARMOR_MARKER)).toHaveLength(12);
    expect(cellsOf(state, STRUCTURE_MARKER)).toHaveLength(7);
    expect(cellsOf(state, TSM)).toHaveLength(6);
  });

  it('drops only the armor markers after an armor type change', () => {
    const state = load(RYOKEN);
    const edited = { ...state, armorType: ArmorTypeEnum.STANDARD };
    expect(cellsOf(edited, ARMOR_MARKER)).toEqual([]);
    expect(cellsOf(edited, STRUCTURE_MARKER)).toEqual(
      cellsOf(state, STRUCTURE_MARKER),
    );
    expect(cellsOf(edited, TSM)).toEqual(cellsOf(state, TSM));
    expect(cellsOf(edited, 'Supercharger (OMNIPOD)')).toHaveLength(1);
  });

  it('drops only the structure markers after a structure type change', () => {
    const state = load(RYOKEN);
    const edited = {
      ...state,
      internalStructureType: InternalStructureType.STANDARD,
    };
    expect(cellsOf(edited, STRUCTURE_MARKER)).toEqual([]);
    expect(cellsOf(edited, ARMOR_MARKER)).toEqual(cellsOf(state, ARMOR_MARKER));
  });

  it('restores the markers when the type returns to its baseline', () => {
    const state = load(RYOKEN);
    const back = { ...state, armorType: state.armorType };
    expect(cellsOf(back, ARMOR_MARKER)).toEqual(cellsOf(state, ARMOR_MARKER));
  });

  it('scores an armor edit the same as the source without its markers', () => {
    const state = load(RYOKEN);
    const edited = { ...state, armorType: ArmorTypeEnum.STANDARD };
    const markerFree = {
      ...edited,
      bvContext: state.bvContext && {
        ...state.bvContext,
        source: {
          ...state.bvContext.source,
          criticalSlots: Object.fromEntries(
            Object.entries(state.bvContext.source.criticalSlots ?? {}).map(
              ([key, row]) => [
                key,
                row.map((cell) => (cell === ARMOR_MARKER ? null : cell)),
              ],
            ),
          ),
        },
      },
    };
    const score = (unit: UnitState) => {
      const input = bvInput(unit);
      return calculateUnitBV(input, input.id).bv;
    };
    expect(score(edited)).toBe(score(markerFree));
  });
});
