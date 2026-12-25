import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { adoptRosterUnitReference } from '@/lib/campaign/authority/campaignAdoptedUnitReference';
import {
  buildEditableMechProjectionInput,
  buildEditableMechBVInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customCombatVersionReader } from '@/services/units/customCombatVersionReader';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import {
  byPosition,
  draftBeforeFrameSlots,
  sourceOnly,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotSave.test-support';
import { getCriticalSlotsForLocation } from '@/services/units/unitLoaderService/criticalSlotGrid';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { getVersionRepository } from '@/services/units/VersionRepository';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { MechLocation } from '@/types/construction';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { getUnitLibraryFingerprint } from '@/unit-editor/unitEditSnapshot';
import { UNIT_TEMPLATES } from '@/unit-editor/unitTemplates';
import { calculateWalkMP } from '@/utils/construction/engineCalculations';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';

import crewCells from '../../../../../e2e/fixtures/mech-crew-save-losses.json';
import {
  open,
  save as saveTab,
  writes,
} from './unitLibraryIdentity.test-support';

function editor(tabId: string) {
  const store = getUnitStore(tabId);
  if (!store) throw new Error(`no editor for ${tabId}`);
  return store;
}

function equipment(id: string) {
  const item = getEquipmentLookupService().getById(id);
  if (!item) throw new Error(`${id} missing from the catalog`);
  return item;
}

type Placement = {
  equipmentId: string;
  location?: string;
  slots?: readonly number[];
};
const sorted = (rows: readonly Placement[]) =>
  [...rows].sort((a, b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'),
  );

/** Installed equipment by identity and placement; instance ids are per-session. */
function placements(state: UnitState) {
  return sorted(
    state.equipment.map((mount) => ({
      equipmentId: mount.equipmentId,
      location: mount.location,
      slots: mount.slots,
    })),
  );
}

async function save(tabId: string) {
  const outcome = await saveTab(tabId, 'WBR-1');
  if (outcome.kind !== 'saved') throw new Error(JSON.stringify(outcome));
  return outcome;
}

async function reopen(libraryId: string) {
  const entry = (await customUnitApiService.list()).find(
    (item) => item.id === libraryId,
  );
  if (!entry) throw new Error('Library entry missing');
  return (await open(mapCustomUnitIndexEntry(entry), 'custom')).id;
}

/** A new 50-ton design with two copies of one weapon in the left arm and one in the right torso. */
function createDesign() {
  const tabId = useTabManagerStore
    .getState()
    .createTab(UNIT_TEMPLATES.find((t) => t.tonnage === 50)!);
  const state = editor(tabId).getState();
  for (const location of [
    MechLocation.LEFT_ARM,
    MechLocation.LEFT_ARM,
    MechLocation.RIGHT_TORSO,
  ]) {
    const added = state.addEquipmentAtLocation(
      equipment('medium-laser'),
      location,
    );
    if (!added.success) throw new Error(added.error);
  }
  return tabId;
}

const ARM_PAIR = [
  { equipmentId: 'medium-laser', location: MechLocation.LEFT_ARM, slots: [4] },
  { equipmentId: 'medium-laser', location: MechLocation.LEFT_ARM, slots: [5] },
  {
    equipmentId: 'medium-laser',
    location: MechLocation.RIGHT_TORSO,
    slots: [0],
  },
];

async function openCatalogMech(id: string) {
  const entries = await getCanonicalUnitService().getIndex({
    family: 'battlemechs',
    strict: true,
  });
  const entry = entries.find((row) => row.id === id);
  if (!entry) throw new Error(`Missing catalog design ${id}`);
  return open(entry, 'canonical');
}

it.each(['locust-lct-1l', 'commando-com-2d'])(
  'assigns the saved %s revision with the exact reopened installations',
  async (id) => {
    const tab = await openCatalogMech(id);
    const original = placements(editor(tab.id).getState());
    expect(original.length).toBeGreaterThan(0);
    await save(tab.id);
    const [entry] = await customUnitApiService.list();
    const state = editor(await reopen(entry.id)).getState();
    expect(placements(state)).toEqual(original);
    expect(state.armorAllocation).toEqual(
      editor(tab.id).getState().armorAllocation,
    );
    expect(state.bvContext?.types.era).toEqual(
      editor(tab.id).getState().bvContext?.types.era,
    );
    const result = adoptRosterUnitReference({
      projection: {
        unitId: 'copy-1',
        unitName: state.name,
        chassisVariant: state.model,
        unitSource: 'custom',
        unitRef: entry.id,
        sourceVersion: 1,
        readiness: 'Ready',
      },
      adoptedAt: '3025-01-01T00:00:00Z',
      resolveCustomUnit: getUnitRepository().getById,
      resolveCustomUnitVersion: getVersionRepository().getVersion,
    });
    if (result.kind !== 'adopted') throw new Error(result.reason);
    const assigned = result.reference.customization;
    expect(assigned?.criticalSlots).toEqual(
      state.bvContext?.source.criticalSlots,
    );
    expect(assigned?.equipment).toEqual(state.bvContext?.source.equipment);
  },
);

it.each([
  ['hachiwara-hca-6p', 'PPC Capacitor'],
  ['quasimodo-qsm-3d', 'Blue Shield Particle Field Damper'],
  ['daedalus-dad-4a', 'Supercharger'],
  ['ryoken-iii-xp-b', 'Supercharger (OMNIPOD)'],
])(
  'keeps read-only positions on %s through a role edit and resave',
  async (id, token) => {
    const tab = await openCatalogMech(id);
    const state = editor(tab.id).getState();
    const source = state.bvContext!.source.criticalSlots;
    const cells = (value: typeof source) =>
      Object.values(MechLocation).flatMap((location) =>
        (getCriticalSlotsForLocation(value, location) ?? []).flatMap(
          (entry, slot) =>
            entry === token || entry === 'Triple Strength Myomer'
              ? [`${location}:${slot}:${entry}`]
              : [],
        ),
      );
    const expected = cells(source);
    expect(expected.some((cell) => cell.endsWith(token))).toBe(true);
    state.setRole('Scout');
    await save(tab.id);
    const [entry] = await customUnitApiService.list();
    const one = await reopen(entry.id);
    expect(
      cells(editor(one).getState().bvContext!.source.criticalSlots),
    ).toEqual(expected);
    await save(one);
    expect(
      cells(
        editor(await reopen(entry.id)).getState().bvContext!.source
          .criticalSlots,
      ),
    ).toEqual(expected);
  },
);

function bvInput(state: UnitState) {
  return buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      calculateWalkMP(state.engineRating, state.tonnage, state.cockpitType),
    ),
  );
}

it.each(['dasher-ii-4', 'caesar-ces-5d', 'quickdraw-qkd-8x'])(
  'keeps the BV inputs of %s equivalent through an unedited library save',
  async (id) => {
    const tab = await openCatalogMech(id);
    const before = bvInput(editor(tab.id).getState());
    await save(tab.id);
    const [entry] = await customUnitApiService.list();
    const after = bvInput(editor(await reopen(entry.id)).getState());
    const bv = (input: typeof before) => calculateUnitBV(input, input.id).bv;
    if (id === 'quickdraw-qkd-8x') {
      expect(
        getCriticalSlotsForLocation(
          after.criticalSlots,
          MechLocation.HEAD,
        )?.slice(2, 5),
      ).toEqual(['PPC (T)', 'PPC (T)', 'PPC (T)']);
    }
    expect(bv(after)).toBe(bv(before));
  },
);

it.each(Object.keys(crewCells.units) as (keyof typeof crewCells.units)[])(
  'retains all previously lost crew-design positions on %s',
  async (id) => {
    const tab = await openCatalogMech(id);
    const store = editor(tab.id);
    const expected = crewCells.units[id].entries;
    expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
    expect(
      byPosition(sourceOnly(draftBeforeFrameSlots(store.getState()))),
    ).toEqual(byPosition(expected as IUnrecoveredCriticalSlot[]));
    await save(tab.id);
    const [entry] = await customUnitApiService.list();
    const saved = editor(await reopen(entry.id)).getState().bvContext!.source;
    for (const cell of expected)
      expect(saved.criticalSlots?.[cell.location]?.[cell.slot]).toBe(cell.text);
  },
);

it('refuses a frame change until its incompatible source markers are replaced', async () => {
  const tab = await openCatalogMech('triskelion-trk-4v');
  const store = editor(tab.id);
  store.setState(draftBeforeFrameSlots(store.getState()));
  store.getState().setTonnage(105);
  await expect(saveTab(tab.id, 'TRK-4V')).resolves.toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('layout'),
  });
  expect(writes).toEqual([]);
  store.getState().setInternalStructureType(InternalStructureType.STANDARD);
  store.getState().setArmorType(ArmorTypeEnum.STANDARD);
  await save(tab.id);
  const [entry] = await customUnitApiService.list();
  const saved = editor(await reopen(entry.id)).getState();
  expect(saved.tonnage).toBe(105);
  expect(saved.bvContext?.sourceOnlySlots ?? []).toEqual([]);
});

it('removes superseded structure markers without dropping other cells', async () => {
  const tab = await openCatalogMech('hachiwara-hca-6p');
  const state = editor(tab.id).getState();
  expect(
    Object.values(state.bvContext!.source.criticalSlots!).flat(),
  ).toContain('IS Endo Steel');
  state.setInternalStructureType(InternalStructureType.STANDARD);
  await save(tab.id);
  const [entry] = await customUnitApiService.list();
  const saved = editor(await reopen(entry.id)).getState();
  const tokens = Object.values(saved.bvContext!.source.criticalSlots!).flat();
  expect(tokens).not.toContain('IS Endo Steel');
  expect(tokens).toContain('PPC Capacitor');
});

it('refuses an edit that overlaps a read-only position', async () => {
  const tab = await openCatalogMech('hachiwara-hca-6p');
  const store = editor(tab.id);
  const state = store.getState();
  const item = state.equipment.find(
    (mount) => mount.isRemovable && mount.criticalSlots === 1,
  )!;
  state.updateEquipmentLocation(item.instanceId, MechLocation.LEFT_ARM, [5]);
  expect(store.getState().equipment).toEqual(state.equipment);
  // A stored draft can still hold such an overlap, so saving checks it too.
  store.setState({
    equipment: state.equipment.map((mount) =>
      mount.instanceId === item.instanceId
        ? { ...mount, location: MechLocation.LEFT_ARM, slots: [5] }
        : mount,
    ),
  });
  await expect(saveTab(tab.id, 'HCA-6P')).resolves.toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('PPC Capacitor at Left Arm, slot 6'),
  });
  expect(writes).toEqual([]);
});

it('refuses to retain old read-only jump jets after jump movement is removed', async () => {
  const tab = await openCatalogMech('dasher-ii-4');
  const store = editor(tab.id);
  expect(store.getState().jumpMP).toBeGreaterThan(0);
  store.getState().setJumpMP(0);
  expect(store.getState().jumpMP).toBe(0);
  expect(() => getUnitLibraryFingerprint(store.getState())).not.toThrow();
  await expect(saveTab(tab.id, '4')).resolves.toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('jump movement'),
  });
  expect(writes).toEqual([]);
});

it('refuses a second installation over a read-only enhancement', async () => {
  const tab = await openCatalogMech('daedalus-dad-4a');
  editor(tab.id).getState().setEnhancement(MovementEnhancementType.TSM);
  await expect(saveTab(tab.id, 'DAD-4A')).resolves.toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('enhancement'),
  });
  expect(writes).toEqual([]);
  expect(getUnitStore(tab.id)).toBeDefined();
});

describe('a player-created design', () => {
  it('keeps distinct copies of one weapon at their placements through save and a fresh reopen', async () => {
    const tabId = createDesign();
    const created = editor(tabId).getState();
    expect(placements(created)).toEqual(ARM_PAIR);

    const first = await save(tabId);
    expect(first.version).toBe(1);
    const [entry] = await customUnitApiService.list();
    const libraryId = entry.id;
    expect(libraryId).not.toBe(tabId);

    const reopenedId = await reopen(libraryId);
    expect(reopenedId).not.toBe(tabId);
    const reopened = editor(reopenedId).getState();
    expect(placements(reopened)).toEqual(ARM_PAIR);
    expect(new Set(reopened.equipment.map((m) => m.instanceId)).size).toBe(3);
    expect(reopened.librarySave).toMatchObject({ id: libraryId, version: 1 });
    // The receipt is the library identity; the unit is never its own original.
    expect(reopened.sourceDefinition).toBeUndefined();
    expect(reopened.isModified).toBe(false);
  });

  it('writes the same design on first save and unedited resave', async () => {
    const tabId = createDesign();
    await save(tabId);
    const [{ id: libraryId }] = await customUnitApiService.list();
    // Compare the actual library documents. Receipts also support older
    // drafts whose fingerprints omit implicit fixed cells.
    async function storedDesign() {
      const record = await customUnitApiService.getById(libraryId);
      if (!record) throw new Error('Saved design missing');
      const {
        currentVersion,
        createdAt,
        updatedAt,
        sourceDefinition,
        ...design
      } = record;
      return design;
    }
    const first = await storedDesign();
    await save(await reopen(libraryId));
    expect(await storedDesign()).toEqual(first);
    expect(first.criticalSlots).toMatchObject({
      [MechLocation.HEAD]: expect.arrayContaining(['Cockpit']),
      [MechLocation.CENTER_TORSO]: expect.arrayContaining(['Gyro']),
      [MechLocation.LEFT_LEG]: expect.arrayContaining(['Hip']),
      [MechLocation.RIGHT_LEG]: expect.arrayContaining(['Hip']),
    });
  });

  it('keeps a link to the selected copy through a move and two saves', async () => {
    const tabId = useTabManagerStore
      .getState()
      .createTab(UNIT_TEMPLATES.find((t) => t.tonnage === 50)!);
    const store = editor(tabId);
    for (const id of ['ac-5', 'ac-5-ammo', 'ac-5-ammo']) {
      const added = store
        .getState()
        .addEquipmentAtLocation(equipment(id), MechLocation.RIGHT_TORSO);
      if (!added.success) throw new Error(added.error);
    }
    const [weapon, first, second] = store.getState().equipment;
    expect(first.equipmentId).toBe(second.equipmentId);
    store.getState().linkAmmo(weapon.instanceId, second.instanceId);
    await save(tabId);
    const [{ id }] = await customUnitApiService.list();
    const reopenedId = await reopen(id);
    const reopened = editor(reopenedId).getState();
    const linked = reopened.equipment.find(
      (item) => item.instanceId === reopened.equipment[0].linkedAmmoId,
    );
    expect(linked?.slots).toEqual(second.slots);
    if (!linked) throw new Error('Missing link after reopen');
    reopened.updateEquipmentLocation(
      linked.instanceId,
      MechLocation.LEFT_TORSO,
      [0],
    );
    await save(reopenedId);
    const lastId = await reopen(id);
    const last = editor(lastId);
    const final = last.getState().equipment;
    expect(
      final.find((item) => item.instanceId === final[0].linkedAmmoId),
    ).toMatchObject({ location: MechLocation.LEFT_TORSO, slots: [0] });
    last.getState().removeEquipment(final[0].linkedAmmoId!);
    expect(last.getState().equipment[0].linkedAmmoId).toBeUndefined();
    await save(lastId);
    const remaining = editor(await reopen(id)).getState().equipment;
    expect(remaining).toHaveLength(2);
    expect(remaining[0].linkedAmmoId).toBeUndefined();
    expect(remaining[1].slots).toEqual(first.slots);
  });

  // Two fixed AC/5s: one linked to fixed ammo, one to pod ammo. Removing the
  // pod ammo and installing a new copy where it was must not retarget the
  // second weapon to that new copy on reopen, nor drop the first link.
  it.each(['clearAllEquipment', 'resetChassis'] as const)(
    'never retargets a fixed weapon to a re-added copy after %s removes its pod ammo',
    async (removal) => {
      const tabId = useTabManagerStore
        .getState()
        .createTab(UNIT_TEMPLATES.find((t) => t.tonnage === 50)!);
      for (const id of ['ac-5', 'ac-5', 'ac-5-ammo', 'ac-5-ammo']) {
        const added = editor(tabId)
          .getState()
          .addEquipmentAtLocation(equipment(id), MechLocation.RIGHT_TORSO);
        if (!added.success) throw new Error(added.error);
      }
      const [w1, w2, kept, pod] = editor(tabId).getState().equipment;
      editor(tabId).getState().linkAmmo(w1.instanceId, kept.instanceId);
      editor(tabId).getState().linkAmmo(w2.instanceId, pod.instanceId);
      await save(tabId);
      const [{ id }] = await customUnitApiService.list();

      const store = editor(await reopen(id));
      const linksBySlot = () => {
        const mounts = store.getState().equipment;
        return mounts
          .filter((item) => item.equipmentId === 'ac-5')
          .map((item) =>
            item.linkedAmmoId === undefined
              ? undefined
              : (mounts.find((m) => m.instanceId === item.linkedAmmoId)
                  ?.slots ?? `dangling ${item.linkedAmmoId}`),
          );
      };
      expect(linksBySlot()).toEqual([kept.slots, pod.slots]);
      const podAmmo = store
        .getState()
        .equipment.find((item) => item.slots?.[0] === pod.slots?.[0])!;
      store.getState().setIsOmni(true);
      store.getState().setEquipmentPodMounted(podAmmo.instanceId, true);
      store.getState()[removal]();
      expect(store.getState().equipment).toHaveLength(3);
      if (removal === 'clearAllEquipment')
        expect(linksBySlot()).toEqual([kept.slots, undefined]);

      const readded = store
        .getState()
        .addEquipmentAtLocation(
          equipment('ac-5-ammo'),
          MechLocation.RIGHT_TORSO,
        );
      if (!readded.success) throw new Error(readded.error);
      await save(store.getState().id);
      expect(
        (await customUnitApiService.getById(id))?.equipment?.filter(
          (item) =>
            item &&
            typeof item === 'object' &&
            'linkedAmmo' in item &&
            item.linkedAmmo !== undefined,
        ),
      ).toHaveLength(1);
      const final = editor(await reopen(id)).getState().equipment;
      expect(final).toHaveLength(4);
      const ac5 = final.filter((item) => item.equipmentId === 'ac-5');
      expect(
        final.find((m) => m.instanceId === ac5[0].linkedAmmoId)?.slots,
      ).toEqual(kept.slots);
      expect(ac5[1].linkedAmmoId).toBeUndefined();
    },
  );

  it('moves only the one copy an explicit edit moves', async () => {
    await save(createDesign());
    const [{ id: libraryId }] = await customUnitApiService.list();
    const tabId = await reopen(libraryId);
    const state = editor(tabId).getState();
    const second = state.equipment.find(
      (m) => m.location === MechLocation.LEFT_ARM && m.slots?.[0] === 5,
    )!;
    state.updateEquipmentLocation(
      second.instanceId,
      MechLocation.RIGHT_ARM,
      [4],
    );
    const edited = editor(tabId).getState();
    const expected = sorted([
      ARM_PAIR[0],
      ARM_PAIR[2],
      {
        equipmentId: 'medium-laser',
        location: MechLocation.RIGHT_ARM,
        slots: [4],
      },
    ]);
    expect(placements(edited)).toEqual(expected);

    expect((await save(tabId)).version).toBe(2);
    expect(await customUnitApiService.list()).toHaveLength(1);
    const assigned = await customUnitApiService.getVersion(libraryId, 1);
    expect(assigned?.data.id).toBe(libraryId);
    expect(assigned?.data.equipment).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          location: MechLocation.LEFT_ARM,
          slots: [5],
        }),
      ]),
    );

    const reopened = editor(await reopen(libraryId)).getState();
    expect(placements(reopened)).toEqual(expected);
    expect(getUnitLibraryFingerprint(reopened)).toBe(
      getUnitLibraryFingerprint(editor(tabId).getState()),
    );
    expect(reopened.librarySave).toMatchObject({ id: libraryId, version: 2 });
  });

  it('adapts the library revision through the real version route after a later save', async () => {
    await save(createDesign());
    const [{ id }] = await customUnitApiService.list();
    const state = editor(await reopen(id)).getState();
    const torso = state.equipment.find(
      (m) => m.location === MechLocation.RIGHT_TORSO,
    )!;
    state.removeEquipment(torso.instanceId);
    await save(state.id);

    for (const [revision, count] of [
      [1, 3],
      [2, 2],
    ] as const) {
      const adapted = await adaptUnit(
        id,
        {},
        customCombatVersionReader(revision),
      );
      expect(adapted?.customUnitDefinition?.id).toBe(id);
      expect(adapted?.customUnitDefinition?.equipment).toHaveLength(count);
    }
    await expect(
      adaptUnit(id, {}, customCombatVersionReader(3)),
    ).rejects.toThrow(/version 3/);
    for (const malformed of ['1x', '1.5', '9007199254740993']) {
      const response = await fetch(
        `/api/units/custom/${id}/versions/${malformed}`,
      );
      expect(response.status).toBe(400);
    }
    expect(writes).toEqual(['POST', 'PUT']);
  });

  it('keeps a removed copy removed and the library identity through reopen and an unedited resave', async () => {
    const createdId = createDesign();
    await save(createdId);
    const [{ id: libraryId }] = await customUnitApiService.list();
    const tabId = await reopen(libraryId);
    const torso = editor(tabId)
      .getState()
      .equipment.find((m) => m.location === MechLocation.RIGHT_TORSO)!;
    editor(tabId).getState().removeEquipment(torso.instanceId);
    const remaining = ARM_PAIR.slice(0, 2);
    expect(placements(editor(tabId).getState())).toEqual(remaining);
    expect((await save(tabId)).version).toBe(2);

    const againId = await reopen(libraryId);
    const again = editor(againId).getState();
    expect(placements(again)).toEqual(remaining);
    expect((await save(againId)).version).toBe(3);

    const units = await customUnitApiService.list();
    expect(units.map((unit) => unit.id)).toEqual([libraryId]);
    const stored = await customUnitApiService.getById(libraryId);
    expect(stored).toMatchObject({ id: libraryId, currentVersion: 3 });
    const final = editor(await reopen(libraryId)).getState();
    expect(placements(final)).toEqual(remaining);
    expect(final.librarySave).toMatchObject({ id: libraryId, version: 3 });
    expect(final.sourceDefinition).toBeUndefined();
    expect(stored?.sourceDefinition).toBeUndefined();
    for (const editorId of [createdId, tabId, againId, final.id])
      expect(JSON.stringify(stored)).not.toContain(editorId);
  });
});
