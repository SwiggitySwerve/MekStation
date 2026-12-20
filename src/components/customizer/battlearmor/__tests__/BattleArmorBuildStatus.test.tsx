/**
 * Battle Armor Build Status: field-level guidance in the live editor.
 *
 * @spec openspec/specs/multi-unit-tabs/spec.md
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import {
  BattleArmorStoreContext,
  createNewBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import { TechBase } from '@/types/enums/TechBase';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';

import { getBattleArmorBuildGuidance } from '../battleArmorBuildGuidance';
import { BattleArmorCustomizer } from '../BattleArmorCustomizer';

jest.mock('../../equipment/EquipmentBrowser', () => ({
  EquipmentBrowser: () => <div data-testid="mock-equipment-browser" />,
}));

function lightStore() {
  const store = createNewBattleArmorStore({
    chassis: 'Guided Light BA',
    weightClass: BattleArmorWeightClass.LIGHT,
    squadSize: 4,
    techBase: TechBase.INNER_SPHERE,
  });
  store.setState({ weightPerTrooper: 700, armorPerTrooper: 2 });
  return store;
}

function renderEditor(store: ReturnType<typeof lightStore>) {
  return render(
    <BattleArmorStoreContext.Provider value={store}>
      <BattleArmorCustomizer store={store} initialTab="squad" />
    </BattleArmorStoreContext.Provider>,
  );
}

describe('Battle Armor build guidance', () => {
  it('names the exact control for each live rule result', () => {
    const guidance = getBattleArmorBuildGuidance({
      ...lightStore().getState(),
      armorPerTrooper: 9,
      jumpMP: 9,
      weightPerTrooper: 900,
    });
    const targets = guidance.map((issue) => [
      issue.severity,
      issue.field?.tabId,
      issue.field?.selector,
    ]);
    expect(targets).toEqual(
      expect.arrayContaining([
        ['error', 'squad', '#ba-armor-per-trooper'],
        ['error', 'jumpUMU', '#ba-jump-mp'],
        ['error', 'chassis', '#ba-weight-per-trooper'],
      ]),
    );
    expect(guidance.filter((issue) => issue.severity === 'error')).toHaveLength(
      3,
    );
  });

  it('reports a legal suit as ready', () => {
    renderEditor(lightStore());
    const stats = screen.getByRole('group', { name: 'Unit statistics' });
    const checks = screen.getByRole('button', {
      name: /Review Battle Armor checks, OK/,
    });
    expect(stats).not.toContainElement(checks);
    expect(stats.children).toHaveLength(5);
  });

  it('takes the user from the Build Status issue to the focused armor control', async () => {
    const store = lightStore();
    store.setState({ squadSize: 4 });
    renderEditor(store);
    // Move to another tab so the correction has to navigate.
    fireEvent.click(screen.getByRole('tab', { name: /Chassis/ }));
    act(() => store.setState({ armorPerTrooper: 9 }));

    fireEvent.click(
      screen.getByRole('button', {
        name: /Review Battle Armor checks, 1 error/,
      }),
    );
    const panel = within(screen.getByRole('dialog', { name: /Not Legal/ }));
    const row = panel
      .getByText(/Light class cap is 6 armor points/)
      .closest('li') as HTMLElement;
    fireEvent.click(
      within(row).getByRole('button', { name: 'Go to Squad: Armor/Trooper' }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    const armor = await screen.findByLabelText('Armor/Trooper');
    await waitFor(() => expect(armor).toHaveFocus());
  });

  it('keeps a squad-size advisory as a warning on the squad size control', () => {
    const guidance = getBattleArmorBuildGuidance({
      ...lightStore().getState(),
      squadSize: 5,
    });
    expect(guidance).toEqual([
      expect.objectContaining({
        severity: 'warning',
        field: expect.objectContaining({
          tabId: 'squad',
          selector: '[data-build-field="ba-squad-size"]',
        }),
      }),
    ]);
  });
});
