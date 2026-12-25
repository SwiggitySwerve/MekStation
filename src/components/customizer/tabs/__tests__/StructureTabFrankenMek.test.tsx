/**
 * The Structure tab's FrankenMek switch and donor tonnage fields, and the
 * armor limits that follow them.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { buildArmorData } from '@/components/customizer/tabs/ArmorTab.logic';
import { StructureTab } from '@/components/customizer/tabs/StructureTab';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import {
  createDefaultUnitState,
  type UnitState,
} from '@/unit-editor/unitState';

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: false }),
}));

function renderTab(patch: Partial<UnitState>) {
  const store = createUnitStore({
    ...createDefaultUnitState({
      name: 'Built',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
    ...patch,
  });
  render(
    <UnitStoreContext.Provider value={store}>
      <StructureTab />
    </UnitStoreContext.Provider>,
  );
  return store;
}

const frankenSwitch = () => screen.getByRole('switch', { name: 'FrankenMek' });

it('says why a Standard design cannot be a FrankenMek', () => {
  renderTab({});
  expect(frankenSwitch()).toBeDisabled();
  expect(
    screen.getByText(/needs the Experimental rules level/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/^Donor Tonnage/)).not.toBeInTheDocument();
});

it('turns a design into a FrankenMek and changes a donor tonnage', () => {
  const store = renderTab({ rulesLevel: RulesLevel.EXPERIMENTAL });
  fireEvent.click(frankenSwitch());
  expect(screen.getByRole('spinbutton', { name: 'Left Arm' })).toHaveValue(50);
  // The center torso is the Mek's own tonnage, so it has no stepper.
  expect(
    screen.queryByRole('spinbutton', { name: 'Center Torso' }),
  ).not.toBeInTheDocument();
  // The one type for the whole 'Mech gives way to the types above.
  expect(screen.queryByLabelText('Structure')).not.toBeInTheDocument();
  expect(screen.getByText('Set for each location above.')).toBeInTheDocument();

  fireEvent.click(
    screen.getByRole('button', { name: 'Decrease Left Arm tonnage' }),
  );
  expect(store.getState().frankenStructure?.locationTonnage?.LEFT_ARM).toBe(45);
  expect(screen.getByRole('spinbutton', { name: 'Left Arm' })).toHaveValue(45);
  // A leg is never lighter than the center torso.
  expect(
    screen.getByRole('button', { name: 'Decrease Left Leg tonnage' }),
  ).toBeDisabled();

  fireEvent.click(frankenSwitch());
  expect(store.getState().frankenStructure).toBeUndefined();
  expect(screen.getByLabelText('Structure')).toBeEnabled();
});

it('changes the structure type of one location', () => {
  const store = renderTab({ rulesLevel: RulesLevel.EXPERIMENTAL });
  fireEvent.click(frankenSwitch());
  const arm = screen.getByLabelText('Left Arm Structure');
  const names = () =>
    Array.from(arm.querySelectorAll('option'), (option) => option.textContent);
  expect(arm).toHaveValue(InternalStructureType.STANDARD);
  expect(names()).not.toContain('Endo Steel (Clan)');

  fireEvent.change(arm, {
    target: { value: InternalStructureType.ENDO_STEEL_IS },
  });
  expect(arm).toHaveValue(InternalStructureType.ENDO_STEEL_IS);
  expect(store.getState().equipment.map(({ location }) => location)).toEqual([
    MechLocation.LEFT_ARM,
    MechLocation.LEFT_ARM,
  ]);
  const cost = () =>
    screen.getByText('Set for each location above.').nextSibling?.textContent;
  expect(cost()).toMatch(/ 2 slots$/);
  // A slot that has no place yet still has to go somewhere.
  act(() =>
    store.setState(({ equipment: [first, ...rest] }) => ({
      equipment: [{ ...first, location: undefined, slots: [] }, ...rest],
    })),
  );
  expect(cost()).toMatch(/ 2 slots$/);

  // A mixed design may use the other tech base's types.
  act(() => store.setState({ techBaseMode: TechBaseMode.MIXED }));
  expect(names()).toContain('Endo Steel (Clan)');
});

it('shows armor limits by donor tonnage', () => {
  const store = renderTab({ rulesLevel: RulesLevel.EXPERIMENTAL });
  store.getState().setFrankenMek(true);
  store.getState().setFrankenDonorTonnage(MechLocation.LEFT_ARM, 20);
  const { tonnage, configuration, armorAllocation, frankenStructure } =
    store.getState();
  const rows = buildArmorData(
    tonnage,
    configuration,
    armorAllocation,
    frankenStructure,
  );
  expect(
    rows.find((row) => row.location === MechLocation.LEFT_ARM)?.maximum,
  ).toBe(6);
  expect(
    rows.find((row) => row.location === MechLocation.RIGHT_ARM)?.maximum,
  ).toBe(16);
});

it('takes a retyped base chassis heat sink count without inventing one', () => {
  const store = renderTab({
    isOmni: true,
    heatSinkCount: 20,
    baseChassisHeatSinks: 12,
  });
  const field = screen.getByRole('spinbutton', {
    name: 'Base chassis heat sinks',
  });

  fireEvent.change(field, { target: { value: '' } });
  expect(field).toHaveValue(null);
  fireEvent.change(field, { target: { value: '0' } });
  fireEvent.blur(field);
  expect(store.getState().baseChassisHeatSinks).toBe(12);

  fireEvent.change(field, { target: { value: '5' } });
  expect(store.getState().baseChassisHeatSinks).toBe(5);
  expect(field).toHaveValue(5);
});
