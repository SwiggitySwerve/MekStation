import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { SlotContent } from '../criticalSlotTypes';

import { DoubleSlotRow } from '../DoubleSlotRow';

const ammo = (index: number, name: string): SlotContent => ({
  index,
  type: 'equipment',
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
