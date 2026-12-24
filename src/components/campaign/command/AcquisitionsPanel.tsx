import React, { useMemo, useState } from 'react';

import type { IOrderablePart } from '@/lib/campaign/acquisition/orderableParts';
import type { ISearchOdds } from '@/lib/campaign/acquisition/searchOdds';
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
  Disclosure,
  EmptyState,
  Input,
  Notice,
  Select,
} from '@/components/ui';
import { displayPartNames } from '@/lib/campaign/repair/partDisplayName';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { formatCBills } from '@/types/campaign/Money';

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
  /** C-bills that come back when an order paid at this price is cancelled. */
  readonly refundOf: (paid: number) => number;
  /** C-bills the campaign can spend. */
  readonly funds: number;
  /**
   * The best chance of a pending order, where orders are rolled for; a string
   * says why nobody can look.
   */
  readonly odds?: string | ((request: IAcquisitionRequest) => ISearchOdds);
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

function formatDate(value: string): string {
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
      id={testId}
      className={`text-sm ${price > funds ? 'text-red-400' : 'text-text-theme-secondary'}`}
      data-testid={testId}
    >
      {price === 0 ? 'No charge' : formatCBills(price)}
      {price > funds ? ' (not enough funds)' : ''}
    </p>
  );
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

function AcquisitionRequestRow({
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
        </>
      }
    >
      {odds && request.status === 'pending' ? (
        <p
          className="text-text-theme-secondary mt-1 text-xs"
          data-testid={`acquisition-roll-${request.id}`}
        >
          {oddsText(odds)}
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
  refundOf,
  repairNeeds = [],
  odds,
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

  const orderWhyId = !part
    ? 'acquisition-no-part'
    : formPrice !== null && formPrice > funds
      ? 'acquisition-price'
      : undefined;
  const counts = [
    ['pending-count', 'Pending', 'slate', pending.length],
    ['transit-count', 'In Transit', 'cyan', inTransit.length],
    ['delivered-count', 'Delivered', 'emerald', delivered.length],
  ] as const;

  return (
    <div className="space-y-4" data-testid="acquisitions-panel">
      <CampaignPanel
        title="Order a Part"
        note={
          <span data-testid="acquisition-funds">
            Funds: {formatCBills(funds)}
          </span>
        }
        data-testid="acquisition-request-form-card"
      >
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
              aria-describedby={orderWhyId}
              data-testid="acquisition-add-request"
            >
              Order
            </Button>
          </div>
        </form>
        <div className="mt-2 flex justify-end">
          {!part ? (
            <p
              id="acquisition-no-part"
              className="text-text-theme-secondary text-sm"
            >
              Choose a part to order.
            </p>
          ) : formPrice !== null ? (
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
      </CampaignPanel>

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
          <ul className="space-y-2">
            {repairNeeds.map((need) => {
              const price = priceOf(need.partId, need.quantity);
              const priceId = `acquisition-need-price-${need.partId}`;
              return (
                <CampaignRow
                  key={need.partId}
                  title={
                    <>
                      {need.partName}{' '}
                      <span className="tabular-nums">x{need.quantity}</span>
                    </>
                  }
                  data-testid={`acquisition-need-${need.partId}`}
                  actions={
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={`Order ${need.partName}`}
                      aria-describedby={price > funds ? priceId : undefined}
                      disabled={price > funds}
                      onClick={() => onAddRequest({ ...need, availability })}
                      data-testid={`acquisition-order-${need.partId}`}
                    >
                      Order
                    </Button>
                  }
                >
                  <OrderPrice price={price} funds={funds} testId={priceId} />
                </CampaignRow>
              );
            })}
          </ul>
        </CampaignPanel>
      ) : null}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-text-theme-primary text-base font-semibold">
              Orders
            </h2>
            <CampaignFact
              icon="calendar"
              word="Current campaign date"
              className="text-text-theme-secondary text-sm"
            >
              Today:{' '}
              <span
                className="text-text-theme-primary tabular-nums"
                data-testid="acquisition-current-date"
              >
                {currentDate.toISOString().slice(0, 10)}
              </span>
            </CampaignFact>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {counts.map(([id, label, variant, count]) =>
              count > 0 ? (
                <Badge
                  key={id}
                  variant={variant}
                  data-testid={`acquisitions-${id}`}
                >
                  {count} {label}
                </Badge>
              ) : null,
            )}
            <Button
              type="button"
              variant="secondary"
              onClick={onAdvanceDay}
              disabled={isAdvancing}
              aria-describedby={isAdvancing ? 'acquisition-busy' : undefined}
              data-testid="acquisitions-advance-day"
            >
              Process Next Day
            </Button>
          </div>
        </div>
        {isAdvancing ? (
          <p
            id="acquisition-busy"
            className="text-text-theme-secondary mb-2 text-sm"
          >
            The day is being processed.
          </p>
        ) : null}
        <Notice
          tone="warning"
          className="mb-3"
          data-testid="acquisition-no-searcher"
        >
          {typeof odds === 'string' && pending.length > 0 ? odds : null}
        </Notice>
        <div data-testid="acquisition-request-list">
          {shoppingList.items.length === 0 ? (
            <EmptyState
              title="No Orders"
              message="Order a part above. It is listed here with the day it arrives."
              data-testid="command-empty"
            />
          ) : (
            <ul className="space-y-2">
              {shoppingList.items.map((request) => (
                <AcquisitionRequestRow
                  key={request.id}
                  request={request}
                  refundOf={refundOf}
                  odds={typeof odds === 'function' ? odds(request) : undefined}
                  onRemove={onRemoveRequest}
                />
              ))}
            </ul>
          )}
        </div>
      </section>

      {acquisitionInventory.length > 0 ? (
        <Disclosure
          title={`Delivery History (${acquisitionInventory.length})`}
          data-testid="acquisition-inventory-list"
        >
          <ul className="space-y-2">
            {acquisitionInventory.map((item) => (
              <InventoryRow key={item.inventoryId} item={item} />
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}
