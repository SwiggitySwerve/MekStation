/** @spec openspec/specs/multi-unit-tabs/spec.md */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { getAerospaceStore } from '@/stores/aerospaceStoreRegistry';
import { getBattleArmorStore } from '@/stores/battleArmorStoreRegistry';
import { getInfantryStore } from '@/stores/infantryStoreRegistry';
import { getProtoMechStore } from '@/stores/protoMechStoreRegistry';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { getVehicleStore } from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import {
  InfantryMotive,
  PLATOON_DEFAULTS,
} from '@/types/unit/InfantryInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';

import { createNewUnitWithRouting } from '../MultiUnitTabsCreateUnit';
import { NewTabModal } from '../NewTabModal';

function start() {
  const user = userEvent.setup();
  const navigateToTab = jest.fn();
  const onClose = jest.fn();
  const { createTab, addTab } = useTabManagerStore.getState();
  render(
    <NewTabModal
      isOpen
      onClose={onClose}
      onCreateUnit={(setup) =>
        createNewUnitWithRouting({ setup, createTab, addTab, navigateToTab })
      }
    />,
  );
  return {
    user,
    onClose,
    navigateToTab,
    async choose(name: string) {
      await user.click(screen.getByRole('radio', { name }));
    },
    async create() {
      await user.click(screen.getByRole('button', { name: 'Create Unit' }));
      expect(navigateToTab).toHaveBeenCalledTimes(1);
      const id = navigateToTab.mock.calls[0][0] as string;
      expect(useTabManagerStore.getState().activeTabId).toBe(id);
      expect(onClose).toHaveBeenCalledTimes(1);
      return id;
    },
  };
}

it('creates the exact BattleMech shown, including a non-preset weight and year', async () => {
  const { user, create, choose } = start();
  const dialog = screen.getByRole('dialog', { name: 'Create New Unit' });
  expect(dialog).not.toHaveTextContent('Copy Current');
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Tonnage' }),
    '65',
  );
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Walk MP' }),
    '4',
  );
  await choose('Clan');
  const year = screen.getByRole('spinbutton', { name: 'Year' });
  await user.clear(year);
  await user.type(year, '3052');
  expect(screen.getByRole('status')).toHaveTextContent(
    /65 t Heavy.*4\/6 MP.*260 engine.*Clan.*3052/,
  );
  const store = getUnitStore(await create());
  expect(store?.getState()).toMatchObject({
    tonnage: 65,
    year: 3052,
    engineRating: 260,
    techBase: TechBase.CLAN,
  });
});

it('keeps the default and clamps Walk MP visibly when the requested weight rises', async () => {
  const { user, create } = start();
  const weight = screen.getByRole('combobox', { name: 'Tonnage' });
  const walk = screen.getByRole('combobox', { name: 'Walk MP' });
  expect(weight).toHaveValue('50');
  expect(walk).toHaveValue('5');
  await user.selectOptions(weight, '100');
  expect(walk).toHaveValue('4');
  expect(getUnitStore(await create())?.getState()).toMatchObject({
    tonnage: 100,
    engineRating: 400,
    year: 3145,
  });
});

it('refuses an incomplete year with no partial tab and allows keyboard cancellation', async () => {
  const { user, onClose, navigateToTab } = start();
  await user.clear(screen.getByRole('spinbutton', { name: 'Year' }));
  await user.click(screen.getByRole('button', { name: 'Create Unit' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/Enter a year from/);
  expect(screen.getByRole('spinbutton', { name: 'Year' })).toHaveFocus();
  expect(navigateToTab).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await user.keyboard('{Escape}');
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('opens the selected vehicle with the advertised cruise and flank speeds', async () => {
  const { choose, create } = start();
  await choose('Vehicle');
  await choose('Medium Vehicle');
  expect(getVehicleStore(await create())?.getState()).toMatchObject({
    tonnage: 40,
    cruiseMP: 5,
    flankMP: 8,
  });
});

it('uses the light fighter thrust in the draft', async () => {
  const { choose, create } = start();
  await choose('Aerospace');
  await choose('Light Fighter');
  expect(getAerospaceStore(await create())?.getState()).toMatchObject({
    tonnage: 20,
    safeThrust: 7,
    maxThrust: 11,
  });
});

it('uses the actual suit class and squad size', async () => {
  const { choose, create } = start();
  await choose('Battle Armor');
  await choose('Heavy');
  await choose('Clan');
  expect(getBattleArmorStore(await create())?.getState()).toMatchObject({
    weightClass: BattleArmorWeightClass.HEAVY,
    squadSize: 5,
    techBase: TechBase.CLAN,
  });
});

it('uses the platoon composition for the selected motive instead of another rifle platoon', async () => {
  const { choose, create } = start();
  await choose('Infantry');
  await choose('Jump');
  const expected = PLATOON_DEFAULTS[InfantryMotive.JUMP];
  expect(getInfantryStore(await create())?.getState()).toMatchObject({
    infantryMotive: InfantryMotive.JUMP,
    squadSize: expected.troopersPerSquad,
    numberOfSquads: expected.squads,
  });
});

it('keeps the fixed Clan tech base of a ProtoMech and returns without changing BattleMech settings', async () => {
  const { choose, create, user } = start();
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Tonnage' }),
    '55',
  );
  await choose('ProtoMech');
  expect(screen.queryByRole('radio', { name: 'Inner Sphere' })).toBeNull();
  await choose('BattleMech');
  expect(screen.getByRole('combobox', { name: 'Tonnage' })).toHaveValue('55');
  await choose('ProtoMech');
  await choose('Heavy ProtoMech');
  expect(getProtoMechStore(await create())?.getState()).toMatchObject({
    tonnage: 7,
    techBase: TechBase.CLAN,
  });
});

it('offers quick fills without a radio selection that could overwrite a custom chassis', async () => {
  const { user } = start();
  const summary = screen.getByRole('status');
  expect(summary).toHaveTextContent(/19.0 t free/);
  const fill = screen.getByRole('button', { name: /Light.*25 t.*8\/12 MP/ });
  await user.click(fill);
  const tonnage = screen.getByRole('combobox', { name: 'Tonnage' });
  expect(tonnage).toHaveValue('25');
  expect(screen.getByRole('combobox', { name: 'Walk MP' })).toHaveDisplayValue(
    '8 walk / 12 run',
  );
  await user.selectOptions(tonnage, '65');
  fill.focus();
  await user.keyboard('{ArrowRight}');
  expect(tonnage).toHaveValue('65');
});

it.each([10, 15, 105, 200])(
  'offers the Structure tab tonnage range including %i t',
  async (tons) => {
    const { user, create } = start();
    const weight = screen.getByRole('combobox', { name: 'Tonnage' });
    await user.selectOptions(weight, String(tons));
    expect(screen.getByRole('status')).not.toHaveTextContent(/NaN|undefined/);
    expect(getUnitStore(await create())?.getState().tonnage).toBe(tons);
  },
);
