import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';

import { AcquisitionsPanel } from '../AcquisitionsPanel';

const PARTS = [
  {
    partId: 'medium-laser',
    partName: 'Medium Laser',
    techSide: 'Inner Sphere',
  },
  {
    partId: 'clan-er-ppc',
    partName: 'ER PPC (Clan)',
    techSide: 'Clan',
  },
] as const;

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
      parts={PARTS}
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
      parts={PARTS}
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

it('orders a part picked from the list, never typed text', async () => {
  const onAddRequest = jest.fn();
  render(
    <AcquisitionsPanel
      parts={PARTS}
      shoppingList={{ items: [] }}
      partsInventory={[]}
      currentDate={new Date('3025-01-01T00:00:00.000Z')}
      onAddRequest={onAddRequest}
      onRemoveRequest={jest.fn()}
      onAdvanceDay={jest.fn()}
      priceOf={() => 10}
      funds={600}
    />,
  );
  const box = screen.getByRole('combobox', { name: 'Part' });
  await userEvent.clear(box);
  await userEvent.type(box, 'ppc');
  await userEvent.click(screen.getByRole('option', { name: /ER PPC/ }));
  await userEvent.click(screen.getByTestId('acquisition-add-request'));
  expect(onAddRequest).toHaveBeenCalledWith({
    partId: 'clan-er-ppc',
    partName: 'ER PPC (Clan)',
    quantity: 1,
    availability: AvailabilityRating.D,
    isConsumable: false,
  });
});
