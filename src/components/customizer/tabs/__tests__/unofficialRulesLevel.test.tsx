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

const scorpion = () =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(
      definition('battlemechs/6-dark-age/standard/Scorpion SCP-1B.json'),
    ),
    true,
  );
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
