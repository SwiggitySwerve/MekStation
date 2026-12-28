/**
 * Which field guns a platoon may have: any weapon on any motive
 * (TestInfantry.java:276-299, 48fcb2f64), and the editor lists the guns
 * MegaMekLab lists (CIFieldGunTableView.java:151-178, 62bf19360382).
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { getTabSpecsForUnitType } from '@/components/customizer/shared/tabRegistry';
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
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  computeInfantryStateCarryingWeight,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  buildFieldGun,
  fieldGunAvailability,
  findFieldGunById,
  offeredFieldGuns,
} from '@/utils/construction/infantry/fieldGuns';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { validateFieldGuns } from '@/utils/construction/infantry/validation';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

import { buildInfantryUnitObject } from '../buildInfantryUnitObject';
import { InfantryCustomizer } from '../InfantryCustomizer';
import { InfantryFieldGunsTab } from '../InfantryFieldGunsTab';

type Store = ReturnType<typeof createInfantryStore>;

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
});
afterEach(cleanup);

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

const choose = (id: string): boolean =>
  fireEvent.change(screen.getByLabelText('Field Gun Type'), {
    target: { value: id },
  });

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
  if (!result.available) throw new Error(`No weight: ${result.reason}`);
  return result.weightExact;
};

function sheetGun(state: InfantryState) {
  const data = new RecordSheetService().extractData(
    buildInfantryUnitObject(state),
  );
  if (data.unitType !== 'infantry') throw new Error('Wrong sheet');
  return data.fieldGuns![0]!;
}

/**
 * A platoon with one of the offered guns, chosen in the view in the gun's own
 * year and side, then back at the default ones.
 */
function platoonWith(id: string): InfantryState {
  const store = newStore();
  const { year, techBase } = store.getState();
  const made = fieldGunAvailability(findFieldGunById(id)!);
  store.setState({ year: made.introductionYear, techBase: made.techBase });
  view(store);
  choose(id);
  cleanup();
  store.setState({ year, techBase });
  return store.getState();
}

/** MegaMekLab's list, as far as the catalog has it, unofficial guns included. */
const OFFERED = [
  'ac2 ac5 ac10 ac20 lac-2 lac-5 uac-2 uac-5 uac-10 uac-20 rac-2 rac-5',
  'lb-2-x-ac lb-5-x-ac lb-10-x-ac lb-20-x-ac',
  'hyper-velocity-auto-cannon-2 hyper-velocity-auto-cannon-5',
  'hyper-velocity-auto-cannon-10 rifle-cannon-light rifle-cannon-medium',
  'rifle-cannon-heavy gauss-rifle light-gauss-rifle gaussrifleprototype sbgr',
  'autocannon-2p-registry autocannon-5-primitive-registry',
  'autocannon-10-primitive-registry autocannon-20-primitive-registry',
  'isultraac5prototype-registry islbxac10prototype-registry',
  'clan-uac-2 clan-uac-5 clan-uac-10',
  'clan-uac-20 clan-rac-2 clan-rac-5 clan-lb-2-x-ac clan-lb-5-x-ac',
  'clan-lb-10-x-ac clan-lb-20-x-ac cllbxac2prototype-registry',
  'cllbxac5prototype-registry cllbxac20prototype-registry',
  'clultraac2prototype-registry clultraac10prototype-registry',
  'clultraac20prototype-registry improved-autocannon-2',
  'improved-autocannon-5 improved-autocannon-10 improved-autocannon-20',
  'protomechac2 protomechac4 protomechac8 clan-gauss-rifle ap-gauss-rifle',
  'improved-gauss-rifle islongtom-registry isprimitivelongtom-registry',
  'issniper-registry isthumper-registry arrow-iv-launcher',
  'clan-arrow-iv-launcher prototypearrowiv-registry long-tom sniper-cannon',
  'thumper-cannon ultra-ac-2-thb ultra-ac-10-thb ultra-ac-20-thb',
  'lb-2-x-ac-thb lb-5-x-ac-thb lb-20-x-ac-thb lac-10 lac-20',
  'clan-rac-10 clan-rac-20 ac-10i ac-15 gac-2 gac-4 gac-6 gac-8 rail-gun',
]
  .join(' ')
  .split(' ');

it('offers the field guns MegaMekLab offers', () => {
  expect(
    offeredFieldGuns()
      .map((gun) => gun.id)
      .sort(),
  ).toEqual([...OFFERED].sort());
});

it.each(OFFERED)(
  '%s has weight, Battle Value, cost and ammunition, and saves',
  (id) => {
    const state = platoonWith(id);
    const bare = newStore().getState();
    const entry = findFieldGunById(id)!;

    // A Long Tom takes 30 troopers, two more than this platoon has.
    expect(validateFieldGuns(28, state.fieldGuns)).toEqual(
      entry.crewRequired > 28
        ? [expect.stringContaining('Insufficient troopers')]
        : [],
    );
    expect(entry.defaultAmmoRounds).toBeGreaterThan(0);
    expect(weight(state) - weight(bare)).toBeGreaterThanOrEqual(entry.tonnage);
    expect(state.bvBreakdown!.fieldGunBV).toBeGreaterThan(0);
    expect(state.bvBreakdown!.ammoBV).toBeGreaterThan(0);

    const { saved, reopened } = saveAndReopen(state);
    const cost = calculateUnitCost(saved, catalogPrice)!;
    const bareCost = calculateUnitCost(
      saveAndReopen(bare).saved,
      catalogPrice,
    )!;
    expect(cost.unpriced).toEqual(bareCost.unpriced);
    expect(cost.total).toBeGreaterThan(bareCost.total);
    expect(calculateUnitBV(saved)).toBe(state.bvBreakdown!.final);
    expect(weight(reopened)).toBe(weight(state));
    expect(reopened.fieldGuns.map((gun) => gun.name)).toEqual(
      state.fieldGuns.map((gun) => gun.name),
    );
    expect(sheetGun(reopened)).toEqual(sheetGun(state));
    expect(sheetGun(state).ammoRounds).toBe(entry.defaultAmmoRounds);
  },
);

it.each(Object.values(InfantryMotive))(
  'accepts a field gun on a %s platoon and shows the tab',
  (motive) => {
    const gun = buildFieldGun(findFieldGunById('ac2')!);
    expect(validateFieldGuns(28, [gun])).toEqual([]);

    const state = { ...newStore().getState(), infantryMotive: motive };
    const tab = getTabSpecsForUnitType(UnitType.INFANTRY).find(
      (spec) => spec.id === 'fieldGuns',
    )!;
    expect(tab.visibleWhen?.(state as never) ?? true).toBe(true);
  },
);

it('accepts any catalog weapon and refuses what the catalog does not have', () => {
  const gun = (weaponId: string) => ({
    weaponId,
    equipmentId: weaponId,
    crewCount: 2,
    crew: 2,
    ammoRounds: 0,
    name: weaponId,
  });
  expect(validateFieldGuns(28, [gun('medium-laser')])).toEqual([]);
  expect(validateFieldGuns(28, [gun('gac-30')])).toEqual([
    expect.stringContaining('gac-30 is not a weapon in the catalog'),
  ]);
});

it('a platoon keeps a gun the list does not offer', () => {
  const source = newStore();
  addGun(source, buildFieldGun(findFieldGunById('mg')!));
  const { reopened } = saveAndReopen(source.getState());
  const store = createInfantryStore(reopened);
  view(store);

  expect(screen.getByLabelText('Field Gun Type')).toHaveValue('mg');
  fireEvent.change(screen.getByLabelText('Gun Count'), {
    target: { value: '2' },
  });
  expect(store.getState().fieldGuns.map((g) => g.name)).toEqual(
    Array(2).fill('Machine Gun'),
  );
  expect(sheetGun(saveAndReopen(store.getState()).reopened)).toEqual(
    expect.objectContaining({ count: 2, ammoRounds: 400 }),
  );
});

// PrintInfantry.writeFieldGuns (MegaMekLab 62bf19360382).
it.each([
  ['islongtom-registry', '25 [AE,S,F]', 1, 2, 30],
  ['thumper-cannon', '5 [DB,AE]', 4, 9, 14],
  ['arrow-iv-launcher', '20 [AE,S,F]', 1, 2, 8],
  ['clan-arrow-iv-launcher', '20 [AE,S,F]', 1, 2, 9],
])(
  'prints %s as artillery',
  (id, damage, shortRange, mediumRange, longRange) => {
    const printed = sheetGun(platoonWith(id as string));
    expect({
      damage: printed.damage,
      shortRange: printed.shortRange,
      mediumRange: printed.mediumRange,
      longRange: printed.longRange,
    }).toEqual({ damage, shortRange, mediumRange, longRange });
  },
);

it('leaves Battle Value and cost unavailable for a gun the catalog does not have', () => {
  // A stock platoon as an imported one holds it, with a gun nothing names.
  const imported = UnitContract.parse(
    JSON.parse(
      readFileSync(
        'public/data/units/infantry/clan-field-gunners-gauss.json',
        'utf8',
      ).replace(/CLGaussRifle|clgaussrifle/g, 'CLRotaryAC30'),
    ),
  );
  const mapped = mapInfantryDefinition(imported);
  const store = createInfantryStore({
    ...createDefaultInfantryState(mapped),
    ...mapped,
  });
  const state = store.getState();

  expect(state.bvBreakdown).toBeUndefined();
  expect(state.bvUnavailableReason).toContain('CLRotaryAC30');

  render(
    <CustomizerConfirmationProvider
      scope={{ unitId: state.id, unitType: 'Infantry' }}
    >
      <InfantryCustomizer store={store} initialTab="platoon" />
    </CustomizerConfirmationProvider>,
  );
  expect(
    screen.getAllByTitle(/CLRotaryAC30/).map((item) => item.textContent),
  ).toEqual(['Transport WtUnavailable', 'BVUnavailable']);
  expect(screen.queryByTestId('infantry-bv-status-item')).toBeNull();

  const sheet = new RecordSheetService().extractData(
    buildInfantryUnitObject(state),
  );
  expect(sheet.header.battleValue).toBeUndefined();

  const { saved, reopened } = saveAndReopen(state);
  expect(reopened.bvBreakdown).toBeUndefined();
  expect(() => calculateUnitBV(saved)).toThrow('CLRotaryAC30');
  // A file may list the gun among its equipment rows alone.
  for (const unit of [imported, saved, { ...imported, fieldGuns: undefined }]) {
    expect(calculateUnitCost(unit, catalogPrice)!.unpriced).toContain(
      'CLRotaryAC30',
    );
  }
});

const listed = (): string[] =>
  Array.from(
    screen.getByLabelText('Field Gun Type').querySelectorAll('optgroup option'),
    (option) => (option as HTMLOptionElement).value,
  );

it.each([
  [3025, TechBase.INNER_SPHERE, ['ac5', 'ac-15'], ['gac-2', 'clan-uac-5']],
  // Extinct from 2915 until 3035.
  [2950, TechBase.INNER_SPHERE, ['ac5'], ['uac-5']],
  [3070, TechBase.INNER_SPHERE, ['ac5', 'gac-2'], ['clan-uac-5']],
  [3070, TechBase.CLAN, ['clan-uac-5', 'ac-15'], ['gac-2', 'lac-2']],
] as const)(
  'lists the guns made by %i for a %s platoon',
  (year, techBase, shown, hidden) => {
    const store = newStore();
    store.setState({ year, techBase });
    view(store);

    const options = listed();
    expect(options).toEqual(expect.arrayContaining([...shown]));
    expect(options.filter((id) => hidden.includes(id as never))).toEqual([]);
  },
);

it('keeps the gun a platoon has when its year or side no longer offers it', () => {
  const store = newStore();
  addGun(store, buildFieldGun(findFieldGunById('gac-2')!));
  store.setState({ year: 3025 });
  view(store);

  expect(screen.getByLabelText('Field Gun Type')).toHaveValue('gac-2');
});
