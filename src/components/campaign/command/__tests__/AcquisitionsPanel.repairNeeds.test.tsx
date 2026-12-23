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
      priceOf={(_part, quantity) => quantity * 625}
      funds={5_000}
    />,
  );
  expect(
    screen.getByTestId('acquisition-need-price-standard-armor'),
  ).toHaveTextContent('4,375 C-bills');
  await userEvent.click(
    screen.getByRole('button', { name: 'Order Armor Points' }),
  );
  expect(onAddRequest).toHaveBeenCalledWith({
    ...need,
    availability: AvailabilityRating.D,
  });
});

it('says an order costs too much before it is placed', () => {
  render(
    <AcquisitionsPanel
      shoppingList={{ items: [] }}
      partsInventory={[]}
      repairNeeds={[
        {
          partId: 'standard-armor',
          partName: 'Armor Points',
          quantity: 7,
          isConsumable: false,
        },
      ]}
      currentDate={new Date('3025-01-01T00:00:00.000Z')}
      onAddRequest={jest.fn()}
      onRemoveRequest={jest.fn()}
      onAdvanceDay={jest.fn()}
      priceOf={(_part, quantity) => quantity * 625}
      funds={600}
    />,
  );
  expect(screen.getAllByText(/not enough funds/)).toHaveLength(2);
  expect(
    screen.getByRole('button', { name: 'Order Armor Points' }),
  ).toBeDisabled();
  expect(screen.getByTestId('acquisition-add-request')).toBeDisabled();
});
