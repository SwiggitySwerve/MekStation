/**
 * Quirks of battle armor, infantry and ProtoMech designs: shown on their
 * editor's card and removable; battle armor and ProtoMechs also take the quirks
 * a battle or campaign applies to them.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

import {
  catalogBattle,
  type CatalogUnitFile,
} from '@/engine/__tests__/catalogBattle';
import { BlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapFamilyState } from '@/services/units/unitLoaderService/unitLoader';
import {
  clearAllBattleArmorStores,
  duplicateBattleArmor,
  hydrateOrCreateBattleArmor,
  registerBattleArmorStore,
} from '@/stores/battleArmorStoreRegistry';
import {
  BattleArmorStoreContext,
  createBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import {
  createInfantryStore,
  InfantryStoreContext,
} from '@/stores/useInfantryStore';
import {
  createProtoMechStore,
  ProtoMechStoreContext,
} from '@/stores/useProtoMechStore';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { BattleArmorStructureTab } from '../../battlearmor/BattleArmorStructureTab';
import { InfantryPlatoonTab } from '../../infantry/InfantryPlatoonTab';
import { ProtoMechStructureTab } from '../../protomech/ProtoMechStructureTab';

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
  clearAllBattleArmorStores();
  localStorage.clear();
});

const BATTLE_ARMOR = 'battlearmor/Fusilier Battle Armor (Sqd4)';

const catalogFile = (path: string): Record<string, unknown> =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units', `${path}.json`),
      'utf8',
    ),
  );

type Saved = Record<string, unknown> & {
  quirks?: string[];
  weaponQuirks?: Record<string, string[]>;
};

const save = (state: unknown): Saved =>
  JSON.parse(
    JSON.stringify(
      serializeCustomSmallUnitState(state as never, {
        id: 'custom-quirks',
        chassis: 'Quirk',
        variant: 'Bearer',
        era: Era.STAR_LEAGUE,
      }),
    ),
  ) as Saved;

const carried = {
  quirks: ['distracting', 'easy_maintain'],
  weaponQuirks: { 'Squad:1:CLBALightMG': ['accurate'] },
};

function load<S extends 'battlearmor' | 'infantry' | 'protomech'>(
  family: S,
  source: unknown,
) {
  const loaded = mapFamilyState(family, UnitContract.parse(source), {
    source: 'canonical',
    id: 'source',
  });
  if (loaded.store !== family) throw new Error(`not ${family}`);
  return loaded.state as never;
}

function battleArmor(source: unknown = catalogFile(BATTLE_ARMOR)) {
  const store = createBattleArmorStore(load('battlearmor', source));
  render(
    <BattleArmorStoreContext.Provider value={store}>
      <BattleArmorStructureTab />
    </BattleArmorStoreContext.Provider>,
  );
  return store;
}

const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const give = (quirk: string) => {
  fireEvent.change(screen.getByRole('combobox', { name: 'Unit Quirk' }), {
    target: { value: quirk },
  });
  press('Add Unit Quirk');
};
const offered = () =>
  Array.from(
    screen
      .getByRole('combobox', { name: 'Unit Quirk' })
      .querySelectorAll('option'),
    (option) => option.value,
  )
    .filter(Boolean)
    .sort();

it('offers battle armor the quirks that do something for a squad', () => {
  battleArmor();
  expect(offered()).toEqual(
    [
      'difficult_maintain',
      'easy_maintain',
      'obsolete',
      'poor_targeting_long',
      'poor_targeting_medium',
      'poor_targeting_short',
      'rugged_1',
      'rugged_2',
      'sensor_ghosts',
    ].sort(),
  );
});

it('saves, reopens, copies and fights with what a squad is given', () => {
  const store = battleArmor();
  give('poor_targeting_short');

  const saved = save(store.getState());
  expect(saved.quirks).toContain('poor_target_short');
  expect(save(load('battlearmor', saved)).quirks).toEqual(saved.quirks);

  registerBattleArmorStore(store);
  const copy = duplicateBattleArmor(store.getState().id)!;
  expect(save(copy.getState()).quirks).toEqual(saved.quirks);

  clearAllBattleArmorStores();
  const draft = hydrateOrCreateBattleArmor(store.getState().id, {
    id: store.getState().id,
    name: 'Draft',
    techBase: TechBase.INNER_SPHERE,
  } as never);
  expect(save(draft.getState()).quirks).toEqual(saved.quirks);

  const battle = catalogBattle(saved as unknown as CatalogUnitFile, 1);
  const { events } = battle.fire([battle.attacker.weapons[0].id], [6, 6]);
  expect(JSON.stringify(events)).toContain('Poor Targeting');
});

it('removes the quirks a squad came with, and they stay removed', () => {
  const store = battleArmor({ ...catalogFile(BATTLE_ARMOR), ...carried });
  press('Remove Distracting');
  press('Remove Easy to Maintain');
  press(/^Remove Accurate from /);

  const saved = save(store.getState());
  expect(saved).not.toHaveProperty('quirks');
  expect(saved).not.toHaveProperty('weaponQuirks');
  const reopened = battleArmor(saved);
  expect(reopened.getState().librarySource).toBeDefined();
  expect(save(reopened.getState())).not.toHaveProperty('quirks');
  expect(save(reopened.getState())).not.toHaveProperty('weaponQuirks');
});

it('adds Obsolete with its year to a new squad design', () => {
  const store = createBattleArmorStore(
    createDefaultBattleArmorState({ name: 'New' } as never),
  );
  render(
    <BattleArmorStoreContext.Provider value={store}>
      <BattleArmorStructureTab />
    </BattleArmorStoreContext.Provider>,
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Unit Quirk' }), {
    target: { value: 'obsolete' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Years' }), {
    target: { value: '3050' },
  });
  press('Add Unit Quirk');

  expect(save(store.getState()).quirks).toEqual(['obsolete:3050']);
});

const SHOWN_ONLY = [
  {
    family: 'infantry',
    file: 'infantry/aa-mechanized-infantry-mechanized-aa-infantry',
    open: (source: unknown) => {
      const store = createInfantryStore(load('infantry', source));
      return {
        store,
        tab: (
          <InfantryStoreContext.Provider value={store}>
            <InfantryPlatoonTab />
          </InfantryStoreContext.Provider>
        ),
      };
    },
  },
] as const;

describe.each(SHOWN_ONLY)('$family quirks', ({ file, open }) => {
  it('are shown and removed, with nothing offered to add', () => {
    const { store, tab } = open({ ...catalogFile(file), ...carried });
    render(tab);

    expect(screen.getByText('Distracting')).toBeVisible();
    expect(
      screen.queryByRole('combobox', { name: 'Unit Quirk' }),
    ).not.toBeInTheDocument();
    press('Remove Distracting');
    press(/^Remove Accurate from /);

    const saved = save(store.getState());
    expect(saved.quirks).toEqual(['easy_maintain']);
    expect(saved).not.toHaveProperty('weaponQuirks');
    expect(open(saved).store.getState().quirks).toEqual(['easy_maintain']);
  });

  it('show no card on a design without quirks', () => {
    const { quirks: _q, weaponQuirks: _w, ...bare } = catalogFile(file);
    render(open(bare).tab);

    expect(screen.queryByRole('heading', { name: 'Quirks' })).toBeNull();
  });
});

describe('ProtoMech quirks', () => {
  const MINOTAUR = 'protomechs/Minotaur XP';
  const open = (source: unknown = catalogFile(MINOTAUR)) => {
    const store = createProtoMechStore(load('protomech', source));
    const { unmount } = render(
      <ProtoMechStoreContext.Provider value={store}>
        <ProtoMechStructureTab />
      </ProtoMechStoreContext.Provider>,
    );
    return { store, unmount };
  };

  it('offers what a battle applies to a ProtoMech', () => {
    const { quirks: _, ...bare } = catalogFile(MINOTAUR);
    open(bare);

    expect(offered()).toEqual([
      'poor_targeting_long',
      'poor_targeting_medium',
      'poor_targeting_short',
      'poor_work',
      'prototype',
      'sensor_ghosts',
    ]);
  });

  it('keeps what is added and removed through save, export and import', async () => {
    const { store, unmount } = open({
      ...catalogFile(MINOTAUR),
      quirks: ['distracting', 'obsolete:3090'],
    });
    give('sensor_ghosts');
    press('Remove Distracting');
    const quirks = ['obsolete:3090', 'sensor_ghosts'];

    const saved = save(store.getState());
    expect(saved.quirks).toEqual(quirks);
    const written = new BlkExportService().export(store.getState());
    expect(written.errors).toEqual([]);
    const imported = await importBLKDefinition(written.content);
    if (!imported.success) throw new Error(imported.error.message);
    expect(imported.data.definition.quirks).toEqual(quirks);

    unmount();
    expect(save(open(saved).store.getState()).quirks).toEqual(quirks);
  });

  it('saves an untouched design with the quirks it came with', () => {
    const { store } = open();
    expect(save(store.getState()).quirks).toEqual(['distracting', 'prototype']);
  });
});

describe('a battle armor weapon quirk follows its weapon', () => {
  const mounted = (store: ReturnType<typeof battleArmor>, name: string) =>
    store.getState().equipment.find((mount) => mount.name === name)!.id;

  it('leaves with the weapon', () => {
    const store = battleArmor();
    expect(save(store.getState()).weaponQuirks).toEqual(carried.weaponQuirks);
    store.getState().removeEquipment(mounted(store, 'CLBALightMG'));
    expect(save(store.getState()).weaponQuirks ?? {}).toEqual({});
  });

  it('moves up when a weapon in front of it is removed', () => {
    const store = battleArmor();
    store.getState().removeEquipment(mounted(store, 'ISBAMagshotGaussRifle'));
    const saved = save(store.getState());
    expect(saved.weaponQuirks).toEqual({ 'Squad:0:CLBALightMG': ['accurate'] });
    expect(save(load('battlearmor', saved)).weaponQuirks).toEqual(
      saved.weaponQuirks,
    );
  });

  it('leaves when the equipment is cleared', () => {
    const store = battleArmor();
    store.getState().clearAllEquipment();
    expect(save(store.getState()).weaponQuirks ?? {}).toEqual({});
  });
});
