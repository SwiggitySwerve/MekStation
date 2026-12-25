/**
 * An Unofficial design shows as Unofficial in every family's editor, saves as
 * such, and takes the player's pick of another level, Standard included.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { buildDuplicateUnitState } from '@/stores/unit/duplicateUnitState';
import { mergeUnitDraftState } from '@/stores/unit/mergeUnitDraftState';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';
import { createInfantryStore } from '@/stores/useInfantryStore';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { UnitContract } from '@/types/contracts';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { getUnitDraftFingerprint } from '@/unit-editor/unitEditSnapshot';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import {
  isStillUnofficial,
  shownRulesLevel,
} from '@/utils/serialization/unofficialRulesLevel';

import { VehicleOverviewTab } from '../NonMechOverviewTabs';
import { OverviewTab } from '../OverviewTab';
import { serializeCustomLibraryState } from '../unitLibrarySave';

const definition = (file: string) =>
  UnitContract.parse(
    JSON.parse(
      readFileSync(join(process.cwd(), 'public/data/units', file), 'utf8'),
    ),
  );

const mech = (file: string) =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(definition(`battlemechs/${file}.json`)),
    true,
  );
const scorpion = () => mech('6-dark-age/standard/Scorpion SCP-1B');
const hovercraft = () =>
  mapToVehicleState(
    definition('vehicles/Boreas Cavalry Hovercraft (Prime).json'),
  );
const platoon = () => {
  const config = mapInfantryDefinition(
    definition('infantry/clan-foot-point-lrm.json'),
  );
  return { ...createDefaultInfantryState(config), ...config };
};

const techLevel = () => screen.getByRole('combobox', { name: 'Tech Level' });
const pick = (value: string) =>
  fireEvent.change(techLevel(), { target: { value } });

it('shows a BattleMech as Unofficial without changing its draft', () => {
  const store = createUnitStore(scorpion());
  const before = getUnitDraftFingerprint(store.getState());
  render(
    <UnitStoreContext.Provider value={store}>
      <OverviewTab />
    </UnitStoreContext.Provider>,
  );
  expect(techLevel()).toHaveValue('Unofficial');
  expect(store.getState().rulesLevel).toBe(RulesLevel.STANDARD);
  expect(getUnitDraftFingerprint(store.getState())).toBe(before);

  const saved = () =>
    serializeCustomUnitState(store.getState(), {
      id: 'x',
      chassis: 'Scorpion',
      variant: 'SCP-1B',
      era: 'DARK_AGE' as never,
    }).rulesLevel;
  expect(saved()).toBe('UNOFFICIAL');

  pick(RulesLevel.ADVANCED);
  expect(techLevel()).toHaveValue(RulesLevel.ADVANCED);
  expect(saved()).toBe('ADVANCED');
  pick('Unofficial');
  expect(techLevel()).toHaveValue('Unofficial');
  expect(saved()).toBe('UNOFFICIAL');
  pick(RulesLevel.STANDARD);
  expect(techLevel()).toHaveValue(RulesLevel.STANDARD);
  expect(saved()).toBe('STANDARD');
});

it('undoes and redoes the pick of Standard for an Unofficial BattleMech', () => {
  const store = createUnitStore(scorpion());
  const history = getUnitEditHistory(store);
  const loaded = getUnitDraftFingerprint(store.getState());
  const shown = () => shownRulesLevel(store.getState());
  expect(store.getState().isModified).toBe(false);

  store.getState().pickRulesLevel(RulesLevel.STANDARD);
  expect(shown()).toBe(RulesLevel.STANDARD);
  expect(store.getState().isModified).toBe(true);
  expect(history.getState()).toMatchObject({
    canUndo: true,
    undoLabel: 'pick Rules Level',
  });

  history.getState().undo();
  expect(shown()).toBe('Unofficial');
  expect(store.getState().isModified).toBe(false);
  expect(getUnitDraftFingerprint(store.getState())).toBe(loaded);

  history.getState().redo();
  expect(shown()).toBe(RulesLevel.STANDARD);
  expect(store.getState().isModified).toBe(true);

  // Unofficial stays on offer, and picking it is the loaded design again.
  store.getState().pickRulesLevel('Unofficial');
  expect(shown()).toBe('Unofficial');
  expect(store.getState().isModified).toBe(false);
});

it.each([
  '6-dark-age/standard/Scorpion SCP-1B',
  '1-age-of-war/advanced/Thorn THE-N',
])(
  'writes nothing about it into the fingerprint of %s unless its level needs it',
  (file) => {
    const state = mech(file);
    const store = createUnitStore(state);
    const loaded = getUnitDraftFingerprint(state);
    const loadedLevel = shownRulesLevel(state);
    // An extra field would turn every existing library receipt into "changed".
    expect(JSON.parse(loaded)).not.toHaveProperty('unofficial');
    store.getState().pickRulesLevel(RulesLevel.ADVANCED);
    expect(
      JSON.parse(getUnitDraftFingerprint(store.getState())),
    ).not.toHaveProperty('unofficial');
    store.getState().pickRulesLevel(loadedLevel);
    expect(getUnitDraftFingerprint(store.getState())).toBe(loaded);
  },
);

it('keeps the pick of Standard in a stored draft and in a copy', () => {
  const store = createUnitStore(scorpion());
  store.getState().pickRulesLevel(RulesLevel.STANDARD);
  const stored = JSON.parse(
    localStorage.getItem(`megamek-unit-${store.getState().id}`)!,
  ).state;
  const reloaded = mergeUnitDraftState(scorpion(), stored);
  expect(shownRulesLevel(reloaded)).toBe(RulesLevel.STANDARD);
  expect(shownRulesLevel(buildDuplicateUnitState(store.getState()))).toBe(
    RulesLevel.STANDARD,
  );
});

it('lets an Unofficial vehicle be picked as Standard', () => {
  const store = createVehicleStore(hovercraft());
  render(
    <VehicleStoreContext.Provider value={store}>
      <VehicleOverviewTab />
    </VehicleStoreContext.Provider>,
  );
  expect(techLevel()).toHaveValue('Unofficial');
  pick(RulesLevel.STANDARD);
  expect(techLevel()).toHaveValue(RulesLevel.STANDARD);
  expect(serializeCustomLibraryState(store.getState()).rulesLevel).toBe(
    'STANDARD',
  );
});

it('saves the picked level of an Unofficial platoon', () => {
  const store = createInfantryStore(platoon());
  expect(shownRulesLevel(store.getState())).toBe('Unofficial');
  expect(serializeCustomLibraryState(store.getState()).rulesLevel).toBe(
    'UNOFFICIAL',
  );
  store.getState().pickRulesLevel(RulesLevel.STANDARD);
  expect(shownRulesLevel(store.getState())).toBe(RulesLevel.STANDARD);
  expect(serializeCustomLibraryState(store.getState()).rulesLevel).toBe(
    'STANDARD',
  );
});

it('reads the loaded word from a personnel or ProtoMek source', () => {
  const tagged = {
    rulesLevel: RulesLevel.STANDARD,
    librarySource: { rulesLevel: 'UNOFFICIAL' },
  };
  expect(isStillUnofficial(tagged)).toBe(true);
  expect(
    isStillUnofficial({ ...tagged, rulesLevel: RulesLevel.ADVANCED }),
  ).toBe(false);
});
