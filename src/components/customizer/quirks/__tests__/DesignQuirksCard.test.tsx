/**
 * Adding and removing quirks on the customizer's card, then saving, reopening
 * and fighting with the design.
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
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { mergeUnitDraftState } from '@/stores/unit/mergeUnitDraftState';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';
import { MechLocation } from '@/types/construction';
import { TechBase } from '@/types/enums/TechBase';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import { Era } from '@/types/temporal/Era';
import {
  createDefaultUnitState,
  type UnitState,
} from '@/unit-editor/unitState';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { offeredWeaponQuirks } from '@/utils/serialization/designQuirkRules';

import bellerophon from '../../../../../public/data/units/battlemechs/1-age-of-war/standard/Bellerophon BEL-1X.json';
import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { DesignQuirksCard } from '../DesignQuirksCard';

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
beforeEach(() => localStorage.clear());

const load = (file: unknown) =>
  new UnitLoaderService().mapToUnitState(parseUnit(file), false);

function setup(state: UnitState) {
  const store = createUnitStore(state);
  render(
    <UnitStoreContext.Provider value={store}>
      <DesignQuirksCard />
    </UnitStoreContext.Provider>,
  );
  const choose = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByRole('combobox', { name: label }), {
      target: { value },
    });
  const press = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));
  return { store, choose, press };
}

function save(state: UnitState) {
  return JSON.parse(
    JSON.stringify(
      serializeCustomUnitState(state, {
        id: 'custom-quirks',
        chassis: state.chassis,
        variant: 'Quirked',
        era: Era.STAR_LEAGUE,
      }),
    ),
  ) as Record<string, unknown>;
}

const leftLaser = (state: UnitState) =>
  state.equipment.find(
    (mount) =>
      mount.location === MechLocation.LEFT_ARM &&
      mount.equipmentId === 'medium-laser',
  )!;

it('adds unit and weapon quirks that are saved, reopened and fought with', () => {
  const { store, choose, press } = setup(load(atlas));
  const laser = leftLaser(store.getState());

  choose('Unit Quirk', 'easy_to_pilot');
  press('Add Unit Quirk');
  choose('Weapon', laser.instanceId);
  choose('Weapon Quirk', 'accurate');
  press('Add Weapon Quirk');

  const saved = save(store.getState());
  expect(saved.quirks).toEqual([...(atlas.quirks ?? []), 'easy_pilot']);
  const key = `LA:${laser.slots![0]}:Medium Laser`;
  expect(saved.weaponQuirks).toEqual({ [key]: ['accurate'] });
  expect(save(load(saved))).toMatchObject({
    quirks: saved.quirks,
    weaponQuirks: saved.weaponQuirks,
  });

  const { session, attacker } = catalogBattle(
    saved as unknown as CatalogUnitFile,
    1,
  );
  const unit = session.getSession().currentState.units[attacker.id];
  expect(unit.unitQuirks).toContain('easy_pilot');
  expect(Object.values(unit.weaponQuirks ?? {})).toEqual([['accurate']]);
});

it('keeps a weapon quirk on the weapon through a move, a draft reload and undo', () => {
  const { store, choose, press } = setup(load(atlas));
  const laser = leftLaser(store.getState());
  choose('Weapon', laser.instanceId);
  choose('Weapon Quirk', 'accurate');
  press('Add Weapon Quirk');

  act(() =>
    store
      .getState()
      .updateEquipmentLocation(laser.instanceId, MechLocation.LEFT_TORSO, [11]),
  );
  expect(save(store.getState()).weaponQuirks).toEqual({
    'LT:11:Medium Laser': ['accurate'],
  });
  const removeAccurate =
    'Remove Accurate from Medium Laser — Left Torso, slot 12';

  const draft = JSON.parse(JSON.stringify(store.getState())) as UnitState;
  expect(save(mergeUnitDraftState(load(atlas), draft)).weaponQuirks).toEqual(
    save(store.getState()).weaponQuirks,
  );

  press(removeAccurate);
  expect(save(store.getState()).weaponQuirks).toBeUndefined();
  act(() => getUnitEditHistory(store).getState().undo());
  expect(screen.getByRole('button', { name: removeAccurate })).toBeVisible();
});

it('removes a quirk the file came with, and it stays removed', () => {
  const { store, press } = setup(load(bellerophon));

  press('Remove Cowl');
  for (const button of screen.getAllByRole('button', {
    name: /^Remove EM Interference from Large Laser/,
  }))
    fireEvent.click(button);

  const saved = save(store.getState());
  expect(saved.quirks).not.toContain('cowl');
  expect(saved.weaponQuirks).toBeUndefined();
  const draft = JSON.parse(JSON.stringify(store.getState())) as UnitState;
  expect(save(mergeUnitDraftState(load(bellerophon), draft))).toEqual(saved);
});

it('adds quirks to a new design and offers only quirks that do something', () => {
  const { store, choose, press } = setup(
    createDefaultUnitState({
      id: 'new-design',
      name: 'New',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
  );

  const offered = Array.from(
    screen
      .getByRole('combobox', { name: 'Unit Quirk' })
      .querySelectorAll('option'),
    (option) => option.value,
  );
  expect(offered).toContain('good_rep_1');
  expect(offered).toContain('rugged_1');
  expect(offered).toContain('obsolete');
  // Searchlight does nothing; MegaMek keeps the rest from a 50-ton 'Mech with
  // both hands and no arm weapon.
  for (const id of [
    'searchlight',
    'atmo_flyer',
    'oversized',
    'barrel_fists_la',
    'overhead_arms',
  ])
    expect(offered).not.toContain(id);
  expect(offered).toContain('battle_fists_la');

  choose('Unit Quirk', 'good_rep_1');
  press('Add Unit Quirk');
  // mechCost reads this id from the saved design.
  expect(save(store.getState()).quirks).toEqual(['good_rep_1']);
  press('Remove Good Reputation (1)');
  expect(store.getState().quirks).toBeUndefined();
});

it('offers only the weapon and unit quirks that fit together', () => {
  const { store, choose, press } = setup(load(atlas));
  const options = (label: string) =>
    Array.from(
      screen.getByRole('combobox', { name: label }).querySelectorAll('option'),
      (option) => option.value,
    );
  // 100 tons, with lasers in its arms.
  expect(options('Unit Quirk')).toEqual(
    expect.arrayContaining(['oversized', 'overhead_arms']),
  );
  choose('Unit Quirk', 'variable_range_targeting');
  press('Add Unit Quirk');
  expect(options('Unit Quirk')).not.toContain('improved_targeting_long');

  const laser = leftLaser(store.getState());
  choose('Weapon', laser.instanceId);
  expect(options('Weapon Quirk')).toContain('improved_cooling');
  // Only a four-legged 'Mech has the mount that turns all the way round.
  expect(options('Weapon Quirk')).toContain('direct_torso_mount');
  expect(options('Weapon Quirk')).not.toContain('direct_torso_mount_quad');
});

it.each([
  ['ac-20', true],
  ['lrm-20', true],
  ['rl10', true],
  ['plasma-rifle', true],
  ['medium-laser', false],
])('offers %s the Ammo Feed Problem quirk: %s', (id, fed) => {
  const state = load(atlas);
  const item = getEquipmentLookupService().getById(id)!;
  const ids = offeredWeaponQuirks(
    state,
    createMountedEquipment(item, 'mount'),
    [],
  ).map((quirk) => quirk.id);
  expect(ids.includes('ammo_feed_problems')).toBe(fed);
});

it("gives a 'Mech's TAG a weapon quirk that changes its shot", () => {
  const { store, choose, press } = setup(load(atlas));
  let instanceId = '';
  act(() => {
    const tag = getEquipmentLookupService().getById('tag')!;
    instanceId = store.getState().addEquipment(tag);
    store
      .getState()
      .updateEquipmentLocation(instanceId, MechLocation.LEFT_ARM, [10]);
  });

  choose('Weapon', instanceId);
  const offered = Array.from(
    screen
      .getByRole('combobox', { name: 'Weapon Quirk' })
      .querySelectorAll('option'),
    (option) => option.value,
  ).filter(Boolean);
  // A TAG makes no heat and has no ammunition: no cooling or feed quirk.
  expect(offered.sort()).toEqual([
    'accurate',
    'direct_torso_mount',
    'inaccurate',
    'misrepaired_weapon',
    'misreplaced_weapon',
    'stable_weapon',
  ]);
  choose('Weapon Quirk', 'accurate');
  press('Add Weapon Quirk');

  const saved = save(store.getState());
  expect(saved.weaponQuirks).toEqual({ 'LA:10:TAG': ['accurate'] });
  expect(save(load(saved)).weaponQuirks).toEqual(saved.weaponQuirks);

  const { attacker, fire } = catalogBattle(
    saved as unknown as CatalogUnitFile,
    1,
  );
  const tag = attacker.weapons.find((weapon) => /-tag-/.test(weapon.id))!;
  const { events } = fire([tag.id], [6, 6]);
  expect(JSON.stringify(events)).toContain('Accurate Weapon');
});
