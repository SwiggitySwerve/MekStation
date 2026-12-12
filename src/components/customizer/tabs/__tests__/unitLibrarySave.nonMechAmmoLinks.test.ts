import type { TabInfo } from '@/stores/useTabManagerStore';
import type { IEquipmentItem } from '@/types/equipment';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import {
  getCanonicalUnitService,
  resetCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { getAerospaceStore } from '@/stores/aerospaceStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { getVehicleStore } from '@/stores/vehicleStoreRegistry';
import { UnitContract } from '@/types/contracts';

import { clearSaveFamilies } from './saveStateFamilies.test-support';
import { open, save } from './unitLibraryIdentity.test-support';

/** The mount and action surface the vehicle and aerospace editors share. */
type Mount = {
  readonly id: string;
  readonly equipmentId: string;
  readonly location: string;
  readonly linkedAmmoId?: string;
};
type LinkEditor = {
  getState(): {
    readonly equipment: readonly Mount[];
    addEquipment(item: IEquipmentItem): string;
    removeEquipment(instanceId: string): void;
    linkAmmo(weapon: string, ammo: string | undefined): void;
  };
  setState(patch: { equipment: Mount[] }): void;
};

/**
 * Each design already carries a bin of the linked weapon's ammunition
 * (`sourceBin`, in its catalog spelling), so a link that lands on the wrong
 * copy is visible.
 */
const CASES: ReadonlyArray<{
  family: UnitFamily;
  id: string;
  weapon: string;
  ammo: string;
  sourceBin: string;
  editor(tabId: string): LinkEditor;
}> = [
  {
    family: 'vehicles',
    id: 'manticore-heavy-tank',
    weapon: 'srm-6',
    ammo: 'ammo-srm-6',
    sourceBin: 'ammo-srm-6',
    editor: (tabId) => getVehicleStore(tabId) as unknown as LinkEditor,
  },
  {
    family: 'aerospace',
    id: 'shilone-sl-17',
    weapon: 'lrm-20',
    ammo: 'ammo-lrm-20',
    sourceBin: 'is-ammo-lrm-20',
    editor: (tabId) => getAerospaceStore(tabId) as unknown as LinkEditor,
  },
];

/** Drop every editor store, tab, draft and repository cache; keep the database. */
async function coldReopen(customId: string): Promise<TabInfo> {
  clearSaveFamilies();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
  localStorage.clear();
  resetUnitRepository();
  resetVersionRepository();
  resetCanonicalUnitService();
  const listed = (await customUnitApiService.list()).find(
    (row) => row.id === customId,
  );
  if (!listed) throw new Error(`${customId} missing from the library`);
  return open(mapCustomUnitIndexEntry(listed), 'custom');
}

async function saved(tabId: string): Promise<void> {
  const outcome = await save(tabId, 'LNK-1');
  if (outcome.kind !== 'saved') throw new Error(JSON.stringify(outcome));
}

function weaponOf(equipment: readonly Mount[], weapon: string): Mount {
  const found = equipment.filter((m) => m.equipmentId === weapon);
  expect(found).toHaveLength(1);
  return found[0];
}

/** The linked installation's position, or why there is none. */
function linkTarget(equipment: readonly Mount[], weapon: string) {
  const link = weaponOf(equipment, weapon).linkedAmmoId;
  if (link === undefined) return 'unlinked';
  const index = equipment.findIndex((m) => m.id === link);
  return index < 0 ? 'dangling' : index;
}

/** The stored document's positional ammunition links, by family. */
async function storedTargets(id: string): Promise<unknown[]> {
  const raw = UnitContract.parse(await customUnitApiService.getById(id)) as {
    equipment?: readonly { linkedAmmo?: string }[];
    aerospaceEditor?: { mounts: readonly { linkedAmmoIndex?: number }[] };
  };
  return raw.aerospaceEditor
    ? raw.aerospaceEditor.mounts.map((m) => m.linkedAmmoIndex)
    : (raw.equipment ?? []).map((m) => m.linkedAmmo);
}

/** Catalog open, a new bin linked to the weapon, first save, cold reopen. */
async function linkedDesign(unit: (typeof CASES)[number]) {
  const entry = (
    await getCanonicalUnitService().getIndex({
      family: unit.family,
      strict: true,
    })
  ).find((row) => row.id === unit.id);
  if (!entry) throw new Error(`${unit.id} missing from the catalog`);
  const tab = await open(entry, 'canonical');
  // Opening a design is what loads the editor's equipment catalog.
  const ammo = getEquipmentLookupService().getById(unit.ammo);
  if (!ammo) throw new Error(`${unit.ammo} missing from the catalog`);
  const first = unit.editor(tab.id).getState();
  expect(
    first.equipment.filter((m) => m.equipmentId === unit.sourceBin).length,
  ).toBeGreaterThan(0);
  const bin = first.addEquipment(ammo);
  first.linkAmmo(weaponOf(first.equipment, unit.weapon).id, bin);
  const binIndex = unit
    .editor(tab.id)
    .getState()
    .equipment.findIndex((m) => m.id === bin);
  await saved(tab.id);
  const [listed] = await customUnitApiService.list();
  const reopened = await coldReopen(listed.id);
  return { libraryId: listed.id, reopened, ammo, binIndex };
}

describe.each(CASES)('$family $id ammunition links', (unit) => {
  it('keeps a link on its own copy through save and cold reopen', async () => {
    const { reopened, binIndex } = await linkedDesign(unit);
    const equipment = unit.editor(reopened.id).getState().equipment;
    expect(linkTarget(equipment, unit.weapon)).toBe(binIndex);
    expect(equipment[binIndex].equipmentId).toBe(unit.ammo);
  });

  it('clears the link when the editor removes the linked copy', async () => {
    const { libraryId, reopened, binIndex } = await linkedDesign(unit);
    const editor = unit.editor(reopened.id);
    editor.getState().removeEquipment(editor.getState().equipment[binIndex].id);
    expect(linkTarget(editor.getState().equipment, unit.weapon)).toBe(
      'unlinked',
    );
    await saved(reopened.id);
    expect((await storedTargets(libraryId)).filter(Boolean)).toEqual([]);
    const again = await coldReopen(libraryId);
    expect(
      linkTarget(unit.editor(again.id).getState().equipment, unit.weapon),
    ).toBe('unlinked');
  });

  it('never attaches a stale link to a replacement copy', async () => {
    const { libraryId, reopened, ammo, binIndex } = await linkedDesign(unit);
    // A save from before removal cleared links: the bin goes, its link stays.
    const editor = unit.editor(reopened.id);
    const stale = weaponOf(
      editor.getState().equipment,
      unit.weapon,
    ).linkedAmmoId;
    editor.setState({
      equipment: editor.getState().equipment.filter((m) => m.id !== stale),
    });
    await saved(reopened.id);

    // Cold reopen, then a same-type bin takes the removed bin's position.
    const replaced = await coldReopen(libraryId);
    const third = unit.editor(replaced.id);
    expect(linkTarget(third.getState().equipment, unit.weapon)).toBe(
      'dangling',
    );
    third.getState().addEquipment(ammo);
    expect(third.getState().equipment[binIndex].equipmentId).toBe(unit.ammo);
    await saved(replaced.id);
    expect((await storedTargets(libraryId))[binIndex]).toBeUndefined();

    // Reopen, an unedited repeat save, and reopen again.
    const fourth = await coldReopen(libraryId);
    expect(
      linkTarget(unit.editor(fourth.id).getState().equipment, unit.weapon),
    ).toBe('dangling');
    await saved(fourth.id);
    const fifth = await coldReopen(libraryId);
    const final = unit.editor(fifth.id).getState().equipment;
    expect(final[binIndex].equipmentId).toBe(unit.ammo);
    expect(linkTarget(final, unit.weapon)).toBe('dangling');
  });
});
