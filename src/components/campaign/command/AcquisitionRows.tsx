/** The rows of the Acquisitions page's two lists: orders and deliveries. */
import React, { useState } from 'react';

import type { ISearchOdds } from '@/lib/campaign/acquisition/searchOdds';
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Badge, Button, Disclosure } from '@/components/ui';
import { KindSign, type LogKind } from '@/components/ui/LogKind';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { displayPartNames } from '@/lib/campaign/repair/partDisplayName';
import { formatCBills } from '@/types/campaign/Money';

const STATUS_VARIANT = {
  delivered: 'emerald',
  failed: 'red',
  in_transit: 'cyan',
  pending: 'slate',
  rolling: 'amber',
} as const;

const STATUS_KIND: Readonly<Record<keyof typeof STATUS_VARIANT, LogKind>> = {
  delivered: 'delivered',
  failed: 'failed',
  in_transit: 'travel',
  pending: 'ordered',
  rolling: 'roll',
};

/** How an order stands, as its icon; a status of another version as text. */
function StatusSign({
  status,
}: {
  readonly status: IAcquisitionRequest['status'];
}): React.ReactElement {
  const word = status.replace('_', ' ');
  const kind: LogKind | undefined = STATUS_KIND[status];
  return kind ? <KindSign kind={kind} word={word} /> : <>{word}</>;
}

function formatDate(value: string): string {
  return formatCampaignDate(new Date(value));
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
  nextSearch,
  odds,
}: {
  readonly refundOf: (paid: number) => number;
  readonly odds?: ISearchOdds;
  /** The day the next search is made, after one that found nothing. */
  readonly nextSearch?: Date;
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
              {request.status === 'delivered' ? 'Arrived' : 'Arrives'}:{' '}
              {formatDate(request.deliveryDate)}
            </span>
          ) : null}
        </>
      }
      actions={
        <>
          <Badge
            variant={STATUS_VARIANT[request.status] ?? 'slate'}
            data-testid={`acquisition-status-${request.id}`}
          >
            <StatusSign status={request.status} />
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
      {nextSearch && request.status === 'pending' ? (
        <p
          className="text-text-theme-secondary mt-1 text-xs"
          data-testid={`acquisition-next-search-${request.id}`}
        >
          Not found yet. The next search is on {formatCampaignDate(nextSearch)}.
        </p>
      ) : null}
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
            {formatDate(item.acquiredAt)}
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

/** A closed line whose rows, which can be hundreds, are built while it is open. */
export function RowsFold({
  title,
  testId,
  rows,
}: {
  readonly title: string;
  readonly testId: string;
  readonly rows: () => React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Disclosure
      title={title}
      open={open}
      onOpenChange={setOpen}
      data-testid={testId}
    >
      {open && <ul className="space-y-2">{rows()}</ul>}
    </Disclosure>
  );
}

/** The price of an order, and whether the campaign can pay it. */
export function OrderPrice({
  price,
  funds,
  testId,
}: {
  readonly price: number;
  readonly funds: number;
  readonly testId: string;
}): React.ReactElement {
  return (
    <p
      id={testId}
      className={`text-sm ${price > funds ? 'text-red-400' : 'text-text-theme-secondary'}`}
      data-testid={testId}
    >
      {price === 0 ? 'No charge' : formatCBills(price)}
      {price > funds ? ' (not enough funds)' : ''}
    </p>
  );
}
