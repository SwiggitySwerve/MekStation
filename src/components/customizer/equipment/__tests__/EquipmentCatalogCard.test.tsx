import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { EquipmentCatalogCard } from '../EquipmentCatalogCard';

jest.mock('@/services/equipment/EquipmentLoaderService', () => ({
  getEquipmentLoader: () => ({
    getAmmunitionById: (id: string) =>
      ({
        'ac-2-ammo': { shotsPerTon: 45 },
        'ammo-lrm-5-swarm': { shotsPerTon: 24, variant: 'Swarm' },
        'lrm-swarm-ammo': {
          id: 'lrm-swarm-ammo',
          shotsPerTon: 120,
          variant: 'Swarm',
        },
        'ammo-srm-2-tandem-charge': {
          shotsPerTon: 25,
          variant: 'Tandem-Charge',
        },
        'ammo-srm-2-inferno': { shotsPerTon: 50, variant: 'Inferno' },
        'ba-srm2': { shotsPerTon: 1 },
      })[id] ?? null,
    getElectronicsById: (id: string) =>
      id === 'loaded-comms'
        ? { special: ['Variable weight', 'Variable critical slots'] }
        : null,
    getMiscEquipmentById: () => null,
  }),
}));

jest.mock('@/utils/equipment/weapons/utilities', () => ({
  getWeaponById: (id: string) =>
    id === 'ac-2'
      ? {
          damage: 2,
          heat: 1,
          ranges: { short: 8, medium: 16, long: 24, minimum: 4 },
        }
      : id === 'small-laser'
        ? {
            damage: 3,
            heat: 1,
            ranges: { short: 1, medium: 2, long: 3, minimum: 0 },
          }
        : undefined,
}));

const laser: IEquipmentItem = {
  id: 'small-laser',
  name: 'Small Laser',
  category: EquipmentCategory.ENERGY_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 0.5,
  criticalSlots: 1,
  costCBills: 11250,
  battleValue: 9,
  introductionYear: 2300,
};

it('shows mounted count as plain text and marks an overweight item in the Tons cells', async () => {
  const user = userEvent.setup();
  const { onAdd } = setup({ mountedCount: 3, remainingWeight: 0.25 });
  // Desktop subtitle and phone name line each carry the count.
  const mounted = screen.getAllByText('×3 mounted');
  expect(mounted).toHaveLength(2);
  expect(mounted[0]).toHaveClass('lg:hidden');
  expect(
    mounted[1].closest('[data-catalog-column="category"]'),
  ).toHaveTextContent('Energy Weapon · ×3 mounted');
  // Desktop Tons cell and phone stats line each carry the warning and a
  // description; no per-row "t over" chip remains.
  expect(screen.getAllByText(/exceeds free weight by 0\.25 t/)).toHaveLength(2);
  expect(screen.queryByText(/t over/)).not.toBeInTheDocument();
  const add = screen.getByRole('button', { name: 'Add Small Laser' });
  expect(add).toHaveClass(
    'border',
    'border-border-theme-strong/60',
    'catalogAddHit',
  );
  expect(add).toBeEnabled();
  await user.click(add);
  expect(onAdd).toHaveBeenCalledTimes(1);
});

it('adds no weight annotation when nothing is free, so the browser notice speaks once', () => {
  setup({ remainingWeight: 0 });
  expect(screen.queryByText(/exceeds free weight/)).not.toBeInTheDocument();
  expect(screen.queryByText(/t over/)).not.toBeInTheDocument();
});

it.each([
  ['ac-2', '4', 'Damage 2 · Range 8/16/24 · Min 4', 'Heat 1 · 0.5 t · 1 slot'],
  ['small-laser', '—', 'Damage 3 · Range 1/2/3', 'Heat 1 · 0.5 t · 1 slot'],
])(
  'shows existing minimum range for %s in both comparison layouts and omits it on the phone when there is none',
  (id, minimum, combat, size) => {
    setup({ equipment: { ...laser, id } });
    const row = screen.getByTestId('equipment-catalog-row');
    expect(
      row.querySelector('[data-catalog-column="minimumRange"]'),
    ).toHaveTextContent(minimum);
    const stats = screen.getByTestId('equipment-catalog-stats');
    expect(stats.children).toHaveLength(2);
    expect(stats.children[0].textContent).toBe(combat.replaceAll(' · ', ' · '));
    expect(stats.children[1].textContent).toBe(size.replaceAll(' · ', ' · '));
    if (minimum === '—') expect(stats).not.toHaveTextContent('Min');
  },
);

it('shows no combat line for equipment without weapon data', () => {
  setup({ equipment: { ...laser, id: 'unknown-equipment' } });
  const row = screen.getByTestId('equipment-catalog-row');
  expect(
    row.querySelector('[data-catalog-column="minimumRange"]'),
  ).toHaveTextContent('—');
  const stats = screen.getByTestId('equipment-catalog-stats');
  expect(stats.children).toHaveLength(1);
  expect(stats).toHaveTextContent('0.5 t · 1 slot');
  for (const label of ['Damage', 'Range', 'Min', 'Heat'])
    expect(stats).not.toHaveTextContent(label);
});

it('counts battle armor rounds by the shot', () => {
  setup({
    equipment: {
      ...laser,
      id: 'ba-srm2',
      name: 'BA SRM 2 Ammo',
      category: EquipmentCategory.AMMUNITION,
      allowedUnitTypes: [UnitType.BATTLE_ARMOR],
      weight: 0.02,
    },
  });
  expect(screen.getByTestId('equipment-catalog-stats')).toHaveTextContent(
    '1 shot · 0.02 t · 1 slot',
  );
});

it('keeps damage for weapons and shows ammunition capacity as its own field', () => {
  setup({
    equipment: {
      ...laser,
      id: 'ac-2-ammo',
      name: 'AC/2 Ammo',
      category: EquipmentCategory.AMMUNITION,
    },
  });
  const row = screen.getByTestId('equipment-catalog-row');
  expect(row.querySelector('[data-catalog-column="damage"]')).toHaveTextContent(
    '—',
  );
  expect(
    row.querySelector('[data-catalog-column="category"]'),
  ).toHaveTextContent('Ammunition · 45 shots/t');
  // Ammunition is one line: capacity, weight, slots.
  const stats = screen.getByTestId('equipment-catalog-stats');
  expect(stats).toHaveTextContent('45 shots/t · 0.5 t · 1 slot');
  for (const label of ['Damage', 'Range', 'Min', 'Heat'])
    expect(stats).not.toHaveTextContent(label);
  expect(stats.children).toHaveLength(1);
});

it('shows variable-size placeholders instead of 0 for items flagged variable without a formula', () => {
  setup({
    expanded: true,
    equipment: {
      ...laser,
      id: 'communications-equipment',
      name: 'Communications Equipment',
      weight: 0,
      criticalSlots: 0,
      special: ['Variable weight', 'Variable critical slots'],
    },
  });
  const row = screen.getByTestId('equipment-catalog-row');
  const weightCell = row.querySelector('[data-catalog-column="weight"]');
  const slotsCell = row.querySelector('[data-catalog-column="criticalSlots"]');
  expect(weightCell).toHaveTextContent('Var.');
  expect(weightCell).toHaveTextContent('Variable Weight');
  expect(weightCell?.querySelector('[title="Variable Weight"]')).not.toBeNull();
  expect(slotsCell).toHaveTextContent('Var.');
  expect(slotsCell).toHaveTextContent('Variable Slots');
  expect(screen.getByTestId('equipment-catalog-stats')).toHaveTextContent(
    'Variable Weight',
  );
  expect(row).toHaveTextContent('depend on the size chosen');
});

it('reads variable-size notes from the loaded record when the catalog item omits them', () => {
  setup({
    equipment: {
      ...laser,
      id: 'loaded-comms',
      name: 'Communications Equipment',
      weight: 0,
      criticalSlots: 0,
    },
  });
  expect(screen.getByTestId('equipment-catalog-stats')).toHaveTextContent(
    'Variable Slots',
  );
});

it('repeats no column value in the expanded details', () => {
  setup({ expanded: true, equipment: { ...laser, id: 'ac-2' } });
  expect(screen.queryByText('Minimum range')).not.toBeInTheDocument();
  expect(screen.getByText('Battle Value')).toBeInTheDocument();
});

it('omits mounted and weight annotations when the item is absent and fits exactly', () => {
  setup({ remainingWeight: 0.5 });
  expect(screen.queryByText(/mounted/)).not.toBeInTheDocument();
  expect(screen.queryByText(/exceeds free weight/)).not.toBeInTheDocument();
});

function setup(
  props: Partial<React.ComponentProps<typeof EquipmentCatalogCard>> = {},
) {
  const onInspect = jest.fn();
  const onAdd = jest.fn();
  const onAddAndPlace = jest.fn();
  render(
    <EquipmentCatalogCard
      equipment={laser}
      expanded={false}
      readOnly={false}
      onInspect={onInspect}
      onAdd={onAdd}
      onAddAndPlace={onAddAndPlace}
      {...props}
    />,
  );
  return { onInspect, onAdd, onAddAndPlace };
}

it.each([false, true])(
  'keeps one split action with details expanded=%s',
  async (expanded) => {
    const user = userEvent.setup();
    const { onAdd, onAddAndPlace } = setup({ expanded });
    const row = screen.getByTestId('equipment-catalog-row');
    expect(within(row).getAllByRole('button')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Add Small Laser' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    await user.click(
      screen.getByRole('button', { name: 'Add options for Small Laser' }),
    );
    const menu = screen.getByRole('menu');
    expect(row).not.toContainElement(menu);
    await user.click(
      within(menu).getByRole('menuitem', { name: 'Add and place Small Laser' }),
    );
    expect(onAddAndPlace).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  },
);

it('adds to unassigned from the menu and returns focus', async () => {
  const user = userEvent.setup();
  const { onAdd, onAddAndPlace } = setup();
  const trigger = screen.getByRole('button', {
    name: 'Add options for Small Laser',
  });
  await user.click(trigger);
  await user.click(screen.getByRole('menuitem', { name: 'Add to Unassigned' }));
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(onAddAndPlace).not.toHaveBeenCalled();
  expect(trigger).toHaveFocus();
});

it('closes the menu when its caret is clicked again', async () => {
  const user = userEvent.setup();
  setup();
  const trigger = screen.getByRole('button', {
    name: 'Add options for Small Laser',
  });
  await user.click(trigger);
  await user.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

it('ignores queued scroll events but dismisses when its anchor moves', async () => {
  const user = userEvent.setup();
  setup();
  const trigger = screen.getByRole('button', {
    name: 'Add options for Small Laser',
  });
  const bounds = jest
    .spyOn(trigger, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(300, 600, 44, 44));
  await user.click(trigger);

  // Scrolling the row into view can deliver its event after the menu opens.
  fireEvent.scroll(window);
  expect(screen.getByRole('menu')).toBeVisible();
  expect(
    screen.getByRole('menuitem', { name: 'Add to Unassigned' }),
  ).toHaveFocus();

  bounds.mockReturnValue(new DOMRect(300, 580, 44, 44));
  fireEvent.scroll(window);
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  bounds.mockRestore();
});

it('supports arrow navigation, Escape, Tab and outside dismissal', async () => {
  const user = userEvent.setup();
  setup();
  const trigger = screen.getByRole('button', {
    name: 'Add options for Small Laser',
  });
  trigger.focus();
  await user.keyboard('{ArrowDown}');
  expect(
    screen.getByRole('menuitem', { name: 'Add to Unassigned' }),
  ).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(
    screen.getByRole('menuitem', { name: 'Add and place Small Laser' }),
  ).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(
    screen.getByRole('menuitem', { name: 'Add to Unassigned' }),
  ).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(trigger).toHaveFocus();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  await user.click(trigger);
  await user.tab();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  await user.click(trigger);
  await user.click(
    screen.getByRole('button', { name: 'Details for Small Laser' }),
  );
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

it('omits the caret without placement and disables both parts when readOnly', () => {
  setup({ onAddAndPlace: undefined });
  expect(
    screen.queryByRole('button', { name: 'Add options for Small Laser' }),
  ).not.toBeInTheDocument();
});

it('disables add actions when readOnly but keeps details available', () => {
  setup({ expanded: true, readOnly: true });
  expect(
    screen.getByRole('button', { name: 'Add Small Laser' }),
  ).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Add options for Small Laser' }),
  ).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Details for Small Laser' }),
  ).toBeEnabled();
});

it.each([
  [6, '6.0'],
  [7.5, '7.5'],
  [12, '12.0'],
  [0.01, '0.01'],
  [12.25, '12.25'],
  [-0.001, '0.0'],
])('shows catalog tonnage %s accurately without -0.0', (weight, expected) => {
  setup({ equipment: { ...laser, weight: Number(weight) } });
  const row = screen.getByTestId('equipment-catalog-row');
  expect(row.querySelector('[data-catalog-column="weight"]')).toHaveTextContent(
    String(expected),
  );
  expect(screen.getByTestId('equipment-catalog-stats')).toHaveTextContent(
    `${expected} t`,
  );
});

it.each([
  ['ammo-lrm-5-swarm', 'LRM 5 Swarm Ammo', 'Fires as standard round'],
  ['lrm-swarm-ammo', 'LRM Swarm Ammo', 'Not fired in battle yet'],
  ['ammo-srm-2-inferno', 'SRM 2 Inferno Ammo', undefined],
  ['ammo-srm-2-tandem-charge', 'SRM 2 Tandem-Charge Ammo', undefined],
])('says of %s what it does in battle', (id, name, note) => {
  setup({
    expanded: true,
    equipment: { ...laser, id, name, category: EquipmentCategory.AMMUNITION },
  });
  const text = screen.getByTestId('equipment-catalog-row').textContent ?? '';
  // Phone stats and desktop subtitle, without opening the details.
  expect(
    text.match(/Fires as standard round|Not fired in battle yet/g) ?? [],
  ).toEqual(note ? [note, note] : []);
  expect(text.includes('No effect in battle yet')).toBe(note !== undefined);
});
