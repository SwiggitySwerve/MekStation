/**
 * Row 2.2.35 (W2.2-savedocumentlosses): a catalog BattleMech saved without an
 * edit keeps its stored era, rules level, armor type and Patchwork armor types
 * (the GetPut lens law), through the save dialog's own writer.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentNameMapper } from '@/services/equipment/EquipmentNameMapper';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { findEra } from '@/services/units/EnumParserRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { getUnitLibraryFingerprint } from '@/stores/unit/unitEditSnapshot';
import {
  clearAllStores,
  createUnitFromFullState,
} from '@/stores/unitStoreRegistry';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { Era } from '@/types/temporal/Era';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';

import { serializeCustomLibraryState } from '../unitLibrarySave';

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
afterEach(() => clearAllStores());

const ATLAS = '3-succession-wars/advanced/Atlas AS7-K';
const AKUMA = '5-civil-war/standard/Akuma AKU-2XC';
const COPPER = '2-star-league/advanced/Copper CPK-19 SecurityMech';
const ZEUS = '4-clan-invasion/standard/Zeus-X ZEU-X';
// The last SUCCESSION_WARS year in Early Succession Wars, and the first in Late.
const ZEUS_6S = '3-succession-wars/standard/Zeus ZEU-6S';
const ORION = '3-succession-wars/standard/Orion ON1-VA';

function catalog(file: string): IRawSerializedUnit {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
      'utf8',
    ),
  );
}

function open(source: IRawSerializedUnit) {
  return createUnitFromFullState(
    new UnitLoaderService().mapToUnitState(parseUnit(source), true),
  );
}

type Saved = {
  era: string;
  rulesLevel: string;
  armor: { type: string; typeByLocation?: Record<string, number> };
};

function save(store: ReturnType<typeof open>): Saved {
  return JSON.parse(
    JSON.stringify(serializeCustomLibraryState(store.getState())),
  );
}

/** put(get(d1), d1): reopen a saved document and save it again unedited. */
function resave(saved: Saved): Saved {
  return save(open(saved as unknown as IRawSerializedUnit));
}

describe('an unedited save keeps the stored document', () => {
  it.each([
    // SUCCESSION_WARS is not an Era key: its year picks Early (to 2900) or
    // Late. Year 3049 alone is the Renaissance.
    [ATLAS, 'atlas-as7-k', 'SUCCESSION_WARS', Era.LATE_SUCCESSION_WARS],
    [ZEUS_6S, 'zeus-zeu-6s', 'SUCCESSION_WARS', Era.EARLY_SUCCESSION_WARS],
    [ORION, 'orion-on1-va', 'SUCCESSION_WARS', Era.LATE_SUCCESSION_WARS],
    // CIVIL_WAR is the catalog's era; year 3077 alone is the Jihad.
    [AKUMA, 'akuma-aku-2xc', 'CIVIL_WAR', Era.CIVIL_WAR],
  ])('keeps the stored era of %s', (file, id, stored, era) => {
    const source = catalog(file);
    expect([source.id, source.era]).toEqual([id, stored]);
    expect(findEra(stored, source.year)).toBe(era);
    const saved = save(open(source));
    expect(saved.era).toBe(era);
    expect(resave(saved).era).toBe(era);
  });

  it('reads only SUCCESSION_WARS by year', () => {
    expect(findEra('SUCCESSION_WARS', 2900)).toBe(Era.EARLY_SUCCESSION_WARS);
    expect(findEra('SUCCESSION_WARS', 2901)).toBe(Era.LATE_SUCCESSION_WARS);
    expect(findEra('SUCCESSION_WARS')).toBe(Era.LATE_SUCCESSION_WARS);
    expect(findEra('STAR_LEAGUE', 2850)).toBe(Era.STAR_LEAGUE);
    expect(findEra(Era.LATE_SUCCESSION_WARS, 2850)).toBe(
      Era.LATE_SUCCESSION_WARS,
    );
  });

  it('keeps the UNOFFICIAL rules level the editor shows as Standard', () => {
    const source = catalog(AKUMA);
    expect(source.rulesLevel).toBe('UNOFFICIAL');
    const store = open(source);
    expect(store.getState().rulesLevel).toBe(RulesLevel.STANDARD);
    const saved = save(store);
    expect(saved.rulesLevel).toBe('UNOFFICIAL');
    expect(resave(saved).rulesLevel).toBe('UNOFFICIAL');
  });

  it('keeps a native-only armor type the editor shows as Standard', () => {
    const source = catalog(COPPER);
    expect(source.armor?.type).toBe('HEAVY_INDUSTRIAL');
    const store = open(source);
    expect(store.getState().armorType).toBe(ArmorTypeEnum.STANDARD);
    const saved = save(store);
    expect(saved.armor.type).toBe('HEAVY_INDUSTRIAL');
    expect(resave(saved).armor.type).toBe('HEAVY_INDUSTRIAL');
  });

  it('keeps Patchwork and its per-location armor types', () => {
    const source = catalog(ZEUS);
    expect(source.armor?.type).toBe('PATCHWORK');
    expect(Object.keys(source.armor?.typeByLocation ?? {})).toHaveLength(8);
    const saved = save(open(source));
    expect(saved.armor.type).toBe('PATCHWORK');
    expect(saved.armor.typeByLocation).toEqual(source.armor?.typeByLocation);
    expect(resave(saved).armor).toMatchObject({
      type: 'PATCHWORK',
      typeByLocation: source.armor?.typeByLocation,
    });
  });

  it('fingerprints the library copy with the same era the save writes', () => {
    const store = open(catalog(AKUMA));
    expect(JSON.parse(getUnitLibraryFingerprint(store.getState())).era).toBe(
      Era.CIVIL_WAR,
    );
  });
});

describe('an edit writes the edited value', () => {
  it('recomputes the era from an edited year, and keeps it when the year returns', () => {
    const store = open(catalog(ATLAS));
    store.getState().setYear(3060);
    expect(save(store).era).toBe(Era.CLAN_INVASION);
    expect(JSON.parse(getUnitLibraryFingerprint(store.getState())).era).toBe(
      Era.CLAN_INVASION,
    );
    store.getState().setYear(3049);
    expect(save(store).era).toBe(Era.LATE_SUCCESSION_WARS);
  });

  it('keeps an Early Succession Wars era only while the year is unedited', () => {
    const store = open(catalog(ZEUS_6S));
    store.getState().setYear(2950);
    expect(save(store).era).toBe(Era.LATE_SUCCESSION_WARS);
    store.getState().setYear(2898);
    expect(save(store).era).toBe(Era.EARLY_SUCCESSION_WARS);
  });

  it('writes an edited rules level', () => {
    const store = open(catalog(AKUMA));
    store.getState().setRulesLevel(RulesLevel.ADVANCED);
    expect(save(store).rulesLevel).toBe('ADVANCED');
  });

  it('writes an edited armor type without the source Patchwork locations', () => {
    const store = open(catalog(ZEUS));
    store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    const saved = save(store);
    expect(saved.armor.type).toBe('FERRO_FIBROUS');
    expect(saved.armor).not.toHaveProperty('typeByLocation');
  });
});

describe('the saved detail page agrees with the compendium page', () => {
  // compendium/units/[id].tsx renders the catalog's era, rulesLevel and armor;
  // pages/units/[id].tsx renders the era column UnitRepository copies from the
  // saved document (UnitRepository.ts create), and its parsed data.
  it.each([
    ['era', AKUMA],
    ['era', ZEUS_6S],
    ['era', ORION],
    ['rulesLevel', AKUMA],
    ['armor.type', COPPER],
    ['armor.typeByLocation', ZEUS],
  ])('%s of a saved catalog unit', (field, file) => {
    const source = catalog(file);
    const saved = save(open(source));
    const read = (unit: object) =>
      field
        .split('.')
        .reduce<unknown>(
          (value, key) => (value as Record<string, unknown>)?.[key],
          unit,
        );
    if (field === 'era')
      expect(findEra(read(saved) as string, source.year)).toBe(
        findEra(read(source) as string, source.year),
      );
    else expect(read(saved)).toEqual(read(source));
  });
});

describe('an unedited save keeps installed movement equipment', () => {
  // Phase 0 audit (docs/audits/2026-12-12-mekstation-direction.md, Unedited
  // save): the Locust lists Triple Strength Myomer in critical slots only, and
  // a save lost all six cells. The Commando has no enhancement.
  const LOCUST = '3-succession-wars/advanced/Locust LCT-1L';
  const COMMANDO = '1-age-of-war/standard/Commando COM-2D';
  const TSM_TOKEN = 'Triple Strength Myomer';
  type Grid = Record<string, readonly (string | null)[]>;
  type State = ReturnType<ReturnType<typeof open>['getState']>;

  // Catalog grids key locations by enum name; the editor and saves by label.
  const label = (key: string) =>
    MechLocation[key as keyof typeof MechLocation] ?? key;

  /** "<location>:<slot>" for each grid cell spelled `token`. */
  const gridCells = (grid: Grid | undefined, token: string) =>
    Object.entries(grid ?? {})
      .flatMap(([key, cells]) =>
        cells.flatMap((cell, slot) =>
          cell === token ? [`${label(key)}:${slot}`] : [],
        ),
      )
      .sort();

  /** Every equipment id with each cell it occupies; an unplaced mount is "unplaced". */
  const installed = (state: State) =>
    state.equipment
      .flatMap((item) => {
        const cells = getSlotParts(item).flatMap(({ location, slots }) =>
          slots.map((slot) => `${label(location)}:${slot}`),
        );
        return (cells.length ? cells : ['unplaced']).map(
          (cell) => `${item.equipmentId} ${cell}`,
        );
      })
      .sort();

  const tsmId = () => getEquipmentNameMapper().mapName(TSM_TOKEN).equipmentId;

  /** The editor's view of one Triple Strength Myomer system. */
  const tsm = (state: State) => ({
    enhancement: state.enhancement,
    cells: installed(state)
      .filter((entry) => entry.startsWith(`${tsmId()} `))
      .map((entry) => entry.slice(`${tsmId()} `.length)),
    unrecovered: state.unrecoveredCriticalSlots ?? [],
  });
  const withoutTsm = (state: State) =>
    installed(state).filter((entry) => !entry.startsWith(`${tsmId()} `));

  /** Open, save unedited, clear every store, reopen the written document. */
  function roundTrip(source: IRawSerializedUnit) {
    const store = open(source);
    const opened = store.getState();
    const saved = save(store) as Saved & {
      criticalSlots?: Grid;
    };
    clearAllStores();
    const reopened = open(saved as unknown as IRawSerializedUnit).getState();
    return { opened, saved, reopened };
  }

  it('keeps the one Triple Strength Myomer system in its six Locust cells', () => {
    const source = catalog(LOCUST);
    const sourceCells = gridCells(source.criticalSlots as Grid, TSM_TOKEN);
    expect([source.id, source.era]).toEqual([
      'locust-lct-1l',
      'SUCCESSION_WARS',
    ]);
    expect(source.movement?.enhancements ?? []).toEqual([]);
    expect(sourceCells).toEqual([
      'Left Torso:0',
      'Left Torso:1',
      'Left Torso:2',
      'Right Torso:0',
      'Right Torso:1',
      'Right Torso:2',
    ]);

    const { opened, saved, reopened } = roundTrip(source);
    expect(findEra(saved.era, source.year)).toBe(
      findEra('SUCCESSION_WARS', source.year),
    );
    // The written document holds the six cells once, and the fresh reopen
    // reads them back as one installed system, with nothing left unrecovered.
    expect(gridCells(saved.criticalSlots, TSM_TOKEN)).toEqual(sourceCells);
    expect(tsm(reopened)).toEqual({
      enhancement: MovementEnhancementType.TSM,
      cells: sourceCells,
      unrecovered: [],
    });
    expect(withoutTsm(reopened)).toEqual(withoutTsm(opened));
  });

  it('rejects a repair that sets the enhancement but leaves the cells empty', () => {
    // A flag-only document through the same loader: the editor's own TSM
    // control without placed cells must not pass the check above.
    const source = catalog(LOCUST);
    const flagOnly = {
      ...source,
      movement: { ...source.movement, enhancements: ['TSM'] },
      criticalSlots: Object.fromEntries(
        Object.entries(source.criticalSlots as Grid).map(([key, cells]) => [
          key,
          cells.map((cell) => (cell === TSM_TOKEN ? null : cell)),
        ]),
      ),
    } as IRawSerializedUnit;
    const { reopened } = roundTrip(flagOnly);
    expect(tsm(reopened)).toEqual({
      enhancement: MovementEnhancementType.TSM,
      cells: [],
      unrecovered: [],
    });
  });

  it('keeps the Commando control without an enhancement or lost cells', () => {
    const source = catalog(COMMANDO);
    expect([source.id, source.era]).toEqual(['commando-com-2d', 'AGE_OF_WAR']);
    expect(gridCells(source.criticalSlots as Grid, TSM_TOKEN)).toEqual([]);

    const { opened, saved, reopened } = roundTrip(source);
    expect(findEra(saved.era, source.year)).toBe(
      findEra('AGE_OF_WAR', source.year),
    );
    expect(tsm(opened)).toEqual({
      enhancement: null,
      cells: [],
      unrecovered: [],
    });
    expect(tsm(reopened)).toEqual(tsm(opened));
    expect(installed(reopened)).toEqual(installed(opened));
    expect(installed(opened).length).toBeGreaterThan(0);
  });

  /** Each Triple Strength Myomer mount's fields except its loader-minted id. */
  const tsmMounts = (state: State) =>
    state.equipment
      .filter((item) => item.equipmentId === tsmId())
      .map(({ instanceId: _id, ...mount }) => mount);

  /** The Locust with grid cells replaced (catalog location keys). */
  function locustWith(
    cells: readonly [key: string, slot: number, token: string | null][],
    movement: Partial<NonNullable<IRawSerializedUnit['movement']>> = {},
  ): IRawSerializedUnit {
    const source = catalog(LOCUST);
    const grid = Object.fromEntries(
      Object.entries(source.criticalSlots as Grid).map(([key, row]) => [
        key,
        [...row],
      ]),
    );
    for (const [key, slot, token] of cells) grid[key][slot] = token;
    return {
      ...source,
      movement: { ...source.movement, ...movement },
      criticalSlots: grid,
    } as IRawSerializedUnit;
  }

  it('keeps one system through repeated unedited saves', () => {
    const source = catalog(LOCUST);
    const sourceCells = gridCells(source.criticalSlots as Grid, TSM_TOKEN);
    const { opened, saved, reopened } = roundTrip(source);
    const second = save(
      open(saved as unknown as IRawSerializedUnit),
    ) as Saved & {
      criticalSlots?: Grid;
    };
    clearAllStores();
    const third = open(second as unknown as IRawSerializedUnit).getState();

    expect(gridCells(second.criticalSlots, TSM_TOKEN)).toEqual(sourceCells);
    expect(tsmMounts(opened)).toHaveLength(sourceCells.length);
    for (const state of [reopened, third]) {
      expect(tsm(state)).toEqual(tsm(opened));
      expect(tsmMounts(state)).toEqual(tsmMounts(opened));
      expect(installed(state)).toEqual(installed(opened));
    }
  });

  it('leaves neither the system nor its cells after removal and a save', () => {
    const store = open(catalog(LOCUST));
    store.getState().setEnhancement(null);
    expect(tsm(store.getState()).cells).toEqual([]);
    const saved = save(store) as Saved & {
      criticalSlots?: Grid;
      movement?: { enhancements?: string[] };
    };
    expect(gridCells(saved.criticalSlots, TSM_TOKEN)).toEqual([]);
    expect(saved.movement?.enhancements).toEqual([]);

    clearAllStores();
    const reopened = open(saved as unknown as IRawSerializedUnit);
    expect(tsm(reopened.getState())).toEqual({
      enhancement: null,
      cells: [],
      unrecovered: [],
    });
    const again = save(reopened) as Saved & { criticalSlots?: Grid };
    expect(gridCells(again.criticalSlots, TSM_TOKEN)).toEqual([]);
  });

  // Each guarded variant keeps every Triple Strength Myomer cell and an
  // unrelated unknown cell in the residual, and installs no system.
  it.each([
    ['an incomplete system', locustWith([['RIGHT_TORSO', 2, null]])],
    ['a surplus cell', locustWith([['LEFT_ARM', 4, TSM_TOKEN]])],
    [
      'a conflicting movement summary',
      locustWith([], { enhancements: ['MASC'] }),
    ],
    ['another movement enhancement', locustWith([['LEFT_ARM', 4, 'ISMASC']])],
  ])('leaves %s in the residual with other diagnostics', (_name, base) => {
    const unknown = 'not-a-known-item';
    const source = {
      ...base,
      criticalSlots: {
        ...(base.criticalSlots as Grid),
        RIGHT_ARM: (base.criticalSlots as Grid).RIGHT_ARM.map((cell, slot) =>
          slot === 5 ? unknown : cell,
        ),
      },
    } as IRawSerializedUnit;
    const state = open(source).getState();
    const cells = gridCells(source.criticalSlots as Grid, TSM_TOKEN);
    const residual = (text: string) =>
      tsm(state)
        .unrecovered.filter((entry) => entry.text === text)
        .map(({ location, slot }) => `${location}:${slot}`)
        .sort();

    expect(cells.length).toBeGreaterThan(0);
    expect(tsm(state).cells).toEqual([]);
    expect(state.enhancement).toBe(
      source.movement?.enhancements?.length
        ? MovementEnhancementType.MASC
        : null,
    );
    expect(residual(TSM_TOKEN)).toEqual(cells);
    expect(residual(unknown)).toEqual([]);
    expect(state.bvContext?.sourceOnlySlots).toContainEqual({
      text: unknown,
      location: MechLocation.RIGHT_ARM,
      slot: 5,
      kind: 'unclassified',
    });
  });
});
