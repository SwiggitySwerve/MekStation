/**
 * An address such as `/customizer/<id>/turret` opens that tab in every unit
 * family's editor, and a tab click puts the tab in the address. Before, only
 * the 'Mech editor read the address.
 */
jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () =>
    jest
      .requireActual('@/hooks/__tests__/equipmentRegistryHook.test-helpers')
      .equipmentRegistryHookResult('ready'),
}));

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { TabInfo } from '@/stores/useTabManagerStore';

import { getCustomizerDescriptors } from '@/components/customizer/shared/customizerTypeRegistry';
import { UnitTypeRouter } from '@/components/customizer/UnitTypeRouter';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

type RouterProps = React.ComponentProps<typeof UnitTypeRouter>;

let nextId = 0;
function unit(unitType: UnitType): TabInfo {
  nextId += 1;
  return {
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    name: 'Linked Unit',
    tonnage: unitType === UnitType.PROTOMECH ? 5 : 50,
    techBase:
      unitType === UnitType.PROTOMECH ? TechBase.CLAN : TechBase.INNER_SPHERE,
    unitType,
  } as TabInfo;
}

function open(unitType: UnitType, tabId: string) {
  const activeTab = unit(unitType);
  const onTabChange = jest.fn();
  const editor = (id: string) => (
    <UnitTypeRouter
      activeTab={activeTab}
      activeTabId={id as RouterProps['activeTabId']}
      onTabChange={onTabChange}
    />
  );
  const { rerender } = render(editor(tabId));
  return { onTabChange, goTo: (id: string) => rerender(editor(id)) };
}

const selected = () =>
  screen
    .getAllByRole('tab', { selected: true })
    .map((tab) => tab.textContent?.trim());

it.each([
  [UnitType.VEHICLE, 'turret', 'Turret'],
  [UnitType.VEHICLE, 'armor', 'Armor'],
  [UnitType.AEROSPACE, 'velocity', 'Velocity'],
  [UnitType.BATTLE_ARMOR, 'squad', 'Squad'],
  [UnitType.INFANTRY, 'specialization', 'Specialization'],
  [UnitType.PROTOMECH, 'mainGun', 'Main Gun'],
])('opens a %s on the %s tab its address names', (unitType, tabId, label) => {
  open(unitType, tabId);
  expect(selected()).toEqual([label]);
});

it('follows the address, as the Back button changes it', () => {
  const { goTo } = open(UnitType.VEHICLE, 'armor');
  goTo('turret');
  expect(selected()).toEqual(['Turret']);
  goTo('armor');
  expect(selected()).toEqual(['Armor']);
});

it('reports a tab click for the address', () => {
  const { onTabChange } = open(UnitType.AEROSPACE, 'armor');
  fireEvent.click(screen.getByRole('tab', { name: 'Velocity' }));
  expect(selected()).toEqual(['Velocity']);
  expect(onTabChange).toHaveBeenCalledWith('velocity');
});

it.each([
  [UnitType.VEHICLE, 'criticals', 'Structure'],
  [UnitType.BATTLE_ARMOR, 'structure', 'Chassis'],
  [UnitType.INFANTRY, 'turret', 'Platoon'],
])(
  "opens a %s on its own first tab when the address names another family's %s",
  (unitType, tabId, label) => {
    open(unitType, tabId);
    expect(selected()).toEqual([label]);
  },
);

it('lets an address name every tab of every family', async () => {
  const { isValidTabId } = await import('@/hooks/useCustomizerRouter');
  const unnamed = getCustomizerDescriptors().flatMap(({ tabs }) =>
    tabs.map(({ id }) => id).filter((id) => !isValidTabId(id)),
  );
  expect(unnamed).toEqual([]);
});
