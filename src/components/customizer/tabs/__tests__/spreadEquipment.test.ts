/**
 * Items that fill one slot in each of several locations, through the unit
 * store, the critical slots tab's own actions and a save and reload.
 *
 * MegaMek 48fcb2f64: MiscType.java:1276-1285, TestMek.java:388-409.
 */
import fs from 'node:fs';
import path from 'node:path';

import { buildLocationSlots } from '@/components/customizer/tabs/CriticalSlotsTab.slotBuilders';
import { fitsFamily } from '@/services/equipment/equipmentFamilyFit';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import {
  initializeUnitValidationRules,
  resetUnitValidationRules,
} from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { previewCatalogEquipmentPlacement } from '@/stores/unit/catalogEquipmentPlacement';
import { createNewUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums';
import { Era } from '@/types/temporal/Era';
import { MechConfiguration, UnitType } from '@/types/unit/BattleMechInterfaces';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { PlacementBlock } from '@/utils/construction/slotOperations/placementOptions';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  initializeUnitValidationRules();
});
afterAll(() => resetUnitValidationRules());

const DAMPER = 'blue-shield-particle-field-damper';

const item = (id: string) => {
  const found = getEquipmentLookupService().getById(id);
  if (!found) throw new Error(`no ${id}`);
  return found;
};

const newMech = () =>
  createNewUnitStore({
    name: 'Spread Test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });

const mountOf = (store: ReturnType<typeof newMech>, id: string) => {
  const mounts = store.getState().equipment.filter((e) => e.equipmentId === id);
  expect(mounts).toHaveLength(1);
  return mounts[0];
};

const filled = (store: ReturnType<typeof newMech>, id: string) =>
  getSlotParts(mountOf(store, id))
    .flatMap((part) => part.slots.map(() => part.location))
    .sort();

const EVERY_LOCATION_BUT_HEAD = [
  MechLocation.CENTER_TORSO,
  MechLocation.LEFT_TORSO,
  MechLocation.RIGHT_TORSO,
  MechLocation.LEFT_ARM,
  MechLocation.RIGHT_ARM,
  MechLocation.LEFT_LEG,
  MechLocation.RIGHT_LEG,
].sort();

it("the 'Mech picker offers the damper", () => {
  expect(fitsFamily(item(DAMPER), UnitType.BATTLEMECH)).toBe(true);
});

it('fills one slot in every location except the head, once', () => {
  const store = newMech();
  const added = store
    .getState()
    .addEquipmentAtLocation(item(DAMPER), MechLocation.LEFT_TORSO);
  expect(added.success).toBe(true);
  expect(mountOf(store, DAMPER)).toMatchObject({
    weight: 3,
    criticalSlots: 7,
    location: MechLocation.LEFT_TORSO,
  });
  expect(filled(store, DAMPER)).toEqual(EVERY_LOCATION_BUT_HEAD);
  const { engineType, engineRating, gyroType, equipment } = store.getState();
  const shown = buildLocationSlots(
    MechLocation.RIGHT_LEG,
    engineType,
    engineRating,
    gyroType,
    equipment,
  ).filter((slot) => slot.type === 'equipment');
  expect(shown).toHaveLength(1);
});

it('names a full location instead of placing a part', () => {
  const store = newMech();
  for (let i = 0; i < 2; i += 1)
    store
      .getState()
      .addEquipmentAtLocation(item('small-laser'), MechLocation.LEFT_LEG);
  const preview = previewCatalogEquipmentPlacement(
    item(DAMPER),
    store.getState(),
  );
  expect(
    preview.locations.find((o) => o.location === MechLocation.LEFT_TORSO)
      ?.reason,
  ).toBe(PlacementBlock.SpreadNoSpace);
  expect(
    preview.locations.find((o) => o.location === MechLocation.HEAD)?.reason,
  ).toBe(PlacementBlock.Restricted);
  expect(
    store
      .getState()
      .addEquipmentAtLocation(item(DAMPER), MechLocation.LEFT_TORSO).success,
  ).toBe(false);
});

const reopen = (store: ReturnType<typeof newMech>) =>
  new UnitLoaderService().mapToUnitState(
    {
      ...serializeCustomUnitState(store.getState(), {
        id: 'spread',
        chassis: 'Spread',
        variant: 'T',
        era: Era.DARK_AGE,
      }),
    },
    false,
  );

it('comes back whole from a save', () => {
  const store = newMech();
  store
    .getState()
    .addEquipmentAtLocation(item(DAMPER), MechLocation.CENTER_TORSO);
  const before = mountOf(store, DAMPER);
  const again = reopen(store);
  const mounts = again.equipment.filter((e) => e.equipmentId === DAMPER);
  expect(mounts).toHaveLength(1);
  expect(mounts[0]).toMatchObject({
    weight: 3,
    criticalSlots: 7,
    location: before.location,
    slots: before.slots,
    spreadSlots: before.spreadSlots,
  });
  expect(again.bvContext?.sourceOnlySlots ?? []).toEqual([]);
});

it('keeps the slots of two dampers apart in a save', () => {
  const store = newMech();
  for (const location of [MechLocation.LEFT_TORSO, MechLocation.RIGHT_TORSO])
    expect(
      store.getState().addEquipmentAtLocation(item(DAMPER), location).success,
    ).toBe(true);
  const slotsOf = (state: ReturnType<typeof reopen>) =>
    state.equipment
      .filter((e) => e.equipmentId === DAMPER)
      .map(({ location, slots, spreadSlots }) => ({
        location,
        slots,
        spreadSlots,
      }));
  const again = reopen(store);
  expect(slotsOf(again)).toEqual(slotsOf(store.getState()));
  expect(again.bvContext?.sourceOnlySlots ?? []).toEqual([]);
});

it.each([
  ['changed to a LAM', true],
  ['added to a LAM', false],
])('still needs a location when %s, also after a save', (_, first) => {
  const store = newMech();
  if (first)
    store
      .getState()
      .addEquipmentAtLocation(item(DAMPER), MechLocation.LEFT_TORSO);
  store.getState().setConfiguration(MechConfiguration.LAM);
  if (!first) store.getState().addEquipment(item(DAMPER));
  const errors = (state: ReturnType<typeof reopen>) =>
    validateUnit(
      projectMechValidation(state, {
        totalStructuralWeight: 20,
        equipmentRegistryReady: true,
        equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
      }),
    ).results.flatMap((result) =>
      result.errors
        .map(({ message }) => message)
        .filter((message) => /Damper needs a location/.test(message)),
    );
  expect(errors(store.getState())).toHaveLength(1);
  expect(errors(reopen(store))).toHaveLength(1);
});

it('needs a slot more on a tripod and is placed again', () => {
  const store = newMech();
  store
    .getState()
    .addEquipmentAtLocation(item(DAMPER), MechLocation.CENTER_TORSO);
  store.getState().setConfiguration(MechConfiguration.TRIPOD);
  expect(mountOf(store, DAMPER)).toMatchObject({
    criticalSlots: 8,
    location: undefined,
  });
  expect(getSlotParts(mountOf(store, DAMPER))).toEqual([]);
});

it('puts Talons in both legs', () => {
  const store = newMech();
  expect(
    store
      .getState()
      .addEquipmentAtLocation(item('talons'), MechLocation.LEFT_LEG).success,
  ).toBe(true);
  expect(filled(store, 'talons')).toEqual([
    MechLocation.LEFT_LEG,
    MechLocation.LEFT_LEG,
    MechLocation.RIGHT_LEG,
    MechLocation.RIGHT_LEG,
  ]);
});

// MiscType.java:660-666,10126-10135 and TestMek.java:1095-1102.
describe("an IndustrialMech's own equipment", () => {
  const SEALING = 'environmental-sealing-mech';
  const CONTAINER = 'cargo-container-10-tons';

  it('seals every location at a tenth of the tonnage', () => {
    const store = newMech();
    store.getState().setInternalStructureType(InternalStructureType.INDUSTRIAL);
    expect(
      store.getState().addEquipmentAtLocation(item(SEALING), MechLocation.HEAD)
        .success,
    ).toBe(true);
    expect(mountOf(store, SEALING)).toMatchObject({
      weight: 5,
      criticalSlots: 8,
    });
    expect(filled(store, SEALING)).toEqual(
      [...EVERY_LOCATION_BUT_HEAD, MechLocation.HEAD].sort(),
    );
    store.getState().setTonnage(35);
    expect(mountOf(store, SEALING).weight).toBe(3.5);

    const saved = serializeCustomUnitState(store.getState(), {
      id: 'sealed',
      chassis: 'Sealed',
      variant: 'T',
      era: Era.DARK_AGE,
    });
    const again = new UnitLoaderService().mapToUnitState({ ...saved }, false);
    expect(
      again.equipment.filter((e) => e.equipmentId === SEALING),
    ).toMatchObject([{ weight: 3.5, criticalSlots: 8 }]);
    expect(again.bvContext?.sourceOnlySlots ?? []).toEqual([]);
  });

  it('carries a ten ton container in one slot', () => {
    const store = newMech();
    store.getState().setInternalStructureType(InternalStructureType.INDUSTRIAL);
    store
      .getState()
      .addEquipmentAtLocation(item(CONTAINER), MechLocation.LEFT_TORSO);
    expect(mountOf(store, CONTAINER)).toMatchObject({
      weight: 10,
      criticalSlots: 1,
      location: MechLocation.LEFT_TORSO,
    });
  });

  it.each([SEALING, CONTAINER])('refuses %s on another frame', (id) => {
    const store = newMech();
    expect(
      store
        .getState()
        .addEquipmentAtLocation(item(id), MechLocation.LEFT_TORSO),
    ).toEqual({
      success: false,
      error: 'Only an IndustrialMech can mount this equipment.',
    });
  });

  it.each([
    [SEALING, InternalStructureType.STANDARD, 1],
    [SEALING, InternalStructureType.INDUSTRIAL, 0],
    [CONTAINER, InternalStructureType.STANDARD, 0],
  ])('checks %s on a frame of %s structure', (id, structure, errors) => {
    const store = newMech();
    store.getState().setInternalStructureType(structure);
    store.getState().addEquipment(item(id));
    const unit = projectMechValidation(store.getState(), {
      totalStructuralWeight: 20,
      equipmentRegistryReady: true,
      equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
    });
    expect(
      validateUnit(unit).results.flatMap((result) =>
        result.ruleId === 'VAL-BM-020' ? result.errors : [],
      ),
    ).toHaveLength(errors);
  });
});
