import { fireEvent, render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { bindInfantry } from '@/services/printing/svgRecordSheetRenderer/infantry/bindings';
import { renderInfantrySVG } from '@/services/printing/svgRecordSheetRenderer/infantryRenderer';
import { INFANTRY_TEMPLATE_IDS } from '@/services/printing/svgRecordSheetRenderer/templateElementIds';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { addGun } from '@/stores/__tests__/fieldGunEdits.test-helpers';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import {
  createInfantryStore,
  InfantryStoreContext,
} from '@/stores/useInfantryStore';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  InfantryArmorKit,
  InfantrySpecialization,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultInfantryState,
  InfantryBVWeaponField,
} from '@/unit-editor/infantryState';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { BattleArmorCustomizer } from '../battlearmor/BattleArmorCustomizer';
import { CustomizerConfirmationProvider } from '../dialogs/CustomizerConfirmationProvider';
import { buildInfantryUnitObject } from '../infantry/buildInfantryUnitObject';
import { InfantryCustomizer } from '../infantry/InfantryCustomizer';
import { InfantrySecondaryWeaponsTab } from '../infantry/InfantrySecondaryWeaponsTab';
import { QuickSheet } from '../preview/QuickSheet';

jest.mock('../equipment/EquipmentBrowser', () => ({
  EquipmentBrowser: () => null,
}));
function unit(file: string) {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join('public/data/units', file), 'utf8')),
  );
}
function infantry(
  doc = unit('infantry/aa-jump-infantry-292nd-league-regulars.json'),
) {
  const config = mapInfantryDefinition(doc);
  return createInfantryStore({
    ...createDefaultInfantryState(config),
    ...config,
  });
}
function squad() {
  return createBattleArmorStore(
    mapBattleArmorDefinitionToState(
      unit('battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json'),
    ),
  );
}
function renderPlatoon(store: ReturnType<typeof infantry>, readOnly = false) {
  render(
    <CustomizerConfirmationProvider
      scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
    >
      <InfantryCustomizer
        store={store}
        initialTab="platoon"
        readOnly={readOnly}
      />
    </CustomizerConfirmationProvider>,
  );
}
function selectTab(name: string) {
  fireEvent.click(screen.getByRole('tab', { name }));
}
function choice(name: string) {
  return screen.getByRole('combobox', { name }) as HTMLSelectElement;
}
const change = (el: HTMLElement, value: string) =>
  fireEvent.change(el, { target: { value } });
const service = new RecordSheetService();
beforeEach(() => localStorage.clear());

test('the platoon shows live squad controls without redundant editors or development instructions', () => {
  const store = infantry();
  renderPlatoon(store);
  expect(screen.queryByRole('combobox', { name: 'Primary Weapon' })).toBeNull();
  expect(screen.queryByText('Secondary Weapon (Optional)')).toBeNull();
  expect(screen.getByRole('spinbutton', { name: 'Squads' })).toHaveProperty(
    'value',
    '3',
  );
  expect(
    screen.getByRole('spinbutton', { name: 'Troopers / Squad' }),
  ).toHaveProperty('value', '7');
});

test('an imported primary stays selected and uses a readable catalog name until changed', () => {
  const store = infantry();
  renderPlatoon(store);
  selectTab('Primary Weapon');
  const primary = choice('Primary Weapon');
  expect(primary.selectedOptions[0].textContent).toBe(
    'Auto-Rifle (Modern, Generic)',
  );
  expect(store.getState().primaryWeapon).toBe('InfantryAssaultRifle');
  expect(store.getState().primaryWeaponId).toBe('infantryassaultrifle');
  change(primary, 'inf-rifle');
  expect(primary.selectedOptions[0].textContent).toBe('Rifle');
  expect(store.getState().primaryWeapon).toBe('Rifle');
  expect(store.getState().primaryWeaponId).toBe('inf-rifle');
  expect(store.getState().secondaryWeaponCount).toBe(2);
});

test('the secondary weapon tab does not multiply the per-squad ratio by the number of squads', () => {
  const store = infantry();
  render(
    <InfantryStoreContext.Provider value={store}>
      <InfantrySecondaryWeaponsTab />
    </InfantryStoreContext.Provider>,
  );
  change(choice('Secondary Weapon (Optional)'), 'inf-srm2');
  expect(store.getState().secondaryWeaponCount).toBe(1);
});

test('secondary selection and the sheet use the same per-squad quantity, including clearing the selection', () => {
  // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
  // BLKInfantryFile.java:114-116, ConvInfantry.java:1523-1552.
  const store = infantry();
  renderPlatoon(store);
  selectTab('Secondary Weapons');
  const secondary = choice('Secondary Weapon (Optional)');
  expect(secondary.selectedOptions[0].textContent).toBe(
    'AA Weapon (Mk. 2, Man-Portable)',
  );
  expect(screen.getByText('2 per squad')).toBeTruthy();
  change(secondary, 'inf-srm2');
  expect(store.getState().secondaryWeaponCount).toBe(1);
  expect(screen.getByText('1 per squad')).toBeTruthy();
  const data = service.extractData(buildInfantryUnitObject(store.getState()));
  if (data.unitType !== 'infantry') throw Error('Expected infantry sheet');
  expect(data.secondaryWeapons[0]).toMatchObject({
    name: 'SRM Launcher',
    count: 1,
  });
  change(secondary, '');
  expect(store.getState().secondaryWeaponCount).toBe(0);
  expect(store.getState().secondaryWeaponId).toBeUndefined();
});
test('a catalog unit keeps its BV through editor weapon choices and a save', () => {
  const store = infantry();
  renderPlatoon(store);
  selectTab('Primary Weapon');
  change(choice('Primary Weapon'), 'inf-rifle');
  selectTab('Secondary Weapons');
  change(choice('Secondary Weapon (Optional)'), 'inf-srm2');
  const edited = store.getState();
  expect(edited.bvUnavailableWeapon).toBeUndefined();
  expect(edited.bvBreakdown?.primaryBV).toBeGreaterThan(0);
  expect(edited.bvBreakdown?.secondaryBV).toBeGreaterThan(0);
  expect(screen.queryByRole('note')).toBeNull();
  const saved = serializeCustomSmallUnitState(edited, {
    id: 'custom-aa-jump',
    chassis: edited.chassis,
    variant: edited.model,
    era: Era.DARK_AGE,
  });
  const source = infantry(
    UnitContract.parse(JSON.parse(JSON.stringify(saved))),
  ).getState();
  expect(source.bvBreakdown?.final).toBe(edited.bvBreakdown?.final);
});
test('a weapon that names nothing keeps the sheet and explains how to restore BV', () => {
  const store = createInfantryStore({
    ...infantry().getState(),
    primaryWeapon: 'Phaser',
    primaryWeaponId: 'no-such-primary',
    secondaryWeapon: 'Blaster',
    secondaryWeaponId: 'no-such-secondary',
    secondaryWeaponCount: 1,
  });
  renderPlatoon(store);
  selectTab('Secondary Weapons');
  const source = store.getState();
  expect(source.bvBreakdown).toBeUndefined();
  expect(source.bvUnavailableWeapon?.field).toBe(
    InfantryBVWeaponField.Secondary,
  );
  const input = buildInfantryUnitObject(source);
  expect(input.battleValue).toBeUndefined();
  const sheet = service.extractData(input);
  if (sheet.unitType !== 'infantry') throw Error('Expected an infantry sheet');
  expect(sheet.header.battleValue).toBeUndefined();
  expect(sheet.secondaryWeapons[0]).toMatchObject({ name: 'Blaster' });
  expect(screen.getByRole('note').textContent).toMatch(
    /Blaster.*choose a secondary weapon with BV or select None/i,
  );
  change(choice('Secondary Weapon (Optional)'), '');
  expect(screen.queryByRole('note')).toBeNull();
  expect(store.getState().bvUnavailableWeapon?.field).toBe(
    InfantryBVWeaponField.Primary,
  );
  selectTab('Primary Weapon');
  expect(screen.getByRole('note').textContent).toMatch(
    /Phaser.*choose a primary weapon with BV/i,
  );
  const primary = choice('Primary Weapon');
  expect(primary.getAttribute('aria-describedby')).toBe(
    screen.getByRole('note').id,
  );
  change(primary, 'inf-laser-rifle');
  expect(screen.queryByRole('note')).toBeNull();
  const corrected = store.getState();
  expect(corrected.bvUnavailableWeapon).toBeUndefined();
  expect(corrected.bvBreakdown?.final).toBeGreaterThan(0);
  expect(buildInfantryUnitObject(corrected).battleValue).toBe(
    corrected.bvBreakdown?.final,
  );
});
test('a new platoon counts the weapons picked in the editor', () => {
  const store = createInfantryStore(
    createDefaultInfantryState({ chassis: 'Rifle Platoon' }),
  );
  renderPlatoon(store);
  expect(store.getState().bvBreakdown?.final).toBe(55);
  selectTab('Primary Weapon');
  change(choice('Primary Weapon'), 'inf-auto-rifle');
  expect(store.getState().bvBreakdown?.final).toBe(90);
  change(choice('Primary Weapon'), 'inf-rifle');
  expect(choice('Primary Weapon').selectedOptions[0].textContent).toBe('Rifle');
  expect(store.getState().bvBreakdown?.final).toBe(55);
  expect(screen.queryByRole('note')).toBeNull();
});
test('Specialization edits the same platoon as the Overview and the record sheet', () => {
  const store = infantry();
  renderPlatoon(store);
  selectTab('Specialization');
  change(choice('Specialization'), InfantrySpecialization.MARINE);
  expect(store.getState().specialization).toBe(InfantrySpecialization.MARINE);
  expect(choice('Armor Kit')).toHaveProperty(
    'value',
    store.getState().armorKit,
  );
  selectTab('Platoon');
  selectTab('Specialization');
  expect(choice('Specialization')).toHaveProperty(
    'value',
    InfantrySpecialization.MARINE,
  );
});
test('an incompatible imported kit remains visible with a correction until it is changed', () => {
  const store = infantry();
  store.getState().setArmorKit(InfantryArmorKit.SNEAK_CAMO_IR);
  renderPlatoon(store);
  selectTab('Specialization');
  const kit = choice('Armor Kit');
  expect(kit.selectedOptions[0].textContent).toBe(
    InfantryArmorKit.SNEAK_CAMO_IR,
  );
  expect(kit.getAttribute('aria-invalid')).toBe('true');
  const message = screen.getByRole('alert');
  expect(message.textContent).toMatch(/Foot.*Platoon|another armor kit/i);
  expect(message.textContent).not.toMatch(/VAL-INF/);
  expect(kit.getAttribute('aria-describedby')).toBe(message.id);
  change(kit, InfantryArmorKit.FLAK);
  expect(kit.value).toBe(InfantryArmorKit.FLAK);
  expect(screen.queryByRole('alert')).toBeNull();
});
test('read-only infantry sections cannot change the loaded unit', () => {
  const store = infantry();
  renderPlatoon(store, true);
  for (const [name, label] of [
    ['Primary Weapon', 'Primary Weapon'],
    ['Secondary Weapons', 'Secondary Weapon (Optional)'],
    ['Specialization', 'Specialization'],
  ]) {
    selectTab(name);
    expect(choice(label)).toHaveProperty('disabled', true);
  }
  expect(
    screen.getByRole('checkbox', { name: "Anti-'Mech Training" }),
  ).toHaveProperty('disabled', true);
});

test('Quick Sheet distinguishes imported equipment names and quantities from stored tokens', () => {
  const data = service.extractData(
    buildInfantryUnitObject(infantry().getState()),
  );
  render(<QuickSheet readSheet={() => data} />);
  const sheet = screen.getByRole('region', { name: 'Quick Sheet' });
  expect(sheet.textContent).toContain('Auto-Rifle (Modern, Generic)');
  expect(sheet.textContent).not.toContain('InfantryAssaultRifle');
  expect(sheet.textContent).toContain('2 per squad');
});

/** What a read-only value says under its name. */
const shown = (label: string): string | null | undefined =>
  screen.getByText(label).nextElementSibling?.textContent;

test('the dedicated arm controls use live manipulator actions and preserve the other arm', () => {
  const store = squad();
  render(<BattleArmorCustomizer store={store} initialTab="manipulators" />);
  change(choice('Right Manipulator'), ManipulatorType.NONE);
  expect(store.getState().rightManipulator).toBe(ManipulatorType.NONE);
  expect(store.getState().leftManipulator).toBe(ManipulatorType.BASIC);
  selectTab('Chassis');
  expect(shown('Right Manipulator')).toBe(ManipulatorType.NONE);
});
test('Jump/UMU uses the existing propulsion actions and persists the change on the unit', () => {
  const store = squad();
  render(<BattleArmorCustomizer store={store} initialTab="jumpUMU" />);
  change(screen.getByRole('spinbutton', { name: 'Jump MP' }), '2');
  expect(store.getState().jumpMP).toBe(2);
  selectTab('Chassis');
  expect(shown('Jump MP')).toBe('2');
});
test('AP displays the imported assignments without inventing a second carrier or removing one', () => {
  const store = squad();
  const equipment = store.getState().equipment;
  render(<BattleArmorCustomizer store={store} initialTab="apWeapons" />);
  expect(
    screen.getByRole('checkbox', { name: 'Anti-Personnel Mount' }),
  ).toHaveProperty('checked', true);
  expect(screen.getByText('Auto-Rifle (Modern, Generic)')).toBeTruthy();
  expect(screen.getByText(/Left Arm/)).toBeTruthy();
  expect(screen.getByText(/assignments.*read.only/i)).toBeTruthy();
  const mount = screen.getByRole('checkbox', { name: 'Anti-Personnel Mount' });
  expect(mount).toHaveProperty('disabled', true);
  fireEvent.click(mount);
  expect(store.getState().hasAPMount).toBe(true);
  expect(store.getState().equipment).toBe(equipment);
});
test('Squad and AP show one assignment with its catalog name, and the mount unlocks after removal', () => {
  const store = squad();
  render(<BattleArmorCustomizer store={store} initialTab="apWeapons" />);
  expect(
    screen.getByRole('checkbox', { name: 'Anti-Personnel Mount' }),
  ).toHaveProperty('disabled', true);
  selectTab('Squad');
  const label = 'Auto-Rifle (Modern, Generic)';
  expect(
    screen.getByRole('combobox', { name: 'Location of ' + label }),
  ).toHaveProperty('value', 'Left Arm');
  fireEvent.click(screen.getByRole('button', { name: 'Remove ' + label }));
  selectTab('AP Weapons');
  expect(screen.queryByText(label)).toBeNull();
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Anti-Personnel Mount' }),
  );
  expect(store.getState().hasAPMount).toBe(false);
});
test('Modular Weapons exposes the supported squad flag and explains why individual links are unavailable', () => {
  const store = squad();
  render(<BattleArmorCustomizer store={store} initialTab="modularWeapons" />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Modular Mount' }));
  expect(store.getState().hasModularMount).toBe(true);
  expect(
    screen.getByText(/individual.*assignments.*not supported/i),
  ).toBeTruthy();
  const state = store.getState();
  const saved = serializeCustomSmallUnitState(state, {
    id: 'custom-achileus',
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
  const restored = mapBattleArmorDefinitionToState(
    UnitContract.parse(JSON.parse(JSON.stringify(saved))),
  );
  expect(restored.hasModularMount).toBe(true);
  expect(restored.equipment.filter((m) => m.isAPMount)).toHaveLength(1);
});
test('all four dedicated Battle Armor sections preserve read-only access', () => {
  const store = squad();
  render(<BattleArmorCustomizer store={store} readOnly initialTab="chassis" />);
  for (const [name, label] of [
    ['Manipulators', 'Left Manipulator'],
    ['Jump/UMU', 'Motion Type'],
    ['AP Weapons', 'Anti-Personnel Mount'],
    ['Modular Weapons', 'Modular Mount'],
  ]) {
    selectTab(name);
    expect(screen.getByLabelText(label)).toHaveProperty('disabled', true);
  }
});

test('a platoon with two kinds of field gun names each kind with its own count', () => {
  const store = createInfantryStore(
    createDefaultInfantryState({ chassis: 'Rifle Platoon' }),
  );
  for (const id of ['mg', 'flamer']) {
    const entry = findFieldGunById(id);
    if (!entry) throw Error(`No field gun ${id}`);
    addGun(store, buildFieldGun(entry));
  }
  const data = service.extractData(buildInfantryUnitObject(store.getState()));
  if (data.unitType !== 'infantry') throw Error('Expected an infantry sheet');

  render(<QuickSheet readSheet={() => data} />);
  const sheet = screen.getByRole('region', { name: 'Quick Sheet' });
  expect(sheet.textContent).toContain('1 × Machine Gun');
  expect(sheet.textContent).toContain('1 × Flamer');

  // The printed template has one field gun row.
  const { texts } = bindInfantry(data);
  expect(texts[INFANTRY_TEMPLATE_IDS.fieldGunType]).toBe('Machine Gun, Flamer');
  expect(texts[INFANTRY_TEMPLATE_IDS.fieldGunQty]).toBe('1, 1');

  const fallback = renderInfantrySVG(data);
  expect(fallback).toContain('Machine Gun x 1');
  expect(fallback).toContain('Flamer x 1');
});
