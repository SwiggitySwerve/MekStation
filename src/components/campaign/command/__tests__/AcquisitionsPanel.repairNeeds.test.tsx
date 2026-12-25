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

it('says an order costs too much before it is placed', () => {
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

it('says before the click what a cancelled order gives back', () => {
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
          { ...order, id: 'here', status: 'delivered', price: 80_000 },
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
  // An order nobody has found yet has no date to show.
  expect(
    screen.getAllByText(`Ordered: ${formatCampaignDate('3025-01-01')}`),
  ).toHaveLength(2);
  expect(screen.queryByText(/Not set/)).toBeNull();
  expect(
    screen.getByTestId('acquisition-remove-paid'),
  ).toHaveAccessibleDescription('Refund: 40,000 C-bills');
  for (const id of ['free', 'here'])
    expect(
      screen.getByTestId(`acquisition-request-${id}`),
    ).not.toHaveTextContent('Refund');
});
