import React, { useMemo, useState } from 'react';

import type { IOrderablePart } from '@/lib/campaign/acquisition/orderableParts';
import type { IPartNeed } from '@/lib/campaign/repair/partsNeeded';
import type {
  IAcquisitionRequest,
  IShoppingList,
} from '@/types/campaign/acquisition/acquisitionTypes';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { Button, Card, Input, Select, EmptyState } from '@/components/ui';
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

const statusToneByStatus: Record<IAcquisitionRequest['status'], string> = {
  delivered: 'bg-emerald-500/20 text-emerald-300',
  failed: 'bg-red-500/20 text-red-300',
  in_transit: 'bg-cyan-500/20 text-cyan-300',
  pending: 'bg-surface-raised/20 text-text-theme-secondary',
  rolling: 'bg-amber-500/20 text-amber-300',
};

function formatDate(value?: string): string {
  if (!value) return 'Not set';
  return new Date(value).toISOString().slice(0, 10);
}

function statusTone(status: IAcquisitionRequest['status']): string {
  return statusToneByStatus[status] ?? statusToneByStatus.pending;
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
    <Card className="p-4" data-testid={`acquisition-request-${request.id}`}>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-text-theme-primary font-semibold">
              {request.partName}
            </h3>
            <span
              className={`rounded px-2 py-1 text-xs font-semibold uppercase ${statusTone(
                request.status,
              )}`}
              data-testid={`acquisition-status-${request.id}`}
            >
              {request.status.replace('_', ' ')}
            </span>
          </div>
          <p className="text-text-theme-secondary mt-1 text-sm">
            Qty {request.quantity} - Availability {request.availability} -
            Attempts {request.attempts}
            {request.price
              ? ` - Paid ${request.price.toLocaleString('en-US')} C-bills`
              : ''}
          </p>
          <p className="text-text-theme-secondary mt-1 text-xs">
            Ordered {formatDate(request.orderedDate)} - Delivery{' '}
            {formatDate(request.deliveryDate)}
          </p>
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
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onRemove(request.id)}
          data-testid={`acquisition-remove-${request.id}`}
        >
          {request.status === 'delivered' ? 'Remove' : 'Cancel Order'}
        </Button>
      </div>
    </Card>
  );
}

function InventoryRow({
  item,
}: {
  readonly item: IPartsInventoryItem;
}): React.ReactElement {
  return (
    <Card className="p-3" data-testid={`acquisition-inventory-${item.partId}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-text-theme-primary truncate text-sm font-semibold">
            {item.partName}
          </p>
          <p className="text-text-theme-secondary text-xs">
            {item.source} -{' '}
            {new Date(item.acquiredAt).toISOString().slice(0, 10)}
          </p>
        </div>
        <span
          className="text-text-theme-primary font-mono text-sm"
          data-testid={`acquisition-inventory-qty-${item.partId}`}
        >
          x{item.quantity}
        </span>
      </div>
    </Card>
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
        <Card className="p-4" data-testid="acquisitions-total">
          <p className="text-text-theme-secondary text-xs uppercase">Queue</p>
          <p className="text-text-theme-primary mt-1 text-2xl font-semibold">
            {shoppingList.items.length}
          </p>
        </Card>
        <Card className="p-4" data-testid="acquisitions-pending-count">
          <p className="text-text-theme-secondary text-xs uppercase">Pending</p>
          <p className="text-text-theme-primary mt-1 text-2xl font-semibold">
            {pending.length}
          </p>
        </Card>
        <Card className="p-4" data-testid="acquisitions-transit-count">
          <p className="text-text-theme-secondary text-xs uppercase">
            In transit
          </p>
          <p className="text-text-theme-primary mt-1 text-2xl font-semibold">
            {inTransit.length}
          </p>
        </Card>
        <Card className="p-4" data-testid="acquisitions-delivered-count">
          <p className="text-text-theme-secondary text-xs uppercase">
            Delivered
          </p>
          <p className="text-text-theme-primary mt-1 text-2xl font-semibold">
            {delivered.length}
          </p>
        </Card>
      </div>

      <Card className="p-4" data-testid="acquisition-request-form-card">
        <form
          className="grid gap-4 lg:grid-cols-[2fr_1fr_1fr_auto]"
          onSubmit={handleSubmit}
        >
          <NameSearch
            label="Part"
            labelClassName="text-text-theme-secondary block text-sm"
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
            Funds: {funds.toLocaleString('en-US')} C-bills
          </p>
          {formPrice !== null ? (
            <OrderPrice
              price={formPrice}
              funds={funds}
              testId="acquisition-price"
            />
          ) : null}
        </div>
        {actionError ? (
          <p
            className="mt-3 text-sm text-red-400"
            data-testid="acquisition-error"
          >
            {actionError}
          </p>
        ) : null}
      </Card>

      {repairNeeds.length > 0 ? (
        <section className="space-y-3" data-testid="acquisition-repair-needs">
          <h2 className="text-text-theme-primary text-lg font-semibold">
            Parts Needed for Repairs
          </h2>
          {employerShare > 0 && (
            <p className="text-text-theme-secondary text-sm">
              Your employer pays {Math.round(employerShare * 100)}% of these
              parts. The prices show your part.
            </p>
          )}
          {repairNeeds.map((need) => {
            const price = priceOf(need.partId, need.quantity);
            return (
              <Card
                key={need.partId}
                className="p-3"
                data-testid={`acquisition-need-${need.partId}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-text-theme-primary truncate text-sm font-semibold">
                      {need.partName}{' '}
                      <span className="font-mono">x{need.quantity}</span>
                    </p>
                    <OrderPrice
                      price={price}
                      funds={funds}
                      testId={`acquisition-need-price-${need.partId}`}
                    />
                  </div>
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
                </div>
              </Card>
            );
          })}
        </section>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-text-theme-secondary text-sm">
          Current campaign date:{' '}
          <span
            className="text-text-theme-primary font-mono"
            data-testid="acquisition-current-date"
          >
            {currentDate.toISOString().slice(0, 10)}
          </span>
        </p>
        <Button
          type="button"
          variant="secondary"
          onClick={onAdvanceDay}
          disabled={isAdvancing}
          data-testid="acquisitions-advance-day"
        >
          Process next day
        </Button>
      </div>

      <section className="space-y-3" data-testid="acquisition-request-list">
        {shoppingList.items.length === 0 ? (
          <EmptyState
            title="No acquisition requests"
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

      <section className="space-y-3" data-testid="acquisition-inventory-list">
        <h2 className="text-text-theme-primary text-lg font-semibold">
          Delivered acquisition inventory
        </h2>
        {acquisitionInventory.length === 0 ? (
          <EmptyState
            title="No acquisition deliveries"
            message="Delivered acquisition parts appear here after the day processor materializes them."
            data-testid="command-empty"
          />
        ) : (
          acquisitionInventory.map((item) => (
            <InventoryRow key={item.inventoryId} item={item} />
          ))
        )}
      </section>
    </div>
  );
}
