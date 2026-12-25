/**
 * Removing and restoring arm actuators on the rendered Critical Slots tab.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { CriticalSlotsTab } from '@/components/customizer/tabs/CriticalSlotsTab';
import { useUnitValidation } from '@/hooks/useUnitValidation';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';
import { MechLocation } from '@/types/construction';
import { EquipmentCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

const LEFT = MechLocation.LEFT_ARM;

beforeEach(() => localStorage.clear());

function loadAtlas() {
  return new UnitLoaderService().mapToUnitState(parseUnit(atlas), false);
}

function Problems(): React.ReactElement {
  const { result } = useUnitValidation({ debounceMs: 0 });
  const errors = result?.results.flatMap((rule) => rule.errors) ?? [];
  return (
    <ul aria-label="Problems">
      {errors.map((error, index) => (
        <li key={index}>{error.message}</li>
      ))}
    </ul>
  );
}

function setup(state = loadAtlas()) {
  const store = createUnitStore(state);
  render(
    <UnitStoreContext.Provider value={store}>
      <CriticalSlotsTab />
      <Problems />
    </UnitStoreContext.Provider>,
  );
  const leftArm = () =>
    within(
      within(screen.getByTestId('critical-slots-grid-desktop')).getByRole(
        'group',
        { name: 'Left Arm critical slots' },
      ),
    );
  const press = (name: string) =>
    fireEvent.click(leftArm().getByRole('button', { name }));
  return { store, leftArm, press };
}

function reload(state: ReturnType<typeof loadAtlas>) {
  const saved = serializeCustomUnitState(state, {
    id: 'custom-atlas-actuators',
    chassis: 'Atlas',
    variant: 'Regression',
    era: Era.STAR_LEAGUE,
  });
  return new UnitLoaderService().mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
}

it('removes the hand, then the lower arm with its hand, and keeps both through save and undo', () => {
  const { store, leftArm, press } = setup();
  expect(leftArm().getByText('Hand')).toBeInTheDocument();

  press('Remove Hand');
  expect(leftArm().queryByText('Hand')).not.toBeInTheDocument();
  expect(leftArm().getByText('Lower Arm')).toBeInTheDocument();
  expect(reload(store.getState()).armActuators?.[LEFT]).toEqual({
    lowerArm: true,
    hand: false,
  });

  press('Restore Hand');
  press('Remove Lower Arm');
  expect(leftArm().queryByText('Lower Arm')).not.toBeInTheDocument();
  expect(leftArm().queryByText('Hand')).not.toBeInTheDocument();
  const reloaded = reload(store.getState());
  expect(reloaded.armActuators?.[LEFT]).toEqual({
    lowerArm: false,
    hand: false,
  });
  expect(reloaded.armActuators?.[MechLocation.RIGHT_ARM]).toEqual({
    lowerArm: true,
    hand: true,
  });

  act(() => getUnitEditHistory(store).getState().undo());
  expect(leftArm().getByText('Hand')).toBeInTheDocument();
});

it('restores a hand together with the lower arm it hangs from', () => {
  const { store, press } = setup();
  press('Remove Lower Arm');
  press('Restore Hand');
  expect(store.getState().armActuators?.[LEFT]).toEqual({
    lowerArm: true,
    hand: true,
  });
});

it('moves equipment out of a restored cell to Needs Placement', () => {
  const { store, press } = setup();
  press('Remove Hand');
  const laser = store
    .getState()
    .equipment.find((item) => item.location === LEFT)!;
  act(() =>
    store.getState().updateEquipmentLocation(laser.instanceId, LEFT, [3]),
  );

  press('Restore Hand');

  const moved = store
    .getState()
    .equipment.find((item) => item.instanceId === laser.instanceId)!;
  expect(moved.location).toBeUndefined();
  expect(
    screen.getByRole('region', { name: 'Equipment to place' }),
  ).toHaveTextContent(laser.name);
});

it('refuses to restore onto fixed OmniMech equipment and says why', () => {
  const state = loadAtlas();
  const { store, leftArm, press } = setup({ ...state, isOmni: true });
  press('Remove Hand');
  act(() =>
    store.setState((current) => ({
      equipment: current.equipment.map((item) =>
        item.location === LEFT
          ? { ...item, slots: [3], isOmniPodMounted: false }
          : item,
      ),
    })),
  );

  expect(
    leftArm().getByRole('button', { name: 'Restore Hand' }),
  ).toBeDisabled();
  expect(
    leftArm().getByText(
      /is fixed equipment in the Hand cell, so the Hand cannot be restored\.$/,
    ),
  ).toBeInTheDocument();
});

it('says once why neither the lower arm nor the hand can come back', () => {
  const state = loadAtlas();
  const { store, leftArm, press } = setup({ ...state, isOmni: true });
  press('Remove Lower Arm');
  act(() =>
    store.setState((current) => ({
      equipment: current.equipment.map((item) =>
        item.location === LEFT
          ? { ...item, slots: [2], isOmniPodMounted: false }
          : item,
      ),
    })),
  );

  expect(leftArm().getAllByText(/cannot be restored\.$/)).toHaveLength(1);
});

it('accepts a flail once the player removes the hand', () => {
  const state = loadAtlas();
  const { press } = setup({
    ...state,
    equipment: [
      ...state.equipment,
      {
        instanceId: 'flail-1',
        equipmentId: 'flail',
        name: 'Flail',
        category: EquipmentCategory.PHYSICAL_WEAPON,
        weight: 5,
        criticalSlots: 4,
        location: LEFT,
        slots: [5, 6, 7, 8],
        heat: 0,
        techBase: state.techBase,
        isRearMounted: false,
        isRemovable: true,
        isOmniPodMounted: false,
      },
    ],
  });
  const refusal =
    'Flail takes the place of the hand, so the Left Arm cannot have a hand actuator.';
  expect(screen.getByText(refusal)).toBeInTheDocument();

  press('Remove Hand');

  expect(screen.queryByText(refusal)).not.toBeInTheDocument();
});
