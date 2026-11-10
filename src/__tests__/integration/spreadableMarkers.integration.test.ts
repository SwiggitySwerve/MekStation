import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildCriticalSlotsFromEquipment } from '@/components/customizer/tabs/PreviewTab.builders';
import {
  projectEditableMech,
  buildEditableMechBVInput,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { UnitLoaderService } from '@/services/units/unitLoaderService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import { Era } from '@/types/temporal/Era';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import puma from '../../../public/data/units/battlemechs/3-succession-wars/advanced/Puma A.json';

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
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});
const loader = new UnitLoaderService();
const load = () => loader.mapToUnitState({ ...puma, isOmni: true }, true);
const markers = (equipment: readonly IMountedEquipmentInstance[]) =>
  equipment.filter((e) => e.category === EquipmentCategory.STRUCTURAL);
const cells = (item: IMountedEquipmentInstance) =>
  getSlotParts(item)
    .flatMap((p) => p.slots.map((slot) => `${p.location}[${slot}]`))
    .sort();
// Pinned Java 48fcb2f64, MtfFile.java:1054-1066 shares one fixed Mounted per type.
const expected = {
  'Clan Endo Steel': {
    [L.CENTER_TORSO]: [11],
    [L.RIGHT_TORSO]: [5],
    [L.LEFT_TORSO]: [5],
    [L.RIGHT_LEG]: [4, 5],
    [L.LEFT_LEG]: [4, 5],
  },
  'Clan Ferro-Fibrous': {
    [L.HEAD]: [3],
    [L.RIGHT_TORSO]: [6, 7],
    [L.LEFT_TORSO]: [6, 7],
    [L.RIGHT_ARM]: [10],
    [L.LEFT_ARM]: [10],
  },
};
const expectedCells = (parts: Record<string, number[]>) =>
  Object.entries(parts)
    .flatMap(([loc, slots]) => slots.map((slot) => `${loc}[${slot}]`))
    .sort();
const grouped = () =>
  Object.entries(expected).map(
    ([name, allocation]): IMountedEquipmentInstance => {
      const parts = Object.entries(allocation).map(([location, slots]) => ({
        location: location as L,
        slots,
      }));
      return {
        instanceId: name,
        equipmentId: `${name === 'Clan Endo Steel' ? 'internal-structure-slot' : 'armor-slot'}-${name}`,
        name,
        category: EquipmentCategory.STRUCTURAL,
        weight: 0,
        heat: 0,
        criticalSlots: 7,
        techBase: TechBase.CLAN,
        isRemovable: false,
        isOmniPodMounted: false,
        isRearMounted: false,
        ...parts[0],
        spreadSlots: parts.slice(1),
      };
    },
  );
const save = (state: ReturnType<typeof load>) =>
  serializeCustomUnitState(state, {
    id: 'puma-marker-proof',
    chassis: state.chassis,
    variant: state.model,
    era: Era.CLAN_INVASION,
  });
it('recovers exactly two fixed spreadable Puma mounts owning all fourteen Java cells', () => {
  const state = load();
  const mounts = markers(state.equipment);
  expect(mounts).toHaveLength(2);
  for (const mount of mounts) {
    expect(cells(mount)).toEqual(
      expectedCells(expected[mount.name as keyof typeof expected]),
    );
    expect(mount).toMatchObject({
      criticalSlots: 7,
      isRemovable: false,
      isOmniPodMounted: false,
    });
  }
});
it('saves two marker records and cold reopens them as two, without rewriting any cells', () => {
  const state = load();
  const input = {
    ...state,
    equipment: [
      ...state.equipment.filter(
        (e) => e.category !== EquipmentCategory.STRUCTURAL,
      ),
      ...grouped(),
    ],
  };
  const saved = save(input);
  const markerRecords = saved.equipment.filter(
    (e) =>
      e.id.startsWith('armor-slot-') ||
      e.id.startsWith('internal-structure-slot-'),
  );
  expect(markerRecords).toHaveLength(2);
  const reopened = loader.mapToUnitState(parseUnit(saved), false);
  expect(markers(reopened.equipment)).toHaveLength(2);
  expect(
    markers(reopened.equipment)
      .map((e) => [e.name, cells(e)])
      .sort(),
  ).toEqual(
    grouped()
      .map((e) => [e.name, cells(e)])
      .sort(),
  );
  expect(save(reopened).criticalSlots).toEqual(saved.criticalSlots);
});
it('previews every spread cell and carries the same allocation into the BV projection', () => {
  const state = { ...load(), equipment: grouped(), bvContext: undefined };
  const preview = buildCriticalSlotsFromEquipment(
    state.equipment,
    state.configuration,
    state.engineType,
    state.gyroType,
    state.armActuators,
    state.cockpitType,
  );
  for (const m of grouped())
    for (const p of getSlotParts(m))
      for (const s of p.slots)
        expect(preview[p.location][s]?.content).toBe(m.name);
  const input = buildEditableMechBVInput(projectEditableMech(state, 6));
  for (const m of grouped())
    for (const p of getSlotParts(m))
      for (const s of p.slots)
        expect(
          input.criticalSlots?.[p.location.toUpperCase().replace(/ /g, '_')]?.[
            s
          ],
        ).toBe(m.name);
});
it('does not reject a spreadable marker with noncontiguous slots', () => {
  const state = load();
  const m = {
    ...grouped()[0],
    location: L.LEFT_ARM,
    slots: [4, 6],
    spreadSlots: [{ location: L.RIGHT_ARM, slots: [4, 6, 8, 9, 10] }],
  };
  expect(
    getEquipmentSlotIssues(
      [m],
      state.configuration,
      state.engineType,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
    ),
  ).toEqual([]);
});
it('material edits replace one complete mount and its cells, and save the two-record shape', () => {
  const store = createUnitStore({
    ...load(),
    isOmni: false,
    equipment: [
      ...load().equipment.filter(
        (e) => e.category !== EquipmentCategory.STRUCTURAL,
      ),
      ...grouped(),
    ],
  });
  store
    .getState()
    .setInternalStructureType(InternalStructureType.ENDO_COMPOSITE);
  store.getState().setArmorType(ArmorTypeEnum.LIGHT_FERRO);
  const changed = store.getState();
  const mounts = markers(changed.equipment);
  expect(mounts).toHaveLength(2);
  expect(mounts.map((m) => m.criticalSlots).sort()).toEqual([7, 7]);
  const saved = save(changed);
  expect(
    saved.equipment.filter(
      (e) =>
        e.id.startsWith('armor-slot-') ||
        e.id.startsWith('internal-structure-slot-'),
    ),
  ).toHaveLength(2);
  expect(JSON.stringify(saved.criticalSlots)).not.toContain('Clan Endo Steel');
  expect(JSON.stringify(saved.criticalSlots)).not.toContain(
    'Clan Ferro-Fibrous',
  );
  expect(
    markers(loader.mapToUnitState(parseUnit(saved), false).equipment),
  ).toHaveLength(2);
});
it('configuration markers cannot be removed by any editor removal command', () => {
  const store = createUnitStore({
    ...load(),
    equipment: [
      ...load().equipment.filter(
        (e) => e.category !== EquipmentCategory.STRUCTURAL,
      ),
      ...grouped(),
    ],
  });
  for (const m of grouped()) store.getState().removeEquipment(m.instanceId);
  store.getState().clearAllEquipment();
  expect(markers(store.getState().equipment)).toEqual(grouped());
});

it.each([ArmorTypeEnum.FERRO_FIBROUS_IS, ArmorTypeEnum.STEALTH])(
  'allocates an edited %s as one complete spreadable mount',
  (type) => {
    const store = createUnitStore({ ...load(), isOmni: false });
    if (type === ArmorTypeEnum.STEALTH)
      store.getState().setInternalStructureType(InternalStructureType.STANDARD);
    store.getState().setArmorType(type);
    const state = store.getState();
    const armor = markers(state.equipment).filter((m) =>
      m.equipmentId.startsWith('armor-slot-'),
    );
    expect(armor).toHaveLength(1);
    expect(cells(armor[0])).toHaveLength(
      type === ArmorTypeEnum.STEALTH ? 12 : 14,
    );
    expect(
      getEquipmentSlotIssues(
        armor,
        state.configuration,
        state.engineType,
        state.gyroType,
        state.armActuators,
        state.cockpitType,
      ),
    ).toEqual([]);
    if (type === ArmorTypeEnum.STEALTH)
      expect(getSlotParts(armor[0]).map((p) => p.slots.length)).toEqual([
        2, 2, 2, 2, 2, 2,
      ]);
    const reopened = loader.mapToUnitState(parseUnit(save(state)), false);
    expect(
      markers(reopened.equipment)
        .map((m) => [m.name, cells(m)])
        .sort(),
    ).toEqual(
      markers(state.equipment)
        .map((m) => [m.name, cells(m)])
        .sort(),
    );
  },
);
it('never hydrates saved markers as removable or pod mounted', () => {
  const state = { ...load(), equipment: grouped() };
  const saved = save(state);
  const reopened = loader.mapToUnitState(
    {
      ...saved,
      equipment: saved.equipment.map((e) => ({
        ...e,
        isRemovable: true,
        isOmniPodMounted: true,
      })),
    },
    false,
  );
  expect(markers(reopened.equipment)).toHaveLength(2);
  for (const m of markers(reopened.equipment))
    expect(m).toMatchObject({ isRemovable: false, isOmniPodMounted: false });
});

it('keeps an over-capacity material edit wholly pending across save, without silently shrinking it', () => {
  const store = createUnitStore({ ...load(), isOmni: false });
  store.getState().setArmorType(ArmorTypeEnum.STEALTH);
  const state = store.getState();
  const mount = markers(state.equipment).find((m) =>
    m.equipmentId.startsWith('armor-slot-'),
  )!;
  expect(mount.criticalSlots).toBe(12);
  expect(cells(mount)).toEqual([]);
  const reopened = loader.mapToUnitState(parseUnit(save(state)), false);
  const after = markers(reopened.equipment).find((m) =>
    m.equipmentId.startsWith('armor-slot-'),
  )!;
  expect(after.criticalSlots).toBe(12);
  expect(cells(after)).toEqual([]);
});

it('preserves the ordinary equipment projection fallback for explicit empty and absent slot lists', () => {
  const original = load();
  const equipment = original.equipment.find(
    (e) => e.equipmentId === 'clan-flamer',
  )!;
  for (const slots of [[], undefined]) {
    const state = {
      ...original,
      bvContext: undefined,
      equipment: [
        { ...equipment, location: L.LEFT_ARM, slots, criticalSlots: 3 },
      ],
    };
    const input = buildEditableMechBVInput(projectEditableMech(state, 6));
    expect(input.criticalSlots?.LEFT_ARM).toHaveLength(
      slots === undefined ? 3 : 1,
    );
  }
});
