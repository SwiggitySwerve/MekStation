/**
 * The Repair Bay reads the campaign's stores: a ticket the next day's repairs
 * can fill does not ask the player for parts.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { repairProgressProcessor } from '@/lib/campaign/processors/repairProgressProcessor';
import RepairBayPage from '@/pages/gameplay/campaigns/[id]/repair-bay';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    return { campaign: store.getState().campaign, query: {}, isClient: true };
  },
  useCampaignLoadStatus: () => ({ saveState: 'idle' }),
  renderPendingCampaignPage: () => null,
  renderCampaignBaySaveError: () => null,
  getLoadedCampaign: (shell: { campaign: unknown }) => shell.campaign,
  CampaignPageFrameFromShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

/** A destroyed weapon's ticket, named as a unit file's critical slot names it. */
function laserTicket(ticketId: string, priority?: number): IRepairTicket {
  return {
    ticketId,
    unitId: 'unit-1',
    kind: 'component',
    location: 'RA',
    componentName: 'MediumLaser',
    expectedHours: 4,
    partsRequired: [{ partId: 'MediumLaser', quantity: 1, matched: false }],
    source: 'combat',
    matchId: 'match-1',
    createdAt: '3025-01-01T00:00:00.000Z',
    status: 'parts-needed',
    priority,
  };
}

/** Stock bought under the name a player types. */
const oneLaser: IPartsInventoryItem = {
  inventoryId: 'lot-1',
  partId: 'Medium Laser',
  quantity: 1,
  source: 'acquisition',
} as IPartsInventoryItem;

function openBay(
  repairQueue: readonly IRepairTicket[],
  partsInventory: readonly IPartsInventoryItem[],
) {
  const campaign = {
    ...createCampaign('Bay Co.', 'mercenary'),
    repairQueue,
    partsInventory,
  };
  useCampaignStore().setState({ campaign });
  render(<RepairBayPage />);
  return campaign;
}

const parts = (ticketId: string) =>
  screen.getByTestId(`repair-ticket-parts-${ticketId}`);

describe('Repair Bay parts in stores', () => {
  afterEach(() => resetCampaignStore());

  it('says a part held in stores will be fitted, not that it is needed', () => {
    const campaign = openBay([laserTicket('a')], [oneLaser]);

    expect(parts('a')).toHaveTextContent(
      'Parts in stores, fitted when work starts',
    );
    const row = screen.getByTestId('repair-ticket-a');
    expect(row).not.toHaveTextContent(/parts.needed/i);
    expect(row).toHaveTextContent('Queued');
    // Looking takes nothing and changes no ticket; the day then does the work.
    expect(useCampaignStore().getState().campaign).toBe(campaign);
    expect(campaign.partsInventory).toEqual([oneLaser]);
    expect(
      repairProgressProcessor.process(campaign, campaign.currentDate).campaign
        .repairQueue?.[0].status,
    ).toBe('completed');
  });

  it('gives a single part to the ticket worked first and no other', () => {
    openBay([laserTicket('a', 2), laserTicket('b', 1)], [oneLaser]);

    expect(parts('b')).toHaveTextContent('Parts in stores');
    expect(parts('a')).toHaveTextContent('Parts Needed');
    expect(screen.getByTestId('repair-ticket-a')).toHaveTextContent(
      'Parts Needed',
    );
  });

  it('keeps asking when stores hold too few', () => {
    const armor: IRepairTicket = {
      ...laserTicket('armor'),
      kind: 'armor',
      partsRequired: [
        { partId: 'standard-armor-pt', quantity: 10, matched: false },
      ],
    };
    openBay(
      [armor],
      [{ ...oneLaser, partId: 'standard-armor-pt', quantity: 9 }],
    );

    expect(parts('armor')).toHaveTextContent('Parts Needed');
  });
});
