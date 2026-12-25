import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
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

/** Choose a part in the order form, which starts without one. */
async function choosePart(name: string) {
  await userEvent.type(screen.getByRole('combobox', { name: 'Part' }), name);
  await userEvent.click(screen.getByRole('option', { name: new RegExp(name) }));
}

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
      refundOf={(paid) => paid * 0.4}
      parts={PARTS}
      availabilityOf={() => undefined}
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

it('says an order costs too much before it is placed', async () => {
  render(
    <AcquisitionsPanel
      refundOf={(paid) => paid * 0.4}
      parts={PARTS}
      availabilityOf={() => undefined}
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
  await choosePart('Medium Laser');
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
      refundOf={(paid) => paid * 0.4}
      parts={PARTS}
      availabilityOf={() => undefined}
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
  const order = screen.getByTestId('acquisition-add-request');
  // Text alone names no part, neither at the start nor after a choice.
  expect(order).toBeDisabled();
  await choosePart('Medium Laser');
  expect(order).toBeEnabled();
  await userEvent.clear(box);
  await userEvent.type(box, 'ppc');
  expect(order).toBeDisabled();
  expect(order).toHaveAccessibleDescription('Choose a part to order.');
  await userEvent.click(screen.getByRole('option', { name: /ER PPC/ }));
  await userEvent.click(order);
  expect(onAddRequest).toHaveBeenCalledWith({
    partId: 'clan-er-ppc',
    partName: 'ER PPC (Clan)',
    quantity: 1,
    availability: AvailabilityRating.D,
    isConsumable: false,
  });
});

it('says before the click what a cancelled order gives back', async () => {
  const order = {
    partName: 'Medium Laser',
    partId: 'medium-laser',
    quantity: 1,
    availability: AvailabilityRating.D,
    isConsumable: false,
    attempts: 0,
    orderedDate: '3025-01-01',
  };
  render(
    <AcquisitionsPanel
      parts={PARTS}
      availabilityOf={() => undefined}
      shoppingList={{
        items: [
          { ...order, id: 'paid', status: 'in_transit', price: 80_000 },
          { ...order, id: 'free', status: 'pending', orderedDate: undefined },
          {
            ...order,
            id: 'here',
            status: 'delivered',
            price: 80_000,
            deliveryDate: '3025-01-01',
          },
        ],
      }}
      partsInventory={[]}
      currentDate={new Date('3025-01-01T00:00:00.000Z')}
      onAddRequest={jest.fn()}
      onRemoveRequest={jest.fn()}
      onAdvanceDay={jest.fn()}
      priceOf={() => 0}
      refundOf={(paid) => paid / 2}
      funds={0}
    />,
  );
  // Delivered orders pile up, so they wait behind one line.
  expect(screen.queryByTestId('acquisition-request-here')).toBeNull();
  await userEvent.click(screen.getByText('Delivered Orders (1)'));
  // An order nobody has found yet has no date to show.
  const day = formatCampaignDate(new Date('3025-01-01'));
  expect(screen.getAllByText(`Ordered: ${day}`)).toHaveLength(2);
  expect(screen.getByText(`Arrived: ${day}`)).toBeInTheDocument();
  expect(screen.queryByText(/Not set/)).toBeNull();
  expect(
    screen.getByTestId('acquisition-remove-paid'),
  ).toHaveAccessibleDescription('Refund: 40,000 C-bills');
  for (const id of ['free', 'here'])
    expect(
      screen.getByTestId(`acquisition-request-${id}`),
    ).not.toHaveTextContent('Refund');
});

it('tells how long a part takes and when a search is repeated', async () => {
  const request = {
    id: 'missed',
    partName: 'Medium Laser',
    partId: 'medium-laser',
    quantity: 1,
    availability: AvailabilityRating.D,
    isConsumable: false,
    status: 'pending' as const,
    attempts: 1,
  };
  render(
    <AcquisitionsPanel
      parts={PARTS}
      availabilityOf={() => AvailabilityRating.C}
      shoppingList={{ items: [request, { ...request, id: 'new' }] }}
      partsInventory={[]}
      currentDate={new Date('3025-01-01T00:00:00.000Z')}
      onAddRequest={jest.fn()}
      onRemoveRequest={jest.fn()}
      onAdvanceDay={jest.fn()}
      priceOf={() => 0}
      refundOf={() => 0}
      funds={0}
      arrivalOf={(rating) => `Arrives by rating ${rating}.`}
      nextSearchOf={({ id }) =>
        id === 'missed' ? new Date('3025-01-08T00:00:00.000Z') : undefined
      }
    />,
  );
  await choosePart('Medium Laser');
  expect(screen.getByTestId('acquisition-arrival')).toHaveTextContent(
    'Arrives by rating C.',
  );
  expect(
    screen.getByTestId('acquisition-next-search-missed'),
  ).toHaveTextContent(/^Not found yet\. The next search is on .*3025/);
  expect(screen.queryByTestId('acquisition-next-search-new')).toBeNull();
});
