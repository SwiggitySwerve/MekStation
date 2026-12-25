/**
 * VAL-BM-018 through the editor's own path: a store state or a loaded catalog
 * unit, the validation projection, then the orchestrator.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  UnitLoaderService,
  type IRawSerializedUnit,
} from '@/services/units/unitLoaderService';
import {
  initializeUnitValidationRules,
  resetUnitValidationRules,
} from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { createUnitStore } from '@/stores/useUnitStore';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums';
import {
  createDefaultUnitState,
  type UnitState,
} from '@/unit-editor/unitState';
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

const TWO_MYOMERS =
  'Only one type of myomer can be mounted, not Industrial Triple Strength Myomer and Triple Strength Myomer.';
const mascWith = (myomer: string): string =>
  `MASC cannot be combined with ${myomer}.`;

const ANVIL = '4-clan-invasion/experimental/Anvil ANV-8M.json';
const ALBATROSS = '5-civil-war/experimental/Albatross ALB-5W.json';
const BUSTER = '4-clan-invasion/advanced/Buster BC XXI HaulerMech.json';

function catalogUnit(path: string): IRawSerializedUnit {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', path),
      'utf8',
    ),
  ) as IRawSerializedUnit;
}

function loadedStore(unit: IRawSerializedUnit) {
  return createUnitStore(new UnitLoaderService().mapToUnitState(unit, true));
}

function newStore() {
  return createUnitStore(
    createDefaultUnitState({
      id: 'myomer-test',
      name: 'Myomer Test',
      tonnage: 75,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
}

function mount(store: ReturnType<typeof newStore>, equipmentId: string): void {
  const item = getEquipmentLookupService().getById(equipmentId);
  if (!item) throw new Error(`No catalog item ${equipmentId}`);
  store.getState().addEquipment(item);
}

function myomerErrors(state: UnitState): string[] {
  const unit = projectMechValidation(state, {
    totalStructuralWeight: 20,
    equipmentRegistryReady: true,
    equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
  });
  return validateUnit(unit).results.flatMap((result) =>
    result.ruleId === 'VAL-BM-018'
      ? result.errors.map((error) => error.message)
      : [],
  );
}

describe('VAL-BM-018: BattleMech Myomer', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
    initializeUnitValidationRules();
  });

  afterAll(() => {
    resetUnitValidationRules();
  });

  it.each([
    MovementEnhancementType.MASC,
    MovementEnhancementType.TSM,
    MovementEnhancementType.SUPERCHARGER,
  ])('accepts %s on its own', (enhancement) => {
    const store = newStore();
    store.getState().setEnhancement(enhancement);

    expect(myomerErrors(store.getState())).toEqual([]);
  });

  it('accepts a Supercharger beside Triple Strength Myomer', () => {
    const store = newStore();
    store.getState().setEnhancement(MovementEnhancementType.TSM);
    mount(store, 'supercharger');

    expect(myomerErrors(store.getState())).toEqual([]);
  });

  it.each([
    ['tsm', 'Triple Strength Myomer'],
    ['industrial-tsm', 'Industrial Triple Strength Myomer'],
    ['industrial-triple-strength-myomer', 'Industrial Triple Strength Myomer'],
    ['prototype-triple-strength-myomer', 'Prototype Triple Strength Myomer'],
    ['risc-super-cooled-myomer', 'RISC Super-Cooled Myomer'],
  ])('refuses MASC mounted with %s', (equipmentId, myomer) => {
    const store = newStore();
    store.getState().setEnhancement(MovementEnhancementType.MASC);
    mount(store, equipmentId);

    expect(myomerErrors(store.getState())).toEqual([mascWith(myomer)]);
  });

  it('refuses two types of myomer', () => {
    const store = newStore();
    store.getState().setEnhancement(MovementEnhancementType.TSM);
    mount(store, 'industrial-tsm');

    expect(myomerErrors(store.getState())).toEqual([TWO_MYOMERS]);
  });

  it('counts the two catalog ids of industrial myomer as one type', () => {
    const store = newStore();
    mount(store, 'industrial-tsm');
    mount(store, 'industrial-triple-strength-myomer');

    expect(myomerErrors(store.getState())).toEqual([]);
  });

  // The loader keeps a catalog unit's MASC and industrial myomer as source
  // cells, not as mounted equipment.
  it.each([
    [ANVIL, MovementEnhancementType.TSM, 'Triple Strength Myomer'],
    [BUSTER, MovementEnhancementType.MASC, 'Industrial Triple Strength Myomer'],
    [ALBATROSS, null, undefined],
  ])('reads the cells of loaded %s', (path, added, myomer) => {
    const store = loadedStore(catalogUnit(path));
    expect(myomerErrors(store.getState())).toEqual([]);
    if (added === null) return;

    store.getState().setEnhancement(added);

    expect(myomerErrors(store.getState())).toEqual([mascWith(myomer)]);
  });

  it('refuses MASC mounted on a loaded Triple Strength Myomer unit', () => {
    const store = loadedStore(catalogUnit(ALBATROSS));
    mount(store, 'masc');

    expect(myomerErrors(store.getState())).toEqual([
      mascWith('Triple Strength Myomer'),
    ]);
  });

  it('refuses a file holding both MASC and Triple Strength Myomer cells', () => {
    const tsm = catalogUnit(ALBATROSS);
    const slots = { ...tsm.criticalSlots };
    const [location, cells] =
      Object.entries(slots).find(([, entries]) => entries.includes(null)) ?? [];
    if (!location || !cells) throw new Error('No free cell');
    const free = cells.indexOf(null);
    slots[location] = cells.map((cell, index) =>
      index === free ? 'ISMASC' : cell,
    );
    const store = loadedStore({ ...tsm, criticalSlots: slots });

    expect(myomerErrors(store.getState())).toEqual([
      mascWith('Triple Strength Myomer'),
    ]);
  });

  it('reads the enhancement a file names without mounting it', () => {
    const unit = catalogUnit(ALBATROSS);
    const store = loadedStore({
      ...unit,
      movement: { walk: 4, jump: 0, ...unit.movement, enhancements: ['MASC'] },
    });

    expect(myomerErrors(store.getState())).toEqual([
      mascWith('Triple Strength Myomer'),
    ]);
  });
});
