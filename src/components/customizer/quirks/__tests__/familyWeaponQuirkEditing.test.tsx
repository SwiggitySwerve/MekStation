/**
 * Weapon quirks of vehicle and aerospace designs: added and removed on the
 * card, following their weapon when it moves, saved by location and slot and
 * fought with.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

import {
  catalogBattle,
  type CatalogUnitFile,
} from '@/engine/__tests__/catalogBattle';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapFamilyState } from '@/services/units/unitLoaderService/unitLoader';
import {
  clearAllAerospaceStores,
  duplicateAerospace,
  registerAerospaceStore,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { AerospaceStoreContext } from '@/stores/useAerospaceStore';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { VehicleStoreContext } from '@/stores/useVehicleStore';
import {
  clearAllVehicleStores,
  duplicateVehicle,
  hydrateOrCreateVehicle,
  registerVehicleStore,
} from '@/stores/vehicleStoreRegistry';
import {
  AerospaceLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  serializeCustomAerospaceState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

import { AerospaceQuirksCard, VehicleQuirksCard } from '../FamilyQuirksCards';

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

type Saved = Record<string, unknown> & {
  weaponQuirks?: Record<string, string[]>;
};
const overTheWire = (value: unknown): Saved =>
  JSON.parse(JSON.stringify(value)) as Saved;

const SHILLELAGH = 'vehicles/Shillelagh Missile Tank (Original)';

function vehicle(source: unknown = catalogFile(SHILLELAGH)) {
  const loaded = mapFamilyState('vehicle', UnitContract.parse(source), {
    source: 'canonical',
    id: 'source',
  });
  if (loaded.store !== 'vehicle') throw new Error('not a vehicle');
  const store = createVehicleStore(loaded.state);
  const mount = (name: string) =>
    store.getState().equipment.find((item) => item.name === name)!;
  const save = () =>
    overTheWire(serializeCustomVehicleState(store.getState(), identity));
  const card = () =>
    render(
      <VehicleStoreContext.Provider value={store}>
        <VehicleQuirksCard readOnly={false} />
      </VehicleStoreContext.Provider>,
    );
  return { store, mount, save, card };
}

function aircraft(source: unknown = catalogFile('aerospace/Corax C')) {
  const loaded = mapFamilyState('aerospace', UnitContract.parse(source), {
    source: 'canonical',
    id: 'source',
  });
  if (loaded.store !== 'aerospace') throw new Error('not aerospace');
  const store = createAerospaceStore(loaded.state);
  const save = () =>
    overTheWire(serializeCustomAerospaceState(store.getState(), identity));
  const card = () =>
    render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceQuirksCard readOnly={false} />
      </AerospaceStoreContext.Provider>,
    );
  return { store, save, card };
}

const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: label }), {
    target: { value },
  });
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const give = (weaponId: string, quirk: string) => {
  choose('Weapon', weaponId);
  choose('Weapon Quirk', quirk);
  press('Add Weapon Quirk');
};
const offered = (weaponId: string) => {
  choose('Weapon', weaponId);
  return Array.from(
    screen
      .getByRole('combobox', { name: 'Weapon Quirk' })
      .querySelectorAll('option'),
    (option) => option.value,
  )
    .filter(Boolean)
    .sort();
};

/** Each battle weapon's quirks, by weapon name. */
function inBattle(saved: Saved) {
  const { attacker } = catalogBattle(saved as unknown as CatalogUnitFile, 1);
  return attacker.weapons
    .filter(({ id }) => attacker.weaponQuirks?.[id])
    .map(({ id, name }) => `${name}: ${attacker.weaponQuirks![id].join()}`)
    .sort();
}

const HIT_MODIFIERS = [
  'accurate',
  'inaccurate',
  'misrepaired_weapon',
  'misreplaced_weapon',
];

it('adds and removes a vehicle weapon quirk that is saved and fought with', () => {
  const design = vehicle();
  design.card();
  give(design.mount('Machine Gun').id, 'inaccurate');

  const saved = design.save();
  expect(saved.weaponQuirks).toEqual({
    'TU:0:LRM 15': ['accurate'],
    'FR:0:Machine Gun': ['inaccurate'],
  });
  expect(inBattle(saved)).toEqual([
    'LRM 15: accurate',
    'Machine Gun: inaccurate',
  ]);
  expect(vehicle(saved).save().weaponQuirks).toEqual(saved.weaponQuirks);

  press(/^Remove Accurate from LRM 15/);
  expect(design.save().weaponQuirks).toEqual({
    'FR:0:Machine Gun': ['inaccurate'],
  });
  press(/^Remove Inaccurate from Machine Gun/);
  expect(design.save()).not.toHaveProperty('weaponQuirks');
});

it('moves a vehicle weapon quirk with its weapon and drops it with it', () => {
  const design = vehicle();
  const lrm = design.mount('LRM 15').id;

  act(() =>
    design.store
      .getState()
      .updateEquipmentLocation(lrm, VehicleLocation.FRONT, false),
  );
  const moved = design.save();
  // The Machine Gun is the Front's first item.
  expect(moved.weaponQuirks).toEqual({ 'FR:1:LRM 15': ['accurate'] });
  expect(inBattle(moved)).toEqual(['LRM 15: accurate']);

  act(() => design.store.getState().removeEquipment(lrm));
  expect(design.save()).not.toHaveProperty('weaponQuirks');
});

it('keeps the key right when an earlier item of the location goes', () => {
  const design = vehicle();
  const lrm = design.mount('LRM 15').id;
  act(() =>
    design.store
      .getState()
      .updateEquipmentLocation(lrm, VehicleLocation.FRONT, false),
  );
  act(() =>
    design.store.getState().removeEquipment(design.mount('Machine Gun').id),
  );

  expect(design.save().weaponQuirks).toEqual({ 'FR:0:LRM 15': ['accurate'] });
});

it('names the front turret of two, and the battle reads it', () => {
  const design = vehicle();
  const lrm = design.mount('LRM 15').id;
  act(() => {
    design.store.getState().setHasSecondaryTurret(true);
    design.store.getState().setSecondaryTurretType(TurretType.SINGLE);
    design.store
      .getState()
      .updateEquipmentLocation(lrm, VehicleLocation.TURRET_2, true);
  });

  const saved = design.save();
  expect(saved.weaponQuirks).toEqual({ 'FT:0:LRM 15': ['accurate'] });
  expect(inBattle(saved)).toEqual(['LRM 15: accurate']);
});

it('loads a draft stored before quirks sat on mounts', () => {
  const design = vehicle();
  const { equipment, id } = design.store.getState();
  localStorage.setItem(
    `megamek-vehicle-${id}`,
    JSON.stringify({
      version: 0,
      state: {
        id,
        equipment: equipment.map(({ weaponQuirks: _, ...mount }) => mount),
        weaponQuirks: {
          'TU:0:LRM 15': ['accurate'],
          'Machine Gun': ['inaccurate'],
          'FR:7:Machine Gun': ['misrepaired_weapon'],
        },
      },
    }),
  );
  const store = hydrateOrCreateVehicle(id, {
    id,
    name: 'Draft',
    tonnage: 40,
    techBase: TechBase.INNER_SPHERE,
  });

  // A name alone, or a slot the weapon is not in, is kept as it was.
  expect(
    overTheWire(serializeCustomVehicleState(store.getState(), identity))
      .weaponQuirks,
  ).toEqual({
    'TU:0:LRM 15': ['accurate'],
    'Machine Gun': ['inaccurate'],
    'FR:7:Machine Gun': ['misrepaired_weapon'],
  });
});

it('copies a vehicle weapon quirk with the design', () => {
  const design = vehicle();
  registerVehicleStore(design.store);
  const copy = duplicateVehicle(design.store.getState().id)!;

  expect(
    overTheWire(serializeCustomVehicleState(copy.getState(), identity))
      .weaponQuirks,
  ).toEqual({ 'TU:0:LRM 15': ['accurate'] });
});

it('offers a vehicle weapon only the quirks a battle applies to it', () => {
  const design = vehicle();
  design.card();

  // An ammunition weapon of a ground vehicle; MegaMek allows it no cooling.
  expect(offered(design.mount('Machine Gun').id)).toEqual(
    [...HIT_MODIFIERS, 'ammo_feed_problems', 'stable_weapon'].sort(),
  );
  let laser = '';
  act(() => {
    const item = getEquipmentLookupService().getById('medium-laser')!;
    laser = design.store.getState().addEquipment(item, VehicleLocation.FRONT);
  });
  expect(offered(laser)).toEqual([...HIT_MODIFIERS, 'stable_weapon'].sort());
});

it('offers a VTOL no Stable Weapon quirk', () => {
  const design = vehicle(catalogFile('vehicles/Warrior Attack Helicopter H-7'));
  design.card();
  const rows = design.store.getState().equipment;
  const weapon = rows.find(
    (item) =>
      !item.isAmmo &&
      getEquipmentLookupService()
        .getById(item.equipmentId)
        ?.category.includes('Weapon'),
  )!;

  expect(offered(weapon.id)).not.toContain('stable_weapon');
});

it('adds, moves and removes an aircraft weapon quirk', () => {
  const design = aircraft();
  design.card();
  const laser = design.store
    .getState()
    .equipment.find((item) => item.location === AerospaceLocation.LEFT_WING)!;

  // Cooling counts for a fighter that keeps heat; nothing for a ground run.
  expect(offered(laser.id)).toEqual(
    [...HIT_MODIFIERS, 'improved_cooling', 'no_cooling', 'poor_cooling'].sort(),
  );
  give(laser.id, 'improved_cooling');
  const saved = design.save();
  expect(saved.weaponQuirks!['LWG:0:CLERMediumLaser']).toEqual([
    'mod_weapons',
    'imp_cooling',
  ]);
  expect(inBattle(saved).join()).toContain('mod_weapons,imp_cooling');
  expect(aircraft(saved).save().weaponQuirks).toEqual(saved.weaponQuirks);

  act(() =>
    design.store
      .getState()
      .updateEquipmentArc(laser.id, AerospaceLocation.NOSE),
  );
  const moved = design.save();
  expect(moved.weaponQuirks!['NOS:1:CLERMediumLaser']).toEqual([
    'mod_weapons',
    'imp_cooling',
  ]);
  expect(moved.weaponQuirks).not.toHaveProperty('LWG:0:CLERMediumLaser');

  press(/^Remove Improved Cooling from/);
  expect(design.save().weaponQuirks!['NOS:1:CLERMediumLaser']).toEqual([
    'mod_weapons',
  ]);

  registerAerospaceStore(design.store);
  const copy = duplicateAerospace(design.store.getState().id)!;
  expect(
    overTheWire(serializeCustomAerospaceState(copy.getState(), identity))
      .weaponQuirks,
  ).toEqual(design.save().weaponQuirks);
  act(() => design.store.getState().removeEquipment(laser.id));
  expect(design.save().weaponQuirks).not.toHaveProperty(
    'NOS:1:CLERMediumLaser',
  );
});

it('adds Obsolete with its years to a vehicle and an aircraft', () => {
  for (const design of [vehicle(), aircraft()]) {
    const view = design.card();
    choose('Unit Quirk', 'obsolete');
    fireEvent.change(screen.getByRole('textbox', { name: 'Years' }), {
      target: { value: '3050' },
    });
    press('Add Unit Quirk');
    expect(design.save().quirks).toContain('obsolete:3050');
    view.unmount();
  }
});
