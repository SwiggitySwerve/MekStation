/**
 * An edited design that has just been saved reads "In Library", and still does
 * after the page is loaded again: once for each unit type.
 */
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import {
  clearAllAerospaceStores,
  getAerospaceStore,
  hydrateOrCreateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import {
  clearAllBattleArmorStores,
  getBattleArmorStore,
  hydrateOrCreateBattleArmor,
} from '@/stores/battleArmorStoreRegistry';
import {
  clearAllInfantryStores,
  hydrateOrCreateInfantry,
} from '@/stores/infantryStoreRegistry';
import {
  clearAllProtoMechStores,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import {
  clearAllStores,
  getUnitStore,
  hydrateOrCreateUnit,
} from '@/stores/unitStoreRegistry';
import {
  clearAllVehicleStores,
  getVehicleStore,
  hydrateOrCreateVehicle,
} from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { getEditorSaveState } from '@/unit-editor/unitSaveStateAdapters';

import {
  getLibrarySaveEditor,
  getLibrarySaveStore,
} from '../MultiUnitTabsUnitState';
import { open, save } from './unitLibraryIdentity.test-support';

async function openStock(family: UnitFamily, id: string) {
  const entry = (
    await getCanonicalUnitService().getIndex({ family, strict: true })
  ).find((row) => row.id === id);
  if (!entry) throw new Error(`Missing catalog design ${family}/${id}`);
  return open(entry, 'canonical');
}

const fallback = (id: string) => ({
  id,
  name: 'Fallback',
  tonnage: 5,
  techBase: TechBase.INNER_SPHERE,
});

interface ICarrier {
  equipment: readonly { readonly id: string; readonly isAmmo?: boolean }[];
  addWeaponQuirk(mountId: string, quirkId: string): void;
}

/** Marks the first weapon "accurate". */
function markWeapon(state: ICarrier): void {
  const weapon = state.equipment.find((mount) => !mount.isAmmo);
  if (!weapon) throw new Error('no weapon');
  state.addWeaponQuirk(weapon.id, 'accurate');
}

const quirkNames = (state: object) =>
  'equipment' in state
    ? (state.equipment as { weaponQuirks?: { ids: string[] } }[]).map(
        (mount) => mount.weaponQuirks?.ids,
      )
    : [];

const CASES: readonly {
  readonly name: string;
  readonly family: UnitFamily;
  readonly id: string;
  readonly edit: (tabId: string) => void;
  readonly reload: (tabId: string) => void;
}[] = [
  {
    name: "a 'Mech with a weapon quirk",
    family: 'battlemechs',
    id: 'atlas-as7-d',
    edit: (id) => {
      const state = getUnitStore(id)!.getState();
      state.addWeaponQuirk(state.equipment[0].instanceId, 'accurate');
    },
    reload: (id) => {
      clearAllStores();
      hydrateOrCreateUnit(id, fallback(id));
    },
  },
  {
    name: 'a vehicle with a quirk on a pod weapon',
    family: 'vehicles',
    id: 'bolla-stealth-tank-rots-prime',
    edit: (id) => markWeapon(getVehicleStore(id)!.getState()),
    reload: (id) => {
      clearAllVehicleStores();
      hydrateOrCreateVehicle(id, fallback(id));
    },
  },
  {
    name: 'an aircraft with a quirk on a pod weapon',
    family: 'aerospace',
    id: 'bashkir-a',
    edit: (id) => markWeapon(getAerospaceStore(id)!.getState()),
    reload: (id) => {
      clearAllAerospaceStores();
      hydrateOrCreateAerospace(id, fallback(id));
    },
  },
  {
    name: 'a squad moved to the other tech base',
    family: 'battlearmor',
    id: 'achileus-light-battle-armor-wobsqd4',
    edit: (id) =>
      getBattleArmorStore(id)!.getState().setTechBase(TechBase.CLAN),
    reload: (id) => {
      clearAllBattleArmorStores();
      hydrateOrCreateBattleArmor(id, fallback(id));
    },
  },
  {
    name: 'a platoon',
    family: 'infantry',
    id: 'clan-field-gun-point-motorized-ac5-basic',
    edit: () => undefined,
    reload: (id) => {
      clearAllInfantryStores();
      hydrateOrCreateInfantry(id, fallback(id));
    },
  },
  {
    name: 'a ProtoMech',
    family: 'protomechs',
    id: 'centaur',
    edit: () => undefined,
    reload: (id) => {
      clearAllProtoMechStores();
      hydrateOrCreateProtoMech(id, fallback(id));
    },
  },
];

it.each(CASES)(
  '$name matches its library copy after saving and after a reload',
  async ({ family, id, edit, reload }) => {
    const tab = await openStock(family, id);
    const editor = () =>
      getLibrarySaveEditor(
        getLibrarySaveStore(tab.id, tab.unitType)!.getState(),
      );
    (editor().state as unknown as { setYear(year: number): void }).setYear(
      3070,
    );
    edit(tab.id);
    expect((await save(tab.id, 'Reload')).kind).toBe('saved');
    const saved = getEditorSaveState(editor());
    expect(saved.library.state).toBe('matched');

    const quirks = JSON.stringify(quirkNames(editor().state));

    reload(tab.id);
    expect(JSON.stringify(quirkNames(editor().state))).toBe(quirks);
    expect(getEditorSaveState(editor())).toEqual(saved);
  },
);

describe('a pod weapon quirk an older save wrote as "WEAPON:OMNI"', () => {
  const asOlderSave = (text: string) =>
    text.replace(
      /"([A-Z]+:\d+:[^":]+)":\["accurate"\]/g,
      '"$1:OMNI":["accurate"]',
    );

  async function savedAircraft() {
    const tab = await openStock('aerospace', 'bashkir-a');
    markWeapon(getAerospaceStore(tab.id)!.getState());
    const outcome = await save(tab.id, 'Older');
    if (outcome.kind !== 'saved') throw new Error(outcome.kind);
    return { tab, quirks: quirkNames(getAerospaceStore(tab.id)!.getState()) };
  }

  it('comes back when the design is opened from the library', async () => {
    const { quirks } = await savedAircraft();
    const [entry] = await customUnitApiService.list();
    const serve = global.fetch;
    let rewritten = 0;
    global.fetch = jest.fn(async (...args: Parameters<typeof fetch>) => {
      const response = await serve(...args);
      const text = JSON.stringify(await response.json());
      if (asOlderSave(text) !== text) rewritten += 1;
      return {
        ok: response.ok,
        status: response.status,
        json: async () => JSON.parse(asOlderSave(text)),
      };
    }) as unknown as typeof fetch;
    const again = await open(mapCustomUnitIndexEntry(entry), 'custom');
    expect(rewritten).toBeGreaterThan(0);
    expect(quirkNames(getAerospaceStore(again.id)!.getState())).toEqual(quirks);
  });

  it('comes back from the draft in the browser', async () => {
    const { tab, quirks } = await savedAircraft();
    let rewritten = 0;
    for (const key of Object.keys(localStorage)) {
      const text = localStorage.getItem(key)!;
      if (asOlderSave(text) === text) continue;
      rewritten += 1;
      localStorage.setItem(key, asOlderSave(text));
    }
    expect(rewritten).toBeGreaterThan(0);
    clearAllAerospaceStores();
    hydrateOrCreateAerospace(tab.id, fallback(tab.id));
    expect(quirkNames(getAerospaceStore(tab.id)!.getState())).toEqual(quirks);
  });
});
