import React, { useMemo, useState } from 'react';

import type { IOrderablePart } from '@/lib/campaign/acquisition/orderableParts';
import type { IPartNeed } from '@/lib/campaign/repair/partsNeeded';
import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Notice,
  Select,
  StatCard,
} from '@/components/ui';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';

import { NameSearch } from '../NameSearch';

interface AcquisitionFormValues {
  readonly partName: string;
  readonly quantity: number;
  readonly availability: AvailabilityRating;
  readonly isConsumable: boolean;
  readonly partId: string;
}

interface AcquisitionsPanelProps {
  /** The parts the campaign can order. */
  readonly parts: readonly IOrderablePart[];
  readonly shoppingList: IShoppingList;
  readonly partsInventory: readonly IPartsInventoryItem[];
  /** Parts open repair tickets wait for that nobody has ordered. */
  readonly repairNeeds?: readonly IPartNeed[];
  readonly currentDate: Date;
  /** C-bills an order costs, by part id or name. */
  readonly priceOf: (part: string, quantity: number) => number;
  /** The share an employer pays of parts repairs lack; prices include it. */
  readonly employerShare?: number;
  /** C-bills the campaign can spend. */
  readonly funds: number;
  /** What a pending order must roll to be found, where orders are rolled for. */
  readonly rollNeeded?: (request: IAcquisitionRequest) => number;
  readonly onAddRequest: (values: AcquisitionFormValues) => void;
  readonly onRemoveRequest: (requestId: string) => void;
  readonly onAdvanceDay: () => void;
  /** A day advance is in flight: the advance button is disabled. */
  readonly isAdvancing?: boolean;
  readonly actionError?: string | null;
}

const availabilityOptions = Object.values(AvailabilityRating).map((value) => ({
  value,
  label: value,
}));

const STATUS_VARIANT = {
  delivered: 'emerald',
  failed: 'red',
  in_transit: 'cyan',
  pending: 'slate',
  rolling: 'amber',
} as const;

function formatDate(value?: string): string {
  if (!value) return 'Not set';
  return new Date(value).toISOString().slice(0, 10);
}

/** The price of an order, and whether the campaign can pay it. */
function OrderPrice({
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
      className={`text-sm ${price > funds ? 'text-red-400' : 'text-text-theme-secondary'}`}
      data-testid={testId}
    >
      {price === 0 ? 'No charge' : `${price.toLocaleString('en-US')} C-bills`}
      {price > funds ? ' (not enough funds)' : ''}
    </p>
  );
}

function AcquisitionRequestRow({
  onRemove,
  request,
  rollNeeded,
}: {
  readonly rollNeeded?: number;
  readonly request: IAcquisitionRequest;
  readonly onRemove: (requestId: string) => void;
}): React.ReactElement {
  return (
    <CampaignRow
      title={request.partName}
      data-testid={`acquisition-request-${request.id}`}
      facts={
        <>
          <span>Qty {request.quantity}</span>
          <span>Availability {request.availability}</span>
          <span>Attempts {request.attempts}</span>
          {request.price ? (
            <CampaignFact icon="money" word="Paid">
              {request.price.toLocaleString('en-US')} C-bills
            </CampaignFact>
          ) : null}
          <span>Ordered: {formatDate(request.orderedDate)}</span>
          <span>Delivery: {formatDate(request.deliveryDate)}</span>
        </>
      }
      actions={
        <>
          <Badge
            variant={STATUS_VARIANT[request.status] ?? 'slate'}
            className="uppercase"
            data-testid={`acquisition-status-${request.id}`}
          >
            {request.status.replace('_', ' ')}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onRemove(request.id)}
            data-testid={`acquisition-remove-${request.id}`}
          >
            {request.status === 'delivered' ? 'Remove' : 'Cancel Order'}
          </Button>
        </>
      }
    >
      {rollNeeded !== undefined && request.status === 'pending' ? (
        <p
          className="text-text-theme-secondary mt-1 text-xs"
          data-testid={`acquisition-roll-${request.id}`}
        >
          {rollNeeded > 12
            ? 'This part cannot be found on this planet.'
            : `Found on a roll of ${Math.max(2, rollNeeded)} or more on two dice.`}
        </p>
      ) : null}
    </CampaignRow>
  );
}

function InventoryRow({
  item,
}: {
  readonly item: IPartsInventoryItem;
}): React.ReactElement {
  return (
    <CampaignRow
      title={item.partName}
      data-testid={`acquisition-inventory-${item.partId}`}
      facts={
        <>
          <span>{item.source}</span>
          <CampaignFact icon="calendar" word="Acquired">
            {new Date(item.acquiredAt).toISOString().slice(0, 10)}
          </CampaignFact>
        </>
      }
      actions={
        <span
          className="text-text-theme-primary font-mono text-sm"
          data-testid={`acquisition-inventory-qty-${item.partId}`}
        >
          x{item.quantity}
        </span>
      }
    />
  );
}

export function AcquisitionsPanel({
  actionError,
  currentDate,
  funds,
  isAdvancing = false,
  onAddRequest,
  onAdvanceDay,
  onRemoveRequest,
  parts,
  partsInventory,
  employerShare = 0,
  priceOf,
  repairNeeds = [],
  rollNeeded,
  shoppingList,
}: AcquisitionsPanelProps): React.ReactElement {
  const [partId, setPartId] = useState('medium-laser');
  const [quantity, setQuantity] = useState('1');
  const [availability, setAvailability] = useState<AvailabilityRating>(
    AvailabilityRating.D,
  );
  const items = useMemo(
    () =>
      parts.map((one) => ({
        id: one.partId,
        name: one.partName,
        detail: one.techSide,
      })),
    [parts],
  );
  const part = parts.find((one) => one.partId === partId);

  const units = Number(quantity);
  const formPrice =
    part && Number.isInteger(units) && units > 0
      ? priceOf(part.partId, units)
      : null;

  const pending = shoppingList.items.filter(
    (item) => item.status === 'pending',
  );
  const inTransit = shoppingList.items.filter(
    (item) => item.status === 'in_transit',
  );
  const delivered = shoppingList.items.filter(
    (item) => item.status === 'delivered',
  );
  const acquisitionInventory = partsInventory.filter(
    (item) => item.source === 'acquisition',
  );

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!part) return;
    onAddRequest({
      partId: part.partId,
      partName: part.partName,
      quantity: Number(quantity),
      availability,
      isConsumable: false,
    });
  };

  return (
    <div className="space-y-6" data-testid="acquisitions-panel">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['total', 'Queue', shoppingList.items.length],
          ['pending-count', 'Pending', pending.length],
          ['transit-count', 'In Transit', inTransit.length],
          ['delivered-count', 'Delivered', delivered.length],
        ].map(([id, label, count]) => (
          <div key={id} data-testid={`acquisitions-${id}`}>
            <StatCard label={String(label)} value={count} />
          </div>
        ))}
      </div>

      <Card className="p-4" data-testid="acquisition-request-form-card">
        <form
          className="grid gap-4 lg:grid-cols-[2fr_1fr_1fr_auto]"
          onSubmit={handleSubmit}
        >
          <NameSearch
            label="Part"
            items={items}
            selected={items.find((one) => one.id === partId)}
            onSelect={setPartId}
            placeholder="Type a part's name"
            noMatch="No part you can order has that name."
            testId="acquisition-part-name"
          />
          <Input
            label="Quantity"
            type="number"
            min={1}
            step={1}
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            data-testid="acquisition-quantity"
          />
          <Select
            label="Availability"
            options={availabilityOptions}
            value={availability}
            onChange={(event) =>
              setAvailability(event.target.value as AvailabilityRating)
            }
            data-testid="acquisition-availability"
          />
          <div className="flex flex-col justify-end">
            <Button
              type="submit"
              variant="primary"
              disabled={!part || (formPrice !== null && formPrice > funds)}
              data-testid="acquisition-add-request"
            >
              Order
            </Button>
          </div>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="acquisition-funds"
          >
            Funds:
            {funds.toLocaleString('en-US')} C-bills
          </p>
          {formPrice !== null ? (
            <OrderPrice
              price={formPrice}
              funds={funds}
              testId="acquisition-price"
            />
          ) : null}
        </div>
        <Notice className="mt-3" data-testid="acquisition-error">
          {actionError}
        </Notice>
      </Card>

      {repairNeeds.length > 0 ? (
        <CampaignPanel
          title="Parts Needed for Repairs"
          note={
            employerShare > 0
              ? `Your employer pays ${Math.round(employerShare * 100)}% of these parts. The prices show your part.`
              : undefined
          }
          data-testid="acquisition-repair-needs"
        >
          <div className="space-y-2">
            {repairNeeds.map((need) => {
              const price = priceOf(need.partId, need.quantity);
              return (
                <CampaignRow
                  key={need.partId}
                  title={
                    <>
                      {need.partName}{' '}
                      <span className="font-mono">x{need.quantity}</span>
                    </>
                  }
                  data-testid={`acquisition-need-${need.partId}`}
                  actions={
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-label={`Order ${need.partName}`}
                      disabled={price > funds}
                      onClick={() => onAddRequest({ ...need, availability })}
                      data-testid={`acquisition-order-${need.partId}`}
                    >
                      Order
                    </Button>
                  }
                >
                  <OrderPrice
                    price={price}
                    funds={funds}
                    testId={`acquisition-need-price-${need.partId}`}
                  />
                </CampaignRow>
              );
            })}
          </div>
        </CampaignPanel>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CampaignFact
          icon="calendar"
          word="Current campaign date"
          className="text-text-theme-secondary text-sm"
        >
          <span
            className="text-text-theme-primary font-mono"
            data-testid="acquisition-current-date"
          >
            {currentDate.toISOString().slice(0, 10)}
          </span>
        </CampaignFact>
        <Button
          type="button"
          variant="secondary"
          onClick={onAdvanceDay}
          disabled={isAdvancing}
          data-testid="acquisitions-advance-day"
        >
          Process Next Day
        </Button>
      </div>

      <section className="space-y-3" data-testid="acquisition-request-list">
        {shoppingList.items.length === 0 ? (
          <EmptyState
            title="No Acquisition Requests"
            message="Add parts to the shopping list before the acquisition processor runs."
            data-testid="command-empty"
          />
        ) : (
          shoppingList.items.map((request) => (
            <AcquisitionRequestRow
              key={request.id}
              request={request}
              rollNeeded={rollNeeded?.(request)}
              onRemove={onRemoveRequest}
            />
          ))
        )}
      </section>

      <CampaignPanel
        title="Delivered Acquisition Inventory"
        data-testid="acquisition-inventory-list"
      >
        {acquisitionInventory.length === 0 ? (
          <EmptyState
            title="No Acquisition Deliveries"
            message="Delivered acquisition parts appear here after the day processor materializes them."
            data-testid="command-empty"
          />
        ) : (
          <div className="space-y-2">
            {acquisitionInventory.map((item) => (
              <InventoryRow key={item.inventoryId} item={item} />
            ))}
          </div>
        )}
      </CampaignPanel>
    </div>
  );
}
