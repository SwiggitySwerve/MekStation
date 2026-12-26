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
] as const;

/** Choose a part in the order form, which starts without one. */
async function choosePart(name: string) {
  await userEvent.type(screen.getByRole('combobox', { name: 'Part' }), name);
  await userEvent.click(screen.getByRole('option', { name: new RegExp(name) }));
}

function renderPanel(rated?: AvailabilityRating) {
  const onAddRequest = jest.fn();
  render(
    <AcquisitionsPanel
      refundOf={() => 0}
      parts={PARTS}
      availabilityOf={(partId) =>
        partId === 'medium-laser' ? rated : undefined
      }
      shoppingList={{ items: [] }}
      partsInventory={[]}
      repairNeeds={[
        {
          partId: 'medium-laser',
          partName: 'Medium Laser',
          quantity: 1,
          isConsumable: false,
        },
      ]}
      currentDate={new Date('3025-01-01T00:00:00.000Z')}
      onAddRequest={onAddRequest}
      onRemoveRequest={jest.fn()}
      onAdvanceDay={jest.fn()}
      priceOf={() => 0}
      funds={0}
    />,
  );
  return onAddRequest;
}

it("orders a rated part with the part's own availability", async () => {
  const onAddRequest = renderPanel(AvailabilityRating.B);
  await choosePart('Medium Laser');
  const field = screen.getByTestId('acquisition-availability');
  expect(field).toBeDisabled();
  expect(field).toHaveValue('B');
  expect(field).toHaveAccessibleDescription(
    'Set by the part, year and faction.',
  );

  await userEvent.click(screen.getByTestId('acquisition-add-request'));
  await userEvent.click(
    screen.getByRole('button', { name: 'Order Medium Laser' }),
  );
  expect(onAddRequest.mock.calls.map(([one]) => one.availability)).toEqual([
    'B',
    'B',
  ]);
});

it('leaves the choice to the player for a part with no known rating', async () => {
  const onAddRequest = renderPanel();
  await choosePart('Medium Laser');
  const field = screen.getByTestId('acquisition-availability');
  expect(field).toHaveAccessibleDescription(
    'Not known for this part. You choose.',
  );
  await userEvent.selectOptions(field, 'E');

  await userEvent.click(screen.getByTestId('acquisition-add-request'));
  expect(onAddRequest).toHaveBeenCalledWith(
    expect.objectContaining({ availability: 'E' }),
  );
});

it('orders ammunition by the round, as a consumable', async () => {
  const onAddRequest = jest.fn();
  render(
    <AcquisitionsPanel
      refundOf={() => 0}
      parts={[
        {
          partId: 'medium-laser',
          partName: 'LRM 20 Ammo',
          techSide: 'Inner Sphere',
          isAmmunition: true,
        },
      ]}
      availabilityOf={() => undefined}
      shoppingList={{ items: [] }}
      partsInventory={[]}
      currentDate={new Date('3025-01-01T00:00:00.000Z')}
      onAddRequest={onAddRequest}
      onRemoveRequest={jest.fn()}
      onAdvanceDay={jest.fn()}
      priceOf={() => 0}
      funds={0}
    />,
  );
  await choosePart('LRM 20 Ammo');
  expect(screen.getByLabelText('Rounds')).toBeInTheDocument();
  await userEvent.click(screen.getByTestId('acquisition-add-request'));
  expect(onAddRequest).toHaveBeenCalledWith(
    expect.objectContaining({ isConsumable: true }),
  );
});
