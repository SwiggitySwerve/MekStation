import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import type { IRefitOrder } from '@/types/campaign/Refit';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { RefitClass } from '@/types/campaign/Refit';

import { RefitOrdersPanel } from '../RefitOrdersPanel';

const order: IRefitOrder = {
  id: 'first',
  unitId: 'unit-1',
  targetConfiguration: STANDARD_50_TON_CONFIGURATION,
  refitClass: RefitClass.EquipmentSwap,
  status: 'in-progress',
  estimatedCost: 1000,
  estimatedHours: 20,
  hoursCompleted: 7,
  createdAt: '3025-01-01',
};

describe('RefitOrdersPanel', () => {
  it('shows every legacy open order and cancels the requested ID', async () => {
    const onCancel = jest.fn().mockResolvedValue({ applied: true });
    render(
      <RefitOrdersPanel
        refundOf={(paid) => paid * 0.4}
        orders={[
          order,
          { ...order, id: 'second', status: 'proposed' },
          { ...order, id: 'old', status: 'completed' },
        ]}
        onCancel={onCancel}
      />,
    );
    expect(
      screen.getAllByText(
        'Multiple open refits pause this unit until only one remains.',
      ),
    ).toHaveLength(2);
    const row = screen.getByTestId('refit-order-second');
    expect(row).toHaveTextContent('7/20h');
    expect(screen.queryByTestId('refit-order-old')).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'Cancel Refit' }));
    await waitFor(() => expect(onCancel).toHaveBeenCalledWith('second'));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Refit cancellation saved.',
    );
  });

  it.each<[Partial<IRefitOrder> & { stored?: boolean }, string]>([
    [{ price: 1000 }, 'Refund: 400 C-bills'],
    [
      { price: 1000, stored: true },
      'Refund: 400 C-bills and the parts from stores',
    ],
    [{ stored: true }, 'The parts from stores come back.'],
    [{ stored: true, hoursCompleted: 1 }, 'No refund: work has started.'],
  ])('says what comes back for %j', ({ stored, ...fields }, text) => {
    const storedParts = [
      {
        inventoryId: 'lot-1',
        partId: 'ppc',
        partName: 'PPC',
        quantity: 1,
        source: 'salvage' as const,
        acquiredAt: '3025-01-01',
      },
    ];
    render(
      <RefitOrdersPanel
        refundOf={(paid) => paid * 0.4}
        orders={[
          {
            ...order,
            hoursCompleted: 0,
            ...fields,
            ...(stored && { storedParts }),
          },
        ]}
        onCancel={jest.fn()}
      />,
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('names the technician of a refit that has one', () => {
    render(
      <RefitOrdersPanel
        refundOf={(paid) => paid}
        orders={[order, { ...order, id: 'second', unitId: 'unit-2' }]}
        technicianNames={new Map([['first', 'Mara Voss']])}
        onCancel={jest.fn()}
      />,
    );
    expect(screen.getByTestId('refit-order-first')).toHaveTextContent(
      'Technician: Mara Voss',
    );
    expect(screen.getByTestId('refit-order-second')).not.toHaveTextContent(
      'Technician',
    );
  });

  it('keeps a failed cancellation retryable and does not claim success', async () => {
    const onCancel = jest
      .fn()
      .mockResolvedValueOnce({ applied: false, reason: 'Save failed.' })
      .mockResolvedValueOnce({ applied: true });
    const { rerender } = render(
      <RefitOrdersPanel
        refundOf={(paid) => paid * 0.4}
        orders={[order]}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Refit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed.');
    rerender(
      <RefitOrdersPanel
        refundOf={(paid) => paid * 0.4}
        orders={[{ ...order, status: 'cancelled' }]}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry Save' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Refit cancellation saved.',
    );
    expect(onCancel).toHaveBeenNthCalledWith(2, 'first');
  });

  it('disables guest controls and explains authority', () => {
    const onCancel = jest.fn();
    render(
      <RefitOrdersPanel
        refundOf={(paid) => paid * 0.4}
        orders={[order]}
        readOnly
        onCancel={onCancel}
      />,
    );
    expect(screen.getByRole('button', { name: 'Cancel Refit' })).toBeDisabled();
    expect(
      screen.getByText('Only the host can cancel refit orders.'),
    ).toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('disables controls while awaiting persistence and reports thrown failures', async () => {
    let rejectSave: (error: Error) => void = () => {};
    const onCancel = jest.fn(
      () =>
        new Promise<{ applied: boolean }>((_resolve, reject) => {
          rejectSave = reject;
        }),
    );
    render(
      <RefitOrdersPanel
        refundOf={(paid) => paid * 0.4}
        orders={[order]}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Refit' }));
    expect(screen.getByRole('button', { name: 'Cancel Refit' })).toBeDisabled();
    rejectSave(new Error('Offline.'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline.');
    expect(screen.getByRole('button', { name: 'Retry Save' })).toBeEnabled();
  });

  it('has an empty state, names the unit, wraps a long name and shows no ids', () => {
    const { rerender } = render(
      <RefitOrdersPanel
        refundOf={(paid) => paid * 0.4}
        orders={[]}
        onCancel={jest.fn()}
      />,
    );
    expect(screen.getByText('No open refit orders.')).toBeInTheDocument();
    rerender(
      <RefitOrdersPanel
        refundOf={(paid) => paid * 0.4}
        orders={[{ ...order, id: 'x'.repeat(300), unitId: 'y'.repeat(300) }]}
        unitNames={new Map([['y'.repeat(300), 'n'.repeat(300)]])}
        onCancel={jest.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'n'.repeat(300) })).toHaveClass(
      '[overflow-wrap:anywhere]',
    );
    expect(screen.queryByText('x'.repeat(300))).not.toBeInTheDocument();
  });
});

it('says before the click what a cancelled order gives back', () => {
  render(
    <RefitOrdersPanel
      refundOf={(paid) => paid / 2}
      orders={[
        { ...order, id: 'new', hoursCompleted: 0, price: 80_000 },
        { ...order, id: 'started', price: 80_000 },
        { ...order, id: 'free', hoursCompleted: 0 },
      ]}
      onCancel={jest.fn()}
    />,
  );
  const cancelIn = (id: string) =>
    within(screen.getByTestId(`refit-order-${id}`)).getByRole('button', {
      name: 'Cancel Refit',
    });
  expect(cancelIn('new')).toHaveAccessibleDescription('Refund: 40,000 C-bills');
  expect(cancelIn('started')).toHaveAccessibleDescription(
    'No refund: work has started.',
  );
  expect(screen.getByTestId('refit-order-free')).not.toHaveTextContent(
    /refund/i,
  );
});

it('says a failed roll started the work over, and pays nothing back', () => {
  render(
    <RefitOrdersPanel
      refundOf={(paid) => paid}
      orders={[{ ...order, hoursCompleted: 0, failedCheck: true, price: 1000 }]}
      onCancel={jest.fn()}
    />,
  );
  const row = screen.getByTestId('refit-order-first');
  expect(row).toHaveTextContent('so the work started over');
  expect(row).toHaveTextContent('No refund: work has started.');
});

it('says which parts an order waits for and when they arrive', () => {
  render(
    <RefitOrdersPanel
      refundOf={(paid) => paid}
      orders={[{ ...order, hoursCompleted: 0 }]}
      waitFor={() => ({ parts: ['2 × PPC'], arrivesOn: '3025-03-01' })}
      onCancel={jest.fn()}
    />,
  );
  const row = screen.getByTestId('refit-order-first');
  expect(row).toHaveTextContent('Waiting For Parts');
  expect(row).toHaveTextContent('2 × PPC');
  expect(row).toHaveTextContent(formatCampaignDate('3025-03-01'));
});
