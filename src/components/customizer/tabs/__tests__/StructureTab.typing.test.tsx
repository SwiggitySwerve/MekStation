import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { StructureTab } from '@/components/customizer/tabs/StructureTab';
import { createNewUnitStore, UnitStoreContext } from '@/stores/useUnitStore';
import { TechBase } from '@/types/enums/TechBase';

function openStructureTab() {
  const store = createNewUnitStore({
    name: 'Typing',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  render(
    <UnitStoreContext.Provider value={store}>
      <StructureTab />
    </UnitStoreContext.Provider>,
  );
  return { store, user: userEvent.setup() };
}

describe('typing into the number fields of the Structure tab', () => {
  it('keeps a half-typed tonnage and takes the finished number', async () => {
    const { store, user } = openStructureTab();
    const field = screen.getByRole('spinbutton', { name: 'Tonnage' });

    await user.tripleClick(field);
    await user.keyboard('7');
    expect(field).toHaveValue(7);
    expect(store.getState().tonnage).toBe(50);

    await user.keyboard('5');
    expect(field).toHaveValue(75);
    expect(store.getState().tonnage).toBe(75);
  });

  it('keeps a half-typed heat sink count and takes the finished number', async () => {
    const { store, user } = openStructureTab();
    const field = screen.getByRole('spinbutton', { name: 'Heat sink count' });

    await user.tripleClick(field);
    await user.keyboard('1');
    expect(field).toHaveValue(1);

    await user.keyboard('5');
    expect(field).toHaveValue(15);
    expect(store.getState().heatSinkCount).toBe(15);
  });

  it('brings a number below the minimum up when the field is left', async () => {
    const { store, user } = openStructureTab();
    const field = screen.getByRole('spinbutton', { name: 'Tonnage' });

    await user.tripleClick(field);
    await user.keyboard('7');
    await user.tab();

    expect(store.getState().tonnage).toBe(10);
    expect(field).toHaveValue(10);
  });

  it('brings a number below the minimum up on Enter', async () => {
    const { store, user } = openStructureTab();
    const field = screen.getByRole('spinbutton', { name: 'Heat sink count' });

    await user.tripleClick(field);
    await user.keyboard('3{Enter}');

    expect(store.getState().heatSinkCount).toBe(10);
    expect(field).toHaveValue(10);
  });

  it('puts the old number back when an emptied field is left', async () => {
    const { store, user } = openStructureTab();
    const field = screen.getByRole('spinbutton', { name: 'Tonnage' });

    await user.clear(field);
    expect(field).toHaveValue(null);
    await user.tab();

    expect(store.getState().tonnage).toBe(50);
    expect(field).toHaveValue(50);
  });
});
