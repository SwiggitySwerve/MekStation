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
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import {
  Badge,
  Button,
  EmptyState,
  Input,
  Notice,
  Select,
} from '@/components/ui';
import { DEFAULT_PART_AVAILABILITY } from '@/lib/campaign/acquisition/shoppingList';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { formatCBills } from '@/types/campaign/Money';

import { NameSearch } from '../NameSearch';
import {
  AcquisitionRequestRow,
  InventoryRow,
  RowsFold,
} from './AcquisitionRows';
import { OrderPrice } from './OrderPrice';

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
  /** A part's availability this year; undefined leaves it to the player. */
  readonly availabilityOf: (partId: string) => AvailabilityRating | undefined;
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
  /** How long a part takes to arrive, as a sentence. */
  readonly arrivalOf?: (availability: AvailabilityRating) => string;
  /** The day a part that was not found is searched for again. */
  readonly nextSearchOf?: (request: IAcquisitionRequest) => Date | undefined;
}

const availabilityOptions = Object.values(AvailabilityRating).map((value) => ({
  value,
  label: value,
}));

export function AcquisitionsPanel({
  arrivalOf,
  availabilityOf,
  currentDate,
  funds,
  isAdvancing = false,
  nextSearchOf,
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
  const [partId, setPartId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [availability, setAvailability] = useState<AvailabilityRating>(
    DEFAULT_PART_AVAILABILITY,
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
  const rated = part && availabilityOf(part.partId);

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
  const orderRow = (request: IAcquisitionRequest): React.ReactElement => (
    <AcquisitionRequestRow
      key={request.id}
      request={request}
      refundOf={refundOf}
      odds={typeof odds === 'function' ? odds(request) : undefined}
      nextSearch={nextSearchOf?.(request)}
      onRemove={onRemoveRequest}
    />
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
      availability: rated ?? availability,
      isConsumable: part.isAmmunition === true,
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
        <HostOnly to="order parts">
          <form
            className="grid gap-4 lg:grid-cols-[2fr_1fr_1fr_auto]"
            onSubmit={handleSubmit}
          >
            <NameSearch
              label="Part"
              items={items}
              selected={items.find((one) => one.id === partId)}
              onSelect={setPartId}
              onClear={() => setPartId('')}
              placeholder="Type a part's name"
              noMatch="No part you can order has that name."
              testId="acquisition-part-name"
            />
            <Input
              label={part?.isAmmunition ? 'Rounds' : 'Quantity'}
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
              value={rated ?? availability}
              disabled={!part || !!rated}
              variant="compact"
              description={
                !part || rated
                  ? 'Set by the part, year and faction.'
                  : 'Not known for this part. You choose.'
              }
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
              <div className="text-right">
                <OrderPrice
                  price={formPrice}
                  funds={funds}
                  testId="acquisition-price"
                />
                <p
                  className="text-text-theme-secondary text-xs"
                  data-testid="acquisition-arrival"
                >
                  {arrivalOf?.(rated ?? availability)}
                </p>
              </div>
            ) : null}
          </div>
        </HostOnly>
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
                    <HostOnly>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={`Order ${need.partName}`}
                        aria-describedby={price > funds ? priceId : undefined}
                        disabled={price > funds}
                        onClick={() =>
                          onAddRequest({
                            ...need,
                            availability:
                              availabilityOf(need.partId) ?? availability,
                          })
                        }
                        data-testid={`acquisition-order-${need.partId}`}
                      >
                        Order
                      </Button>
                    </HostOnly>
                  }
                >
                  <p className="text-text-theme-secondary text-xs">
                    {availabilityOf(need.partId)
                      ? `Availability ${availabilityOf(need.partId)}`
                      : `Availability ${availability}, your choice`}
                    {arrivalOf &&
                      `. ${arrivalOf(availabilityOf(need.partId) ?? availability)}`}
                  </p>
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
              <time
                className="text-text-theme-primary tabular-nums"
                dateTime={currentDate.toISOString().slice(0, 10)}
                data-testid="acquisition-current-date"
              >
                {formatCampaignDate(currentDate)}
              </time>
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
            <HostOnly to="advance the day">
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
            </HostOnly>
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
              message="Ordered parts are listed here with the day they arrive."
              data-testid="command-empty"
            />
          ) : (
            <div className="space-y-2">
              <ul className="space-y-2 empty:hidden">
                {shoppingList.items
                  .filter((item) => item.status !== 'delivered')
                  .map(orderRow)}
              </ul>
              {delivered.length > 0 && (
                <RowsFold
                  title={`Delivered Orders (${delivered.length})`}
                  testId="acquisition-delivered-list"
                  rows={() => delivered.map(orderRow)}
                />
              )}
            </div>
          )}
        </div>
      </section>

      {acquisitionInventory.length > 0 ? (
        <RowsFold
          title={`Delivery History (${acquisitionInventory.length})`}
          testId="acquisition-inventory-list"
          rows={() =>
            acquisitionInventory.map((item) => (
              <InventoryRow key={item.inventoryId} item={item} />
            ))
          }
        />
      ) : null}
    </div>
  );
}
