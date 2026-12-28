/**
 * The Field Guns view: one gun type and a count (TestInfantry.java:276-299 at
 * MegaMek 48fcb2f64), and what follows the count.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { addGun } from '@/stores/__tests__/fieldGunEdits.test-helpers';
import {
  createInfantryStore,
  InfantryStoreContext,
} from '@/stores/useInfantryStore';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  computeInfantryStateCarryingWeight,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { loadCatalogInfantry } from '@/utils/construction/infantry/__tests__/carryingWeight.test-helpers';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import {
  infantryEditedEquipment,
  isInfantrySourceAmmo,
} from '@/utils/construction/infantry/infantrySourceMounts';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { buildInfantryUnitObject } from '../buildInfantryUnitObject';
import { getInfantryBuildGuidance } from '../infantryBuildGuidance';
import { InfantryFieldGunsTab } from '../InfantryFieldGunsTab';

type Store = ReturnType<typeof createInfantryStore>;

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
});
afterEach(cleanup);

/** Four squads of seven on foot: 28 troopers. */
const newStore = (): Store => createInfantryStore(createDefaultInfantryState());

function view(store: Store): void {
  render(
    <CustomizerConfirmationProvider
      scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
    >
      <InfantryStoreContext.Provider value={store}>
        <InfantryFieldGunsTab />
      </InfantryStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
}

const typeSelect = (): HTMLElement => screen.getByLabelText('Field Gun Type');
const countInput = (): HTMLElement => screen.getByLabelText('Gun Count');
const choose = (id: string): boolean =>
  fireEvent.change(typeSelect(), { target: { value: id } });
const setCount = (count: number): boolean =>
  fireEvent.change(countInput(), { target: { value: String(count) } });
const gunNames = (store: Store): string[] =>
  store.getState().fieldGuns.map((gun) => gun.name);

const fieldGunIssues = (state: InfantryState): string[] =>
  getInfantryBuildGuidance(state)
    .filter((issue) => issue.ruleId === 'VAL-INF-FIELD-GUN')
    .map((issue) => issue.message);

function saveAndReopen(state: InfantryState) {
  const saved = UnitContract.parse(
    JSON.parse(
      JSON.stringify(
        serializeCustomSmallUnitState(state, {
          id: `custom-${state.id}`,
          chassis: state.chassis,
          variant: state.model,
          era: getEditorSaveEra(state) ?? Era.LATE_SUCCESSION_WARS,
        }),
      ),
    ),
  );
  const mapped = mapInfantryDefinition(saved);
  return {
    saved,
    reopened: { ...createDefaultInfantryState(mapped), ...mapped },
  };
}

const weight = (state: InfantryState): number => {
  const result = computeInfantryStateCarryingWeight(state);
  if (!result.available) throw new Error('No weight');
  return result.weightExact;
};

function sheetGuns(state: InfantryState) {
  const data = new RecordSheetService().extractData(
    buildInfantryUnitObject(state),
  );
  if (data.unitType !== 'infantry') throw new Error('Wrong sheet');
  return data.fieldGuns;
}

it('choosing another type replaces the type and keeps the count', () => {
  const store = newStore();
  view(store);
  choose('ac2');
  setCount(3);
  expect(gunNames(store)).toEqual(Array(3).fill('Autocannon/2'));
  expect(screen.getByText('Field gun crew: 18 of 28 troopers')).toBeVisible();

  choose('ac5');
  expect(gunNames(store)).toEqual(Array(3).fill('Autocannon/5'));
});

it('counts no more guns than the troopers can work', () => {
  const store = newStore();
  view(store);
  choose('ac2'); // 6 tons, so 6 troopers a gun
  setCount(4);
  expect(gunNames(store)).toHaveLength(4);
  expect(
    screen.getByRole('button', { name: 'Increase Gun Count' }),
  ).toBeDisabled();
  expect(fieldGunIssues(store.getState())).toEqual([]);
});

it('weight, BV, cost, save and reopen and the sheet follow the count', () => {
  const store = newStore();
  view(store);
  choose('ac2');
  const one = store.getState();
  setCount(3);
  const three = store.getState();

  // Two more 6-ton guns, each with a 1-ton bin.
  expect(weight(three) - weight(one)).toBeCloseTo(14);
  expect(three.bvBreakdown!.fieldGunBV).toBeGreaterThan(
    one.bvBreakdown!.fieldGunBV,
  );
  const { saved, reopened } = saveAndReopen(three);
  const cost = (state: InfantryState): number =>
    calculateUnitCost(saveAndReopen(state).saved, catalogPrice)!.total;
  expect(cost(three) - cost(one)).toBeGreaterThan(0);
  expect(calculateUnitBV(saved)).toBe(three.bvBreakdown!.final);
  expect(reopened.fieldGuns.map((gun) => gun.name)).toEqual(
    Array(3).fill('Autocannon/2'),
  );
  expect(weight(reopened)).toBe(weight(three));

  const printed = {
    name: 'Autocannon/2',
    count: 3,
    damage: '2',
    minimumRange: 4,
    shortRange: 8,
    mediumRange: 16,
    longRange: 24,
    ammoRounds: 135,
    crew: 6,
  };
  expect(sheetGuns(three)).toEqual([printed]);
  expect(sheetGuns(reopened)).toEqual([printed]);
});

it('a saved platoon with two types opens, is marked invalid and can be replaced', () => {
  const source = newStore();
  for (const id of ['mg', 'flamer'])
    addGun(source, buildFieldGun(findFieldGunById(id)!));
  const { reopened } = saveAndReopen(source.getState());

  const store = createInfantryStore(reopened);
  view(store);
  expect(gunNames(store)).toEqual(['Machine Gun', 'Flamer']);
  expect(fieldGunIssues(store.getState())).toEqual([
    expect.stringContaining(
      'All field guns must be of the same type and size!',
    ),
  ]);
  expect(countInput()).toBeDisabled();

  choose('ac2');
  expect(gunNames(store)).toEqual(['Autocannon/2', 'Autocannon/2']);
  expect(fieldGunIssues(store.getState())).toEqual([]);
});

it('a stock platoon opens with its guns, type and count', () => {
  const mapped = mapInfantryDefinition(
    loadCatalogInfantry('clan-field-gun-point-motorized-ac2-basic'),
  );
  const store = createInfantryStore({
    ...createDefaultInfantryState(mapped),
    ...mapped,
  });
  view(store);

  expect(typeSelect()).toHaveValue('ac2');
  expect(countInput()).toHaveValue(4);
  expect(screen.getByText('Field gun crew: 24 of 25 troopers')).toBeVisible();
  expect(fieldGunIssues(store.getState())).toEqual([]);
  expect(sheetGuns(store.getState())).toEqual([
    expect.objectContaining({ count: 4, crew: 6, ammoRounds: 180 }),
  ]);
});

it('a stock gun the list does not offer keeps its type when counted', () => {
  const mapped = mapInfantryDefinition(
    loadCatalogInfantry('clan-field-gun-point-motorized-ap-gauss-advanced'),
  );
  const store = createInfantryStore({
    ...createDefaultInfantryState(mapped),
    ...mapped,
  });
  view(store);
  const [name] = gunNames(store);

  setCount(9);
  expect(gunNames(store)).toEqual(Array(9).fill(name));
  expect(typeSelect()).not.toHaveValue('');
});

it('a count over the limit comes down one gun at a time', () => {
  const store = newStore();
  view(store);
  choose('ac2');
  setCount(4);
  act(() =>
    store.getState().setPlatoonComposition({ squads: 2, troopersPerSquad: 7 }),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Decrease Gun Count' }));
  expect(gunNames(store)).toHaveLength(3);
});

const stockStore = (id: string): Store => {
  const mapped = mapInfantryDefinition(loadCatalogInfantry(id));
  return createInfantryStore({
    ...createDefaultInfantryState(mapped),
    ...mapped,
  });
};

/** What must not move when a count is changed and changed back. */
function platoonFacts(state: InfantryState) {
  const rows = infantryEditedEquipment(state, state.fieldGuns).filter(
    (row) => row.location === 'FIELD_GUNS',
  );
  const bins = rows.filter(isInfantrySourceAmmo);
  return {
    guns: gunNames({ getState: () => state } as Store),
    rounds: state.fieldGuns.map((gun) => gun.ammoRounds),
    printedRounds: sheetGuns(state)?.map((gun) => gun.ammoRounds),
    bins: bins.length,
    bv: state.bvBreakdown!.final,
    weight: weight(state),
  };
}

const press = (name: 'Increase' | 'Decrease'): boolean =>
  fireEvent.click(screen.getByRole('button', { name: `${name} Gun Count` }));

/** Types over the count as a player does, one key press at a time. */
function typeCount(count: number): void {
  const typed = String(count);
  for (let end = 1; end <= typed.length; end += 1)
    fireEvent.change(countInput(), { target: { value: typed.slice(0, end) } });
  fireEvent.blur(countInput());
}

it.each([
  'clan-field-gun-point-motorized-ap-gauss-advanced',
  'field-gun-platoon-affs-motorized-ac2-3067+',
  'clan-field-gun-point-motorized-ac2-basic',
])('%s is the same platoon after its count changes and back', (id) => {
  const store = stockStore(id);
  view(store);
  const before = platoonFacts(store.getState());
  const count = before.guns.length;

  press('Decrease');
  press('Increase');
  expect(platoonFacts(store.getState())).toEqual(before);

  typeCount(1);
  typeCount(count);
  expect(platoonFacts(store.getState())).toEqual(before);

  // Down to none, where the guns and their bins are gone, and back.
  for (let left = count; left > 0; left -= 1) press('Decrease');
  expect(store.getState().fieldGuns).toEqual([]);
  typeCount(count);
  expect(platoonFacts(store.getState())).toEqual(before);
});

it('brings a removed gun back with the rounds typed on it', () => {
  const store = newStore();
  view(store);
  choose('ac2');
  setCount(3);
  act(() => store.getState().setFieldGunAmmo(2, 90));
  const before = platoonFacts(store.getState());

  press('Decrease');
  // The view may be closed in between: the store remembers, not the view.
  cleanup();
  view(store);
  press('Increase');

  expect(platoonFacts(store.getState())).toEqual(before);
});

it('gives a new gun no bin while a saved platoon has a spare one', () => {
  const source = stockStore('clan-field-gun-point-motorized-ac2-basic');
  const before = platoonFacts(source.getState());
  view(source);
  press('Decrease');
  cleanup();
  const { reopened } = saveAndReopen(source.getState());

  const store = createInfantryStore(reopened);
  view(store);
  press('Increase');

  const after = platoonFacts(store.getState());
  expect([after.bins, after.bv, after.weight, after.printedRounds]).toEqual([
    before.bins,
    before.bv,
    before.weight,
    before.printedRounds,
  ]);
});

it('explains why Gun Count is disabled when empty or mixed and flags over-crew as an error', () => {
  const store = newStore();
  view(store);

  expect(countInput()).toBeDisabled();
  expect(countInput()).toHaveAccessibleDescription(
    /choose a field gun type first/i,
  );

  choose('ac2');
  setCount(4);
  act(() =>
    store.getState().setPlatoonComposition({ squads: 2, troopersPerSquad: 7 }),
  );

  expect(countInput()).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Crew 6 each, up to 2 for this platoon.',
  );
});
