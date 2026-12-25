/**
 * Reset and the automatic placement actions on armor and structure type slots:
 * Stealth keeps its six fixed places, and nothing lands on a source cell the
 * editor only reads, which would make the save refuse the design.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  runCompactAction,
  runFillAction,
  runSortAction,
} from '@/components/customizer/tabs/CriticalSlotsTab.logicAuto';
import { keptSourceCells } from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  loader,
  save,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotMarkerResidual.test-helpers';
import { clearAllStores } from '@/stores/unitStoreRegistry';
import { createUnitStore } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { singleLocationOptions } from '@/utils/construction/slotOperations/placementOptions';
import { isFrameSlotId } from '@/utils/equipment/frameSlots';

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
afterEach(() => {
  clearAllStores();
  localStorage.clear();
});

type Store = ReturnType<typeof createUnitStore>;
const open = (id: string): Store => {
  const unit = getNodeCanonicalUnitService().getByIdSync(id, {
    family: 'battlemechs',
    strict: true,
  });
  return createUnitStore(loader.mapToUnitState(unit as never, false));
};
const run = (store: Store, action: typeof runFillAction) => {
  const state = store.getState();
  action({ ...state, readOnly: false, keptCells: keptSourceCells(state) });
};
const stealth = (store: Store) =>
  store
    .getState()
    .equipment.filter((item) => item.name === 'Stealth')
    .map((item) => [item.location, item.slots?.length]);
const twoEach = (places: readonly L[]) => places.map((place) => [place, 2]);
const BIPED = [
  L.LEFT_ARM,
  L.RIGHT_ARM,
  L.LEFT_TORSO,
  L.RIGHT_TORSO,
  L.LEFT_LEG,
  L.RIGHT_LEG,
];

describe('Stealth: Raven RVN-4L', () => {
  it('returns to its six places after Reset and Auto-Fill', () => {
    const store = open('raven-rvn-4l');
    expect(stealth(store)).toEqual(expect.arrayContaining(twoEach(BIPED)));
    store.getState().resetEquipmentLocations();
    expect(stealth(store).every(([, slots]) => slots === undefined)).toBe(true);
    run(store, runFillAction);
    expect(stealth(store)).toHaveLength(6);
    expect(stealth(store)).toEqual(expect.arrayContaining(twoEach(BIPED)));
    expect(() => save(store.getState())).not.toThrow();
  });

  it('gives pairs from an older save without a place one each', () => {
    const store = open('raven-rvn-4l');
    store.getState().resetEquipmentLocations();
    store.setState({
      equipment: store
        .getState()
        .equipment.map((item) => ({ ...item, location: undefined })),
    });
    run(store, runFillAction);
    expect(stealth(store)).toHaveLength(6);
    expect(stealth(store)).toEqual(expect.arrayContaining(twoEach(BIPED)));
  });

  it('is one undo step to reset, and a second Reset does nothing', () => {
    const store = open('raven-rvn-4l');
    store.getState().resetEquipmentLocations();
    const once = store.getState().equipment;
    store.getState().resetEquipmentLocations();
    expect(store.getState().equipment).toBe(once);
  });

  it('offers a removed slot pair only its own place', () => {
    const store = open('raven-rvn-4l');
    const item = store
      .getState()
      .equipment.find(
        ({ name, location }) => name === 'Stealth' && location === L.LEFT_ARM,
      )!;
    store.getState().clearEquipmentLocation(item.instanceId);
    const state = store.getState();
    const cleared = state.equipment.find(
      ({ instanceId }) => instanceId === item.instanceId,
    )!;
    const open_ = singleLocationOptions(cleared, state)
      .filter((option) => option.canFit)
      .map((option) => option.location);
    expect(open_).toEqual([L.LEFT_ARM]);
  });
});

it('gives Stealth on a four-legged design two slots in each leg and side torso', () => {
  const store = createUnitStore({
    ...open('raven-rvn-4l').getState(),
    id: 'quad',
    configuration: MechConfiguration.QUAD,
    armorType: ArmorTypeEnum.STANDARD,
    equipment: [],
    bvContext: undefined,
  });
  store.getState().setArmorType(ArmorTypeEnum.STEALTH);
  run(store, runFillAction);
  expect(stealth(store)).toHaveLength(6);
  expect(stealth(store)).toEqual(
    expect.arrayContaining(
      twoEach([
        L.LEFT_TORSO,
        L.RIGHT_TORSO,
        L.FRONT_LEFT_LEG,
        L.FRONT_RIGHT_LEG,
        L.REAR_LEFT_LEG,
        L.REAR_RIGHT_LEG,
      ]),
    ),
  );
});

// Peacekeeper PKP-2K and Beowulf BEO-12: 14 type slots beside read-only cells.
describe('read-only cells', () => {
  it.each([
    ['Auto-Fill after Reset', 'beowulf-beo-12', [runFillAction], true],
    ['Compact', 'peacekeeper-pkp-2k', [runCompactAction], false],
    ['Sort', 'peacekeeper-pkp-2k', [runSortAction], false],
    [
      'Fill, Sort and Compact',
      'beowulf-beo-12',
      [runFillAction, runSortAction, runCompactAction],
      true,
    ],
  ])(
    'stay free after %s, so the design still saves',
    (_name, id, actions, reset) => {
      const store = open(id);
      const kept = keptSourceCells(store.getState());
      expect(kept.length).toBeGreaterThan(0);
      if (reset) store.getState().resetEquipmentLocations();
      for (const action of actions) run(store, action);
      const taken = new Set(
        store
          .getState()
          .equipment.flatMap((item) =>
            (item.slots ?? []).map((slot) => `${item.location}:${slot}`),
          ),
      );
      expect(
        kept.filter(({ location, slot }) => taken.has(`${location}:${slot}`)),
      ).toEqual([]);
      expect(() => save(store.getState())).not.toThrow();
      expect(
        store
          .getState()
          .equipment.filter(
            (item) => isFrameSlotId(item.equipmentId) && item.slots?.length,
          ),
      ).toHaveLength(14);
    },
  );
});

describe('Stealth set on an OmniMech: Alpha Wolf A', () => {
  const withStealth = (): Store => {
    const store = open('alpha-wolf-a');
    expect(store.getState().isOmni).toBe(true);
    store.getState().setArmorType(ArmorTypeEnum.STANDARD);
    store.getState().setArmorType(ArmorTypeEnum.STEALTH);
    return store;
  };

  it('is put into its six places by Auto-Fill, and stays there', () => {
    const store = withStealth();
    run(store, runFillAction);
    expect(stealth(store)).toHaveLength(6);
    expect(stealth(store)).toEqual(expect.arrayContaining(twoEach(BIPED)));
    store.getState().resetEquipmentLocations();
    expect(stealth(store)).toEqual(expect.arrayContaining(twoEach(BIPED)));
  });

  it('offers a waiting pair its own place', () => {
    const state = withStealth().getState();
    const pair = state.equipment.find(
      ({ name, location }) => name === 'Stealth' && location === L.LEFT_ARM,
    )!;
    expect(
      singleLocationOptions(pair, state)
        .filter((option) => option.canFit)
        .map((option) => option.location),
    ).toEqual([L.LEFT_ARM]);
  });

  it('leaves other fixed equipment without slots fixed', () => {
    const store = withStealth();
    const item = {
      ...store.getState().equipment.find(({ name }) => name === 'Stealth')!,
      instanceId: 'fixed',
      equipmentId: 'medium-laser',
      name: 'Medium Laser',
      criticalSlots: 0,
      slots: [],
    };
    store.setState({ equipment: [...store.getState().equipment, item] });
    store.getState().updateEquipmentLocation('fixed', L.RIGHT_LEG, [5]);
    expect(
      store
        .getState()
        .equipment.find(({ instanceId }) => instanceId === 'fixed'),
    ).toEqual(item);
  });
});
