/** Which repairs wait for an order, and when their parts arrive. */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { ticketsOnOrder } from '../partsNeeded';

const ticket = (ticketId: string, partId: string): IRepairTicket => ({
  ticketId,
  unitId: 'atlas',
  kind: 'component',
  componentName: partId,
  expectedHours: 2,
  partsRequired: [{ partId, quantity: 1, matched: false }],
  source: 'combat',
  matchId: null,
  createdAt: ticketId,
  status: 'parts-needed',
});

const order = (
  id: string,
  partId: string,
  more: Partial<IAcquisitionRequest> = {},
) =>
  ({
    id,
    partId,
    partName: partId,
    quantity: 1,
    status: 'pending',
    ...more,
  }) as IAcquisitionRequest;

const arriving = (deliveryDate: string) =>
  ({ status: 'in_transit', deliveryDate }) as const;

it('gives each part on its way to the first repair that waits for it', () => {
  const queue = [
    ticket('1', 'medium-laser'),
    ticket('2', 'medium-laser'),
    ticket('3', 'medium-laser'),
    ticket('4', 'ac-20'),
    ticket('5', 'gyro'),
    ticket('6', 'heat-sink'),
  ];
  const stores = [
    {
      inventoryId: 'lot',
      partId: 'medium-laser',
      partName: 'Medium Laser',
      quantity: 1,
      source: 'acquisition' as const,
      acquiredAt: '3025-01-01',
    },
  ];
  const items = [
    order('late', 'medium-laser', arriving('3025-03-20')),
    order('soon', 'medium-laser', arriving('3025-03-14')),
    order('sought', 'ac-20'),
    order('for a refit', 'gyro', { refitOrderId: 'refit' }),
    order('here already', 'heat-sink', { status: 'delivered' }),
  ];
  expect(Array.from(ticketsOnOrder(queue, stores, { items }))).toEqual([
    ['2', '3025-03-14'],
    ['3', '3025-03-20'],
    ['4', undefined],
  ]);
  expect(ticketsOnOrder(queue, stores, undefined).size).toBe(0);
});
