/**
 * Quirks of vehicle and aerospace designs through the real loaders, stores,
 * cards and serializers, and the quirks small units only carry.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

import { AerospaceStructureTab } from '@/components/customizer/aerospace/AerospaceStructureTab';
import { VehicleStructureTab } from '@/components/customizer/vehicle/VehicleStructureTab';
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapFamilyState } from '@/services/units/unitLoaderService/unitLoader';
import {
  clearAllAerospaceStores,
  duplicateAerospace,
  hydrateOrCreateAerospace,
  registerAerospaceStore,
} from '@/stores/aerospaceStoreRegistry';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import {
  clearAllVehicleStores,
  duplicateVehicle,
  hydrateOrCreateVehicle,
  registerVehicleStore,
} from '@/stores/vehicleStoreRegistry';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createEditorLibrarySaveReceipt,
  getEditorLibraryFingerprint,
  getEditorLibrarySavePatch,
  getEditorSaveState,
  type UnitSaveEditor,
} from '@/unit-editor/unitSaveStateAdapters';
import {
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

// The browser fetches the equipment catalog; Jest reads it from disk.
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
beforeEach(() => {
  clearAllVehicleStores();
  clearAllAerospaceStores();
  localStorage.clear();
});

type Saved = IUnitContract & Record<string, unknown>;

const catalogFile = (path: string): Record<string, unknown> =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units', `${path}.json`),
      'utf8',
    ),
  );

const identity = {
  id: 'custom-quirks',
  chassis: 'Quirk',
  variant: 'Bearer',
  era: Era.STAR_LEAGUE,
};

const overTheWire = (value: unknown): Saved =>
  JSON.parse(JSON.stringify(value)) as Saved;

/** The store, card tab, loader and serializer of one family. */
function vehicleFamily(source: unknown) {
  const loaded = mapFamilyState('vehicle', UnitContract.parse(source), {
    source: 'canonical',
    id: 'source',
  });
  if (loaded.store !== 'vehicle') throw new Error('not a vehicle');
  const store = createVehicleStore(loaded.state);
  return {
    store,
    editor: () =>
      ({ store: 'vehicle', state: store.getState() }) as UnitSaveEditor,
    save: (state = store.getState()) =>
      overTheWire(serializeCustomVehicleState(state, identity)),
    patch: (next: object) => store.setState(next),
    register: () => registerVehicleStore(store),
    duplicate: () => duplicateVehicle(store.getState().id)!,
    reopenDraft: () => {
      clearAllVehicleStores();
      return hydrateOrCreateVehicle(store.getState().id, {
        id: store.getState().id,
        name: 'Draft',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
    },
    Tab: ({ readOnly }: { readOnly?: boolean }) => (
      <VehicleStoreContext.Provider value={store}>
        <VehicleStructureTab readOnly={readOnly} />
      </VehicleStoreContext.Provider>
    ),
  };
}

function aerospaceFamily(source: unknown) {
  const loaded = mapFamilyState('aerospace', UnitContract.parse(source), {
    source: 'canonical',
    id: 'source',
  });
  if (loaded.store !== 'aerospace') throw new Error('not aerospace');
  const store = createAerospaceStore(loaded.state);
  return {
    store,
    editor: () =>
      ({ store: 'aerospace', state: store.getState() }) as UnitSaveEditor,
    save: (state = store.getState()) =>
      overTheWire(serializeCustomAerospaceState(state, identity)),
    patch: (next: object) => store.setState(next),
    register: () => registerAerospaceStore(store),
    duplicate: () => duplicateAerospace(store.getState().id)!,
    reopenDraft: () => {
      clearAllAerospaceStores();
      return hydrateOrCreateAerospace(store.getState().id, {
        id: store.getState().id,
        name: 'Draft',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
    },
    Tab: ({ readOnly }: { readOnly?: boolean }) => (
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStructureTab readOnly={readOnly} />
      </AerospaceStoreContext.Provider>
    ),
  };
}

const FAMILIES = [
  {
    family: 'vehicle',
    open: vehicleFamily,
    file: 'vehicles/Shillelagh Missile Tank',
    quirks: ['hard_pilot', 'easy_maintain', 'sensor_ghosts'],
  },
  {
    family: 'aerospace',
    open: aerospaceFamily,
    file: 'aerospace/Corax C',
    quirks: ['bad_rep_clan'],
  },
] as const;

describe.each(FAMILIES)('$family design quirks', ({ open, file, quirks }) => {
  const source = () => catalogFile(file);

  it('keeps the quirks and weapon quirks of its file through save and reopen', () => {
    const saved = open(source()).save();

    expect(saved.quirks).toEqual(quirks);
    expect(saved.weaponQuirks).toEqual(source().weaponQuirks);
    const reopened = open(saved).save();
    expect(reopened.quirks).toEqual(quirks);
    expect(reopened.weaponQuirks).toEqual(source().weaponQuirks);
  });

  it('saves what the player adds and removes on the card', () => {
    const design = open(source());
    render(<design.Tab />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Unit Quirk' }), {
      target: { value: 'poor_targeting_short' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Unit Quirk' }));
    const added = design.save();
    expect(added.quirks).toEqual([...quirks, 'poor_target_short']);
    expect(open(added).store.getState().quirks).toEqual(added.quirks);

    // Remove every unit quirk; the file's weapon quirks stay.
    for (const _ of added.quirks!) {
      fireEvent.click(screen.getAllByRole('button', { name: /^Remove / })[0]);
    }
    const emptied = design.save();
    expect(emptied.quirks).toBeUndefined();
    expect(emptied.weaponQuirks).toEqual(source().weaponQuirks);
    expect(open(emptied).store.getState().quirks).toBeUndefined();
    // Only the weapon quirks are left to remove.
    for (const button of screen.getAllByRole('button', { name: /^Remove / }))
      expect(button).toHaveAccessibleName(/ from /);
    expect(screen.getByRole('list', { name: 'Weapon quirks' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Weapon' })).toBeVisible();
  });

  it('shows the quirks without controls when the editor is read-only', () => {
    const design = open(source());
    render(<design.Tab readOnly />);

    expect(screen.getByRole('list', { name: 'Weapon quirks' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /^(Add|Remove) .*/ }),
    ).toBeNull();
    expect(
      screen.queryByRole('combobox', { name: 'Unit Quirk' }),
    ).not.toBeInTheDocument();
  });

  it('counts a quirk edit as an unsaved change, in drafts and copies too', () => {
    const design = open(source());
    const receipt = createEditorLibrarySaveReceipt(design.editor(), {
      id: 'saved',
      version: 1,
    });
    act(() => {
      design.patch(getEditorLibrarySavePatch(design.editor(), receipt));
    });
    expect(getEditorSaveState(design.editor()).modification).toBe('clean');

    act(() => design.store.getState().addQuirk('rugged_1'));
    expect(design.store.getState().isModified).toBe(true);
    expect(getEditorSaveState(design.editor()).modification).toBe('modified');
    expect(getEditorLibraryFingerprint(design.editor())).not.toBe(
      receipt.fingerprint,
    );

    design.register();
    const copy = design.duplicate().getState();
    expect(copy.quirks).toEqual([...quirks, 'rugged_1']);
    // Each placed weapon quirk is on its mount; a save keys it as the file did.
    expect(design.save(copy as never).weaponQuirks).toEqual(
      source().weaponQuirks,
    );

    const draft = design.reopenDraft().getState();
    expect(draft.quirks).toEqual([...quirks, 'rugged_1']);
    expect(design.save(draft as never).weaponQuirks).toEqual(
      source().weaponQuirks,
    );

    act(() => design.store.getState().removeQuirk(quirks.length));
    expect(getEditorLibraryFingerprint(design.editor())).toBe(
      receipt.fingerprint,
    );
  });

  it('writes neither key for a design that has no quirks', () => {
    const { quirks: _q, weaponQuirks: _w, ...bare } = source();
    const saved = open(bare).save();

    expect(saved).not.toHaveProperty('quirks');
    expect(saved).not.toHaveProperty('weaponQuirks');
  });
});

/** The quirks the card's picker lists for a design with none. */
function offeredOn(
  design: ReturnType<typeof vehicleFamily | typeof aerospaceFamily>,
) {
  const view = render(<design.Tab />);
  const picker = screen.getByRole('combobox', { name: 'Unit Quirk' });
  const ids = Array.from(picker.querySelectorAll('option'))
    .map((option) => option.value)
    .filter(Boolean)
    .sort();
  view.unmount();
  return ids;
}

const TARGETING = [
  'improved_targeting_long',
  'improved_targeting_medium',
  'improved_targeting_short',
  'poor_targeting_long',
  'poor_targeting_medium',
  'poor_targeting_short',
];

const bare = (file: string) => {
  const { quirks: _q, weaponQuirks: _w, ...rest } = catalogFile(file);
  return rest;
};

describe('the quirks offered', () => {
  it("are a vehicle's own, none of them a 'Mech's", () => {
    expect(
      offeredOn(vehicleFamily(bare('vehicles/Shillelagh Missile Tank'))),
    ).toEqual(
      [
        ...TARGETING,
        'anti_air',
        'battle_computer',
        'difficult_maintain',
        'easy_maintain',
        'obsolete',
        'poor_performance',
        'poor_work',
        'prototype',
        'sensor_ghosts',
      ].sort(),
    );
  });

  const aircraft = [
    ...TARGETING,
    'atmo_flyer',
    'atmo_instability',
    'cramped_cockpit',
    'difficult_maintain',
    'easy_maintain',
    'no_eject',
    'obsolete',
    'poor_performance',
    'poor_work',
    'prototype',
    'rugged_1',
    'rugged_2',
    'sensor_ghosts',
  ];

  it("are an aerospace fighter's own", () => {
    expect(offeredOn(aerospaceFamily(bare('aerospace/Corax C')))).toEqual(
      [...aircraft, 'combat_computer'].sort(),
    );
  });

  it('leave out the Combat Computer for a fighter that keeps no heat', () => {
    const design = aerospaceFamily(bare('aerospace/Corax C'));
    design.store.setState({ unitType: UnitType.CONVENTIONAL_FIGHTER });

    expect(offeredOn(design)).toEqual([...aircraft].sort());
  });

  it('reach the battle from a saved vehicle design', () => {
    const design = vehicleFamily(bare('vehicles/Shillelagh Missile Tank'));
    design.store.getState().addQuirk('poor_targeting_short');

    const battle = catalogBattle(design.save() as never, 1);
    const { events } = battle.fire([battle.attacker.weapons[0].id], [6, 6]);

    expect(JSON.stringify(events)).toContain('Poor Targeting');
  });
});

describe.each([
  ['protomech', 'protomechs/Minotaur XP'],
  ['battlearmor', 'battlearmor/Fusilier Battle Armor (Sqd4)'],
  ['infantry', undefined],
] as const)('%s quirks', (store, file) => {
  it('survive load and save unchanged', () => {
    const carried = {
      quirks: ['distracting', 'easy_maintain'],
      weaponQuirks: { 'Squad:1:CLBALightMG': ['accurate'] },
    };
    const base = file
      ? catalogFile(file)
      : catalogFile('infantry/aa-mechanized-infantry-mechanized-aa-infantry');
    const loaded = mapFamilyState(
      store,
      UnitContract.parse({ ...base, ...carried }),
      { source: 'canonical', id: 'source' },
    );

    const saved = overTheWire(
      serializeCustomSmallUnitState(loaded.state as never, identity),
    );

    expect(saved.quirks).toEqual(carried.quirks);
    expect(saved.weaponQuirks).toEqual(carried.weaponQuirks);
  });
});
