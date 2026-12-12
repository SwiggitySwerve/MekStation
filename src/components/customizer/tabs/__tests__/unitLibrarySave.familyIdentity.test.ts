import type { TabInfo } from '@/stores/useTabManagerStore';
import type { IUnitContract } from '@/types/contracts';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import {
  getCanonicalUnitService,
  resetCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { getAerospaceStore } from '@/stores/aerospaceStoreRegistry';
import { getBattleArmorStore } from '@/stores/battleArmorStoreRegistry';
import { getInfantryStore } from '@/stores/infantryStoreRegistry';
import { getProtoMechStore } from '@/stores/protoMechStoreRegistry';
import { getEditorLibraryFingerprint } from '@/stores/unitSaveStateAdapters';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { getVehicleStore } from '@/stores/vehicleStoreRegistry';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import {
  getLibrarySaveEditor,
  getLibrarySaveStore,
} from '../MultiUnitTabsUnitState';
import { getLibrarySaveReadiness } from '../unitLibrarySave';
import { clearSaveFamilies } from './saveStateFamilies.test-support';
import { open, save, writes } from './unitLibraryIdentity.test-support';

async function catalog(family: UnitFamily, id: string) {
  const service = getCanonicalUnitService();
  const entry = (await service.getIndex({ family, strict: true })).find(
    (row) => row.id === id,
  );
  if (!entry) throw new Error(`${family}/${id} missing from the catalog`);
  const definition = UnitContract.parse(
    await service.getById(id, { family, strict: true }),
  );
  return { entry, definition };
}

async function stored(id: string): Promise<IUnitContract> {
  return UnitContract.parse(await customUnitApiService.getById(id));
}

function editorFingerprint(tab: TabInfo): string {
  const store = getLibrarySaveStore(tab.id, tab.unitType);
  if (!store) throw new Error(`no editable store for ${tab.unitType}`);
  return getEditorLibraryFingerprint(getLibrarySaveEditor(store.getState()));
}

type Mount = NonNullable<IUnitContract['equipment']>[number];
type VehicleMountRecord = { sourceIdentity?: { sourceId?: string } };

/**
 * One row per installation: the native catalog id (a vehicle mount that the
 * editor resolved to a catalog alias keeps its source id in sourceIdentity),
 * its placement and the mount flags the families carry.
 */
function installations(definition: IUnitContract): string[] {
  const vehicleMounts = (
    definition as { vehicleEditor?: { mounts?: VehicleMountRecord[] } }
  ).vehicleEditor?.mounts;
  return (definition.equipment ?? [])
    .map((mount: Mount, i) =>
      [
        vehicleMounts?.[i]?.sourceIdentity?.sourceId ?? mount.id,
        mount.location,
        mount.unitLocation ?? '',
        mount.isAPMMounted ? 'APM' : '',
        mount.isRearMounted ? 'rear' : '',
      ].join('|'),
    )
    .sort();
}

type ArmorRecord = {
  byLocation?: Record<string, number>;
  byArc?: Record<string, number>;
  perTrooper?: number;
  type?: string;
};
function armorFacts(definition: IUnitContract) {
  const armor = (definition.armor ?? {}) as ArmorRecord;
  return {
    type: armor.type,
    perTrooper: armor.perTrooper,
    byLocation: armor.byLocation,
    byArc: armor.byArc,
  };
}

const FAMILY_CASES = [
  // Turret placement and alias-resolved ammunition.
  { family: 'vehicles', id: 'manticore-heavy-tank' },
  // Arcs; one weapon type installed in both wings; repeated ammunition.
  { family: 'aerospace', id: 'shilone-sl-17' },
  // Troopers: per-trooper armor, squad mounts, an AP-mounted weapon,
  // five stealth installations of one type.
  {
    family: 'battlearmor',
    id: 'achileus-light-battle-armor-wobsqd4',
  },
  // Personnel: three identical field guns with their ammunition, no mass.
  {
    family: 'infantry',
    id: 'clan-field-gun-point-motorized-ac5-basic',
  },
  // ProtoMech locations including the main gun.
  { family: 'protomechs', id: 'centaur' },
] as const;

/** Catalog open, first save, fresh reopen, unedited resave, second reopen. */
async function roundTrip(family: UnitFamily, id: string) {
  const { entry, definition } = await catalog(family, id);
  const tab = await open(entry, 'canonical');
  expect(await save(tab.id, family)).toMatchObject({
    kind: 'saved',
    version: 1,
  });
  const [listed] = await customUnitApiService.list();
  const v1 = await stored(listed.id);
  const reopened = await open(mapCustomUnitIndexEntry(listed), 'custom');
  expect(await save(reopened.id, family)).toMatchObject({
    kind: 'saved',
    version: 2,
  });
  expect(await customUnitApiService.list()).toHaveLength(1);
  const v2 = await stored(listed.id);
  const again = await open(mapCustomUnitIndexEntry(listed), 'custom');
  return { definition, tab, listed, v1, reopened, v2, again };
}

// MegaMek 48fcb2f64, AeroBVCalculator.java:152–158. Rear side mounts
// move to the aft firing arc even after the editor separates the R- prefix.
it.each([
  ['aquarius-escort', 2233],
  ['aquarius-escort-m1', 2538],
  ['aquarius-escort-w1', 2653],
  ['lyonesse-escort-m1', 2486],
  ['lyonesse-escort-w1', 2479],
] as const)(
  'retains rear firing arcs in the saved BV of %s',
  async (id, bv) => {
    const { definition, v1, v2 } = await roundTrip('aerospace', id);
    expect(calculateUnitBV(definition)).toBe(bv);
    for (const saved of [v1, v2]) {
      expect(
        saved.equipment?.filter((item) => item.isRearMounted),
      ).toHaveLength(2);
      expect(calculateUnitBV(saved)).toBe(bv);
    }
  },
);

describe.each(FAMILY_CASES)('$family $id', ({ family, id }) => {
  it('keeps installations, placements and armor through save, reopen and an unedited resave', async () => {
    const { definition, tab, listed, v1, reopened, v2, again } =
      await roundTrip(family, id);

    expect(listed.id).not.toBe(tab.id);
    for (const saved of [v1, v2]) {
      expect(saved).toMatchObject({
        id: listed.id,
        family,
        // The editor's spelling: the catalog writes 'BattleArmor'.
        unitType: tab.unitType,
      });
      expect(installations(saved)).toEqual(installations(definition));
      // Infantry has no mass; a save must not invent one.
      expect(saved.tonnage).toBe(definition.tonnage);
      const { byLocation, byArc, ...rest } = armorFacts(saved);
      const source = armorFacts(definition);
      expect(rest).toEqual({
        type: source.type,
        perTrooper: source.perTrooper,
      });
      expect(byArc).toEqual(source.byArc);
      expect(byLocation).toEqual(source.byLocation);
    }
    expect(v2.currentVersion).toBe(2);

    for (const opened of [reopened, again]) {
      expect(opened.unitType).toBe(tab.unitType);
      const state = getLibrarySaveStore(opened.id, opened.unitType)!.getState();
      expect(state.librarySave?.id).toBe(listed.id);
      expect(state.isModified).toBe(false);
    }
    expect(editorFingerprint(again)).toBe(editorFingerprint(reopened));
  });

  it('keeps explicit zero and missing movement values distinct', async () => {
    const { definition, v1, v2 } = await roundTrip(family, id);
    expect(v1.movement).toEqual(definition.movement);
    expect(v2.movement).toEqual(definition.movement);
  });
});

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

function only<T>(items: readonly T[], match: (item: T) => boolean): T {
  const found = items.filter(match);
  expect(found).toHaveLength(1);
  return found[0];
}

/** Replace exactly one occurrence of `row`; `to` undefined removes it. */
function replaceOne(rows: string[], row: string, to?: string): string[] {
  const at = rows.indexOf(row);
  expect(rows.filter((r) => r === row)).toHaveLength(1);
  const next = [...rows];
  next.splice(at, 1, ...(to === undefined ? [] : [to]));
  return next.sort();
}

const EDIT_CASES: ReadonlyArray<{
  family: UnitFamily;
  id: string;
  edit: string;
  apply(tabId: string): void;
  expected(rows: string[]): string[];
}> = [
  {
    family: 'vehicles',
    id: 'manticore-heavy-tank',
    edit: 'removes the turret SRM 6',
    apply: (tabId) => {
      const state = getVehicleStore(tabId)!.getState();
      state.removeEquipment(
        only(state.equipment, (m) => m.equipmentId === 'srm-6').id,
      );
    },
    expected: (rows) => replaceOne(rows, 'srm-6|TURRET|||'),
  },
  {
    family: 'aerospace',
    id: 'shilone-sl-17',
    edit: 'moves the left-wing medium laser to the nose',
    apply: (tabId) => {
      const state = getAerospaceStore(tabId)!.getState();
      state.updateEquipmentArc(
        only(
          state.equipment,
          (m) =>
            m.equipmentId === 'medium-laser' &&
            m.location === AerospaceLocation.LEFT_WING,
        ).id,
        AerospaceLocation.NOSE,
      );
    },
    expected: (rows) =>
      replaceOne(rows, 'medium-laser|LEFT_WING|||', 'medium-laser|NOSE|||'),
  },
  {
    family: 'battlearmor',
    id: 'achileus-light-battle-armor-wobsqd4',
    edit: 'removes the squad ECM',
    apply: (tabId) => {
      const state = getBattleArmorStore(tabId)!.getState();
      state.removeEquipment(
        only(state.equipment, (m) => m.equipmentId === 'IS BA ECM').id,
      );
    },
    expected: (rows) => replaceOne(rows, 'is-ba-ecm|BODY|Squad||'),
  },
  {
    // The editor removes field guns by weapon type (InfantryFieldGunsTab); a
    // single gun of three identical ones cannot be removed alone.
    family: 'infantry',
    id: 'clan-field-gun-point-motorized-ac5-basic',
    edit: 'removes the AC/5 field guns',
    apply: (tabId) => {
      const state = getInfantryStore(tabId)!.getState();
      expect(state.fieldGuns.map((g) => g.equipmentId)).toEqual([
        'ac5',
        'ac5',
        'ac5',
      ]);
      state.removeFieldGun('ac5');
    },
    expected: (rows) => rows.filter((row) => !row.includes('|FIELD_GUNS|')),
  },
  {
    family: 'protomechs',
    id: 'centaur',
    edit: 'removes the torso SRM 2',
    apply: (tabId) => {
      const state = getProtoMechStore(tabId)!.getState();
      state.removeEquipment(
        only(state.equipment, (m) => m.equipmentId === 'CLSRM2').id,
      );
    },
    expected: (rows) => replaceOne(rows, 'clsrm2|TORSO|||'),
  },
];

describe.each(EDIT_CASES)(
  '$family $id edit',
  ({ family, id, edit, apply, expected }) => {
    it(`${edit}, then saves and cold-reopens only that change`, async () => {
      const { entry, definition } = await catalog(family, id);
      const first = await open(entry, 'canonical');
      expect(await save(first.id, family)).toMatchObject({ version: 1 });
      const [listed] = await customUnitApiService.list();
      const v1 = await stored(listed.id);

      const edited = await coldReopen(listed.id);
      apply(edited.id);
      expect(
        getLibrarySaveStore(edited.id, edited.unitType)!.getState().isModified,
      ).toBe(true);
      expect(await save(edited.id, family)).toMatchObject({
        kind: 'saved',
        version: 2,
      });
      const editedFingerprint = editorFingerprint(edited);
      const v2 = await stored(listed.id);

      expect(await customUnitApiService.list()).toHaveLength(1);
      expect(installations(v1)).toEqual(installations(definition));
      expect(installations(v2)).toEqual(expected(installations(definition)));
      expect(v2).toMatchObject({ id: listed.id, family, currentVersion: 2 });
      expect(v2.tonnage).toBe(definition.tonnage);
      expect(v2.movement).toEqual(definition.movement);
      expect(armorFacts(v2)).toEqual(armorFacts(definition));

      const reopened = await coldReopen(listed.id);
      const state = getLibrarySaveStore(
        reopened.id,
        reopened.unitType,
      )!.getState();
      expect(state.librarySave?.id).toBe(listed.id);
      expect(state.isModified).toBe(false);
      expect(editorFingerprint(reopened)).toBe(editedFingerprint);
    });
  },
);

it.each(['battlearmor', 'protomechs'] as const)(
  'preserves an unchanged old %s draft but refuses an ambiguous equipment edit before writing',
  async (family) => {
    const edit = EDIT_CASES.find((item) => item.family === family)!;
    const { entry, definition } = await catalog(family, edit.id);
    const tab = await open(entry, 'canonical');
    const legacy = <T extends { sourceRow?: number | null }>(item: T) => {
      const copy = { ...item };
      delete copy.sourceRow;
      return copy;
    };
    if (family === 'battlearmor') {
      const store = getBattleArmorStore(tab.id)!;
      store.setState({ equipment: store.getState().equipment.map(legacy) });
    } else {
      const store = getProtoMechStore(tab.id)!;
      store.setState({ equipment: store.getState().equipment.map(legacy) });
    }
    expect(await save(tab.id, family)).toMatchObject({
      kind: 'saved',
      version: 1,
    });
    const [listed] = await customUnitApiService.list();
    expect((await stored(listed.id)).equipment).toEqual(definition.equipment);
    edit.apply(tab.id);
    expect(() => editorFingerprint(tab)).not.toThrow();
    expect(getLibrarySaveReadiness(tab.id, tab.unitType)).toMatchObject({
      isValid: false,
      blockedReason: expect.stringMatching(/source equipment row/i),
    });
    const count = writes.length;
    expect(await save(tab.id, family)).toMatchObject({
      kind: 'refused',
      reason: expect.stringMatching(/source equipment row/i),
    });
    expect(writes).toHaveLength(count);
    expect((await stored(listed.id)).equipment).toEqual(definition.equipment);
  },
);

it('refuses a capital ship before any library write', async () => {
  const { entry } = await catalog('capital', 'achilles-2582');
  const tab = await open(entry, 'canonical');
  expect(getLibrarySaveStore(tab.id, tab.unitType)).toBeUndefined();
  await expect(save(tab.id, 'capital')).resolves.toEqual({
    kind: 'refused',
    reason: `Library save is not available for ${tab.unitType} units yet. Your browser draft remains open.`,
  });
  expect(writes).toEqual([]);
  expect(await customUnitApiService.list()).toEqual([]);
});
