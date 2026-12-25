/** The rows of the Acquisitions page's two lists: orders and deliveries. */
import React from 'react';

import type { ISearchOdds } from '@/lib/campaign/acquisition/searchOdds';
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Badge, Button } from '@/components/ui';
import { displayPartNames } from '@/lib/campaign/repair/partDisplayName';
import { formatCBills } from '@/types/campaign/Money';

const STATUS_VARIANT = {
  delivered: 'emerald',
  failed: 'red',
  in_transit: 'cyan',
  pending: 'slate',
  rolling: 'amber',
} as const;

function formatDate(value: string): string {
  return new Date(value).toISOString().slice(0, 10);
}

function oddsText({ needed, who, where }: ISearchOdds): string {
  if (needed > 12)
    return where
      ? 'This part cannot be found on any planet in reach.'
      : 'This part cannot be found on this planet.';
  const roll = `on a roll of ${Math.max(2, needed)} or more on two dice`;
  const best = [who, where].filter(Boolean).join(' on ');
  return best ? `Best chance: ${best}, ${roll}.` : `Found ${roll}.`;
}

/** How many rolls an order takes; an order of an older save takes one. */
function rollsText(
  { rollPerItem, quantity }: IAcquisitionRequest,
  { needed, seller }: ISearchOdds,
): string {
  if (!rollPerItem || needed > 12) return '';
  if (seller) return ' One roll finds a seller, then each part has its own.';
  return quantity > 1
    ? ' Each part, or each ton of armor or ammunition, has its own roll.'
    : '';
}

/** One order: what was asked for, how it stands and the chance to find it. */
export function AcquisitionRequestRow({
  onRemove,
  refundOf,
  request,
  odds,
}: {
  readonly refundOf: (paid: number) => number;
  readonly odds?: ISearchOdds;
  readonly request: IAcquisitionRequest;
  readonly onRemove: (requestId: string) => void;
}): React.ReactElement {
  return (
    <CampaignRow
      title={displayPartNames(request.partName)}
      data-testid={`acquisition-request-${request.id}`}
      facts={
        <>
          <span>Qty {request.quantity}</span>
          <span>Availability {request.availability}</span>
          <span>Attempts {request.attempts}</span>
          {request.price ? (
            <CampaignFact icon="c-bills" word="Paid">
              {formatCBills(request.price)}
            </CampaignFact>
          ) : null}
          {request.orderedDate ? (
            <span>Ordered: {formatDate(request.orderedDate)}</span>
          ) : null}
          {request.deliveryDate ? (
            <span className="text-text-theme-primary font-semibold">
              Arrives: {formatDate(request.deliveryDate)}
            </span>
          ) : null}
        </>
      }
      actions={
        <>
          <Badge
            variant={STATUS_VARIANT[request.status] ?? 'slate'}
            className="capitalize"
            data-testid={`acquisition-status-${request.id}`}
          >
            {request.status.replace('_', ' ')}
          </Badge>
          {request.price && request.status !== 'delivered' ? (
            <span
              id={`acquisition-refund-${request.id}`}
              className="text-text-theme-secondary text-sm"
            >
              Refund: {formatCBills(refundOf(request.price))}
            </span>
          ) : null}
          <HostOnly>
            <Button
              type="button"
              variant="ghost"
              aria-describedby={
                request.price && request.status !== 'delivered'
                  ? `acquisition-refund-${request.id}`
                  : undefined
              }
              onClick={() => onRemove(request.id)}
              data-testid={`acquisition-remove-${request.id}`}
            >
              {request.status === 'delivered' ? 'Remove' : 'Cancel Order'}
            </Button>
          </HostOnly>
        </>
      }
    >
      {odds && request.status === 'pending' ? (
        <p
          className="text-text-theme-secondary mt-1 text-xs"
          data-testid={`acquisition-roll-${request.id}`}
        >
          {oddsText(odds)}
          {rollsText(request, odds)}
        </p>
      ) : null}
    </CampaignRow>
  );
}

/** One delivery in the history: what arrived and when. */
export function InventoryRow({
  item,
}: {
  readonly item: IPartsInventoryItem;
}): React.ReactElement {
  return (
    <CampaignRow
      title={displayPartNames(item.partName)}
      data-testid={`acquisition-inventory-${item.partId}`}
      facts={
        <>
          <CampaignFact icon="calendar" word="Acquired">
            {new Date(item.acquiredAt).toISOString().slice(0, 10)}
          </CampaignFact>
        </>
      }
      actions={
        <span
          className="text-text-theme-primary text-sm tabular-nums"
          data-testid={`acquisition-inventory-qty-${item.partId}`}
        >
          x{item.quantity}
        </span>
      }
    />
  );
}
