/**
 * The Structure tab's FrankenMek switch and donor tonnage fields, and the
 * armor limits that follow them.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { buildArmorData } from '@/components/customizer/tabs/ArmorTab.logic';
import { StructureTab } from '@/components/customizer/tabs/StructureTab';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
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
  expect(screen.queryByText('Donor Tonnage')).not.toBeInTheDocument();
});

it('turns a design into a FrankenMek and changes a donor tonnage', () => {
  const store = renderTab({ rulesLevel: RulesLevel.EXPERIMENTAL });
  fireEvent.click(frankenSwitch());
  expect(screen.getByRole('spinbutton', { name: 'Left Arm' })).toHaveValue(50);
  // The center torso is the Mek's own tonnage, so it has no stepper.
  expect(
    screen.queryByRole('spinbutton', { name: 'Center Torso' }),
  ).not.toBeInTheDocument();
  expect(screen.getByLabelText('Structure')).toBeDisabled();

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
