import type { IRepairBayItem } from '@/types/campaign/CampaignInventory';

export function makeRepairTicket(
  overrides: Partial<IRepairBayItem> = {},
): IRepairBayItem {
  return {
    ticketId: 'ticket-1',
    unitId: 'unit-ready',
    kind: 'armor',
    location: 'CT',
    expectedHours: 4,
    partsReady: true,
    status: 'queued',
    ...overrides,
  };
}
