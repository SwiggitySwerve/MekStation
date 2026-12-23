import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';

import { AcquisitionsPanel } from '../AcquisitionsPanel';

it('orders exactly what a waiting repair needs', async () => {
  const onAddRequest = jest.fn();
  const need = {
    partId: 'standard-armor',
    partName: 'Armor Points',
    quantity: 7,
    isConsumable: false,
  };
  render(
    <AcquisitionsPanel
      shoppingList={{ items: [] }}
      partsInventory={[]}
      repairNeeds={[need]}
      currentDate={new Date('3025-01-01T00:00:00.000Z')}
      onAddRequest={onAddRequest}
      onRemoveRequest={jest.fn()}
      onAdvanceDay={jest.fn()}
    />,
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Order Armor Points' }),
  );
  expect(onAddRequest).toHaveBeenCalledWith({
    ...need,
    availability: AvailabilityRating.D,
  });
});
