import { fireEvent, render, screen } from '@testing-library/react';

import { EquipmentCategory } from '@/types/equipment';

import type { SlotContent } from '../criticalSlotTypes';

import { DoubleSlotRow } from '../DoubleSlotRow';

const ammo = (index: number, name: string): SlotContent => ({
  index,
  type: 'equipment',
  category: EquipmentCategory.AMMUNITION,
  name,
  equipmentId: name,
  totalSlots: 1,
  isFirstSlot: true,
  isLastSlot: true,
});

it('selects and unassigns a shared slot from the keyboard', () => {
  const onClick = jest.fn();
  const onRemove = jest.fn();
  render(
    <DoubleSlotRow
      entry={{
        index: 0,
        primary: ammo(0, 'AC/10 Ammo'),
        secondary: ammo(0, 'SRM 6 Ammo'),
        isDoubleSlot: true,
      }}
      isAssignable={false}
      isSelected={false}
      isPairable={false}
      onClick={onClick}
      onDrop={jest.fn()}
      onRemove={onRemove}
      onDragStart={jest.fn()}
    />,
  );
  const cell = screen.getByRole('gridcell');

  fireEvent.keyDown(cell, { key: 'Enter' });
  fireEvent.keyDown(cell, { key: ' ' });
  expect(onClick).toHaveBeenCalledTimes(2);

  fireEvent.keyDown(cell, { key: 'Delete' });
  expect(onRemove).toHaveBeenCalledTimes(1);
});

it.each([
  ['one bin', undefined, 'Unassign AC/10 Ammo'],
  ['two bins', ammo(0, 'SRM 6 Ammo'), 'Unassign Both'],
])(
  'offers a button to unassign a selected slot with %s',
  (_, secondary, name) => {
    const onClick = jest.fn();
    const onRemove = jest.fn();
    render(
      <DoubleSlotRow
        entry={{
          index: 0,
          primary: ammo(0, 'AC/10 Ammo'),
          secondary,
          isDoubleSlot: true,
        }}
        isAssignable={false}
        isSelected
        isPairable={false}
        onClick={onClick}
        onDrop={jest.fn()}
        onRemove={onRemove}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  },
);
