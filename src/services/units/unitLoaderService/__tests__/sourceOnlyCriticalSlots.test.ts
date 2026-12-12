/**
 * Phase 1.2.3a (preserve-design-and-campaign-unit-identity), loader side: the
 * cells the editor cannot manipulate but a save can write back unchanged move
 * from the loss diagnostics to bvContext.sourceOnlySlots, independently of unrelated losses.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';

import type { IRawSerializedUnit } from '../types';

import { mapTechBase, mapTechBaseMode } from '../componentMappers';
import { mapEquipmentWithDiagnostics } from '../equipmentMapping';
import { normalizeUnitConfiguration } from '../normalizeUnitConfiguration';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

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

const ROOT = join(process.cwd(), 'public/data/units/battlemechs');
const TSM_TOKEN = 'Triple Strength Myomer';
type Grid = Record<string, (string | null)[]>;

const catalog = (file: string): IRawSerializedUnit =>
  JSON.parse(readFileSync(join(ROOT, `${file}.json`), 'utf8'));

/** A copy of `file` with grid cells replaced (catalog location keys). */
function withCells(
  file: string,
  cells: readonly (readonly [
    key: string,
    slot: number,
    token: string | null,
  ])[],
): IRawSerializedUnit {
  const source = catalog(file);
  const grid: Grid = Object.fromEntries(
    Object.entries(source.criticalSlots as Grid).map(([key, row]) => [
      key,
      [...row],
    ]),
  );
  for (const [key, slot, token] of cells) {
    const row = (grid[key] ??= []);
    while (row.length <= slot) row.push(null);
    row[slot] = token;
  }
  return { ...source, criticalSlots: grid };
}

const loader = new UnitLoaderService();
const open = (source: IRawSerializedUnit) =>
  loader.mapToUnitState(parseUnit(source), true);

/** The loader's legacy full residual for the same source. */
function fullDiagnostics(source: IRawSerializedUnit) {
  const raw = parseUnit(source);
  return mapEquipmentWithDiagnostics(
    raw.equipment,
    mapTechBase(raw.techBase),
    mapTechBaseMode(raw.techBase),
    raw.criticalSlots,
    raw.tonnage,
    raw.isOmni === true,
    normalizeUnitConfiguration(raw, []),
  );
}

const key = ({ location, slot }: IUnrecoveredCriticalSlot) =>
  `${location}:${slot}`;
const keys = (cells: readonly IUnrecoveredCriticalSlot[] | undefined) =>
  (cells ?? []).map(key).sort();
const textAt = (
  cells: readonly IUnrecoveredCriticalSlot[] | undefined,
  text: string,
) => keys((cells ?? []).filter((cell) => cell.text === text));

const DAEDALUS = '4-clan-invasion/standard/Daedalus DAD-4A';
const RYOKEN = '6-dark-age/standard/Ryoken III-XP B';
const SCARECROW = '6-dark-age/standard/Scarecrow UCU-F4';
const LOCUST = '3-succession-wars/advanced/Locust LCT-1L';
const CELERITY = '6-dark-age/standard/Celerity CLR-03-O';
const L = MechLocation;

describe('Triple Strength Myomer beside a Supercharger', () => {
  it('keeps the Daedalus TSM, Supercharger and Endo Steel cells as source-only', () => {
    const source = catalog(DAEDALUS);
    const full = fullDiagnostics(source);
    const state = open(source);
    const sourceOnly = state.bvContext?.sourceOnlySlots;

    expect(state.enhancement).toBeNull();
    expect(state.unrecoveredCriticalSlots).toEqual([]);
    expect(textAt(sourceOnly, TSM_TOKEN)).toEqual(
      [
        `${L.LEFT_ARM}:11`,
        `${L.RIGHT_ARM}:11`,
        `${L.LEFT_LEG}:4`,
        `${L.LEFT_LEG}:5`,
        `${L.RIGHT_LEG}:4`,
        `${L.RIGHT_LEG}:5`,
      ].sort(),
    );
    expect(sourceOnly).toContainEqual({
      text: 'Supercharger',
      location: L.CENTER_TORSO,
      slot: 10,
      kind: 'mobility',
    });
    expect(sourceOnly).toContainEqual({
      text: 'IS Endo Steel',
      location: L.LEFT_ARM,
      slot: 4,
      kind: 'structure-marker',
    });
    // Captured from the existing final residual, not a second scan.
    expect(sourceOnly).toEqual(full.sourceOnlyCriticalSlots);
    expect(
      sourceOnly?.map(({ text, location, slot }) => ({ text, location, slot })),
    ).toEqual(full.unrecoveredCriticalSlots);
  });

  it('keeps an OmniPod Supercharger and Ferro-Lamellor markers opaque on the Ryoken', () => {
    const state = open(catalog(RYOKEN));
    const sourceOnly = state.bvContext?.sourceOnlySlots ?? [];
    expect(state.unrecoveredCriticalSlots).toEqual([]);
    expect(textAt(sourceOnly, TSM_TOKEN)).toHaveLength(6);
    expect(sourceOnly).toContainEqual({
      text: 'Supercharger (OMNIPOD)',
      location: L.LEFT_TORSO,
      slot: 11,
      kind: 'mobility',
    });
    expect(
      new Set(
        sourceOnly
          .filter((cell) => cell.kind.endsWith('-marker'))
          .map((cell) => `${cell.kind} ${cell.text}`),
      ),
    ).toEqual(
      new Set([
        'armor-marker Clan Ferro-Lamellor',
        'structure-marker Clan Endo Steel',
      ]),
    );
  });

  it('keeps an incomplete Daedalus system out of the read-only grid', () => {
    const source = withCells(DAEDALUS, [['LEFT_LEG', 5, null]]);
    const state = open(source);
    expect(textAt(state.unrecoveredCriticalSlots, TSM_TOKEN)).toHaveLength(5);
    expect(
      textAt(state.bvContext?.sourceOnlySlots, 'IS Endo Steel').length,
    ).toBeGreaterThan(0);
    expect(textAt(state.unrecoveredCriticalSlots, 'Supercharger')).toEqual([
      `${L.CENTER_TORSO}:10`,
    ]);
  });

  it('leaves a conflicting system in the loss list', () => {
    const source = {
      ...catalog(DAEDALUS),
      movement: {
        ...catalog(DAEDALUS).movement,
        enhancements: ['Supercharger'],
      },
    } as IRawSerializedUnit;
    const state = open(source);
    expect(textAt(state.bvContext?.sourceOnlySlots, TSM_TOKEN)).toHaveLength(0);
    expect(textAt(state.unrecoveredCriticalSlots, TSM_TOKEN)).toHaveLength(6);
  });
});

describe('guarded Triple Strength Myomer variants stay in the loss diagnostics', () => {
  const unknown = 'not-a-known-item';
  it.each([
    ['an incomplete system', [['RIGHT_TORSO', 2, null]]],
    ['a surplus cell', [['LEFT_ARM', 4, TSM_TOKEN]]],
    ['MASC beside the system', [['LEFT_ARM', 4, 'ISMASC']]],
    ['a rear-marked system cell', [['RIGHT_TORSO', 2, `${TSM_TOKEN} (R)`]]],
  ] as const)('%s', (_name, cells) => {
    const source = withCells(LOCUST, [...cells, ['RIGHT_ARM', 5, unknown]]);
    const state = open(source);
    expect(textAt(state.unrecoveredCriticalSlots, TSM_TOKEN)).toEqual(
      textAt(fullDiagnostics(source).unrecoveredCriticalSlots, TSM_TOKEN),
    );
    expect(textAt(state.unrecoveredCriticalSlots, unknown)).toEqual([]);
    expect(textAt(state.bvContext?.sourceOnlySlots, unknown)).toEqual([
      `${L.RIGHT_ARM}:5`,
    ]);
  });

  it('a conflicting movement summary', () => {
    const base = catalog(LOCUST);
    const state = open({
      ...base,
      movement: { ...base.movement, enhancements: ['MASC'] },
    } as IRawSerializedUnit);
    expect(state.enhancement).toBe(MovementEnhancementType.MASC);
    expect(textAt(state.bvContext?.sourceOnlySlots, TSM_TOKEN)).toHaveLength(0);
    expect(textAt(state.unrecoveredCriticalSlots, TSM_TOKEN)).toHaveLength(6);
  });

  it('keeps a lone crit-only MASC on the Celerity', () => {
    const state = open(catalog(CELERITY));
    expect(state.unrecoveredCriticalSlots).toEqual([]);
    expect(textAt(state.bvContext?.sourceOnlySlots, 'ISMASC')).toEqual([
      `${L.LEFT_TORSO}:9`,
    ]);
  });
});

describe('per-cell admission', () => {
  const unknown = 'not-a-known-item';

  it('keeps an unknown token in a free slot as an opaque source-only cell', () => {
    const state = open(withCells(LOCUST, [['RIGHT_ARM', 5, unknown]]));
    expect(state.unrecoveredCriticalSlots).toEqual([]);
    expect(state.bvContext?.sourceOnlySlots).toEqual([
      {
        text: unknown,
        location: L.RIGHT_ARM,
        slot: 5,
        kind: 'unclassified',
      },
    ]);
    // The recognised system is untouched.
    expect(state.enhancement).toBe(MovementEnhancementType.TSM);
  });

  it.each([
    ['a fixed actuator slot', [['LEFT_LEG', 0, unknown]], `${L.LEFT_LEG}:0`],
    [
      'a slot past the location',
      [['RIGHT_ARM', 12, unknown]],
      `${L.RIGHT_ARM}:12`,
    ],
    [
      'a location outside the configuration',
      [['FRONT_LEFT_LEG', 4, unknown]],
      `${L.FRONT_LEFT_LEG}:4`,
    ],
  ] as const)(
    'reports a token in %s and keeps the free one',
    (_name, cells, at) => {
      const source = withCells(LOCUST, [...cells, ['RIGHT_ARM', 5, unknown]]);
      const state = open(source);
      expect(textAt(state.bvContext?.sourceOnlySlots, unknown)).toEqual([
        `${L.RIGHT_ARM}:5`,
      ]);
      expect(textAt(state.unrecoveredCriticalSlots, unknown)).toEqual([at]);
    },
  );

  it('keeps exact markers source-only and a decorated marker lost', () => {
    const exact = open(catalog(SCARECROW));
    expect(exact.unrecoveredCriticalSlots).toEqual([]);
    expect(
      textAt(exact.bvContext?.sourceOnlySlots, 'IS Endo-Composite'),
    ).toHaveLength(7);

    const decorated = open(
      withCells(SCARECROW, [['LEFT_ARM', 9, 'IS Endo-Composite (R)']]),
    );
    expect(decorated.bvContext?.sourceOnlySlots).toHaveLength(15);
    expect(
      textAt(decorated.unrecoveredCriticalSlots, 'IS Endo-Composite (R)'),
    ).toEqual([`${L.LEFT_ARM}:9`]);
    expect(decorated.unrecoveredCriticalSlots).toHaveLength(1);
  });

  it('gives a direct call without systems the legacy residual and no source-only cells', () => {
    const raw = parseUnit(withCells(LOCUST, [['RIGHT_ARM', 5, unknown]]));
    const result = mapEquipmentWithDiagnostics(
      raw.equipment,
      mapTechBase(raw.techBase),
      mapTechBaseMode(raw.techBase),
      raw.criticalSlots,
      raw.tonnage,
    );
    expect(result.sourceOnlyCriticalSlots).toEqual([]);
    expect(keys(result.unrecoveredCriticalSlots)).toContain(`${L.RIGHT_ARM}:5`);
  });
});
