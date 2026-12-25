/**
 * Search, filters and order over the unit market's offers. One line on a wide
 * screen; on a narrow one everything but the search is behind Filters.
 */
import React, { useState } from 'react';

import type { IUnitMarketOffer } from '@/types/campaign/markets/marketTypes';

import { FiltersButton } from '@/components/shared/FiltersButton';
import { Button, SearchField, Select, Switch } from '@/components/ui';
import {
  UNIT_MARKET_DESIGNS,
  type IUnitMarketDesign,
} from '@/lib/campaign/markets/unitMarketDesigns';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';

export const SELLER: Readonly<Record<UnitMarketType, string>> = {
  [UnitMarketType.OPEN]: 'Open Market',
  [UnitMarketType.EMPLOYER]: 'Employer',
  [UnitMarketType.MERCENARY]: 'Mercenary Market',
  [UnitMarketType.FACTORY]: 'Factory',
  [UnitMarketType.BLACK_MARKET]: 'Black Market',
  [UnitMarketType.CIVILIAN]: 'Civilian Market',
};

type Kind = IUnitMarketDesign['kind'];

const KIND: Readonly<Record<Kind, string>> = {
  mech: 'BattleMech',
  vehicle: 'Vehicle',
  civilian: 'Support Vehicle',
  fighter: 'Aerospace Fighter',
  conventionalFighter: 'Conventional Fighter',
  smallCraft: 'Small Craft',
  battleArmor: 'Battle Armor',
  infantry: 'Infantry',
};

const KIND_OF = new Map(UNIT_MARKET_DESIGNS.map(({ id, kind }) => [id, kind]));

const ORDER_OPTIONS = [
  { value: '', label: 'Default Order' },
  { value: 'low', label: 'Lowest Price First' },
  { value: 'high', label: 'Highest Price First' },
];

const NO_FILTERS = {
  search: '',
  seller: '',
  kind: '',
  order: '',
  affordable: false,
};
type Filters = typeof NO_FILTERS;

type PriceOf = (offer: IUnitMarketOffer) => number;

/** Whether the company has too little money for `price`. */
export const isTooDear = (price: number, balance: number): boolean =>
  price > 0 && price > balance;

function shownOffers(
  offers: readonly IUnitMarketOffer[],
  { search, seller, kind, order, affordable }: Filters,
  priceOf: PriceOf,
  balance: number,
): readonly IUnitMarketOffer[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = offers.filter(
    (offer) =>
      words.every((word) => offer.unitName.toLowerCase().includes(word)) &&
      (!seller || offer.marketType === seller) &&
      (!kind || KIND_OF.get(offer.unitId) === kind) &&
      (!affordable || !isTooDear(priceOf(offer), balance)),
  );
  if (!order) return shown;
  const direction = order === 'low' ? 1 : -1;
  return shown.toSorted((a, b) => direction * (priceOf(a) - priceOf(b)));
}

/** The choices of `labels` that some offer has, in the order of `labels`. */
const choices = <T extends string>(
  labels: Readonly<Record<T, string>>,
  used: ReadonlySet<string | undefined>,
) =>
  (Object.keys(labels) as T[])
    .filter((value) => used.has(value))
    .map((value) => ({ value, label: labels[value] }));

export function UnitOfferFilters({
  offers,
  priceOf,
  balance,
  children,
}: {
  readonly offers: readonly IUnitMarketOffer[];
  readonly priceOf: PriceOf;
  readonly balance: number;
  /** Draws the offers that are left. */
  readonly children: (offers: readonly IUnitMarketOffer[]) => React.ReactNode;
}): React.ReactElement {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [open, setOpen] = useState(false);
  const set = (change: Partial<Filters>) =>
    setFilters((now) => ({ ...now, ...change }));

  const shown = shownOffers(offers, filters, priceOf, balance);
  const folded = [
    filters.seller,
    filters.kind,
    filters.order,
    filters.affordable,
  ].filter(Boolean).length;
  const clear = (
    <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
      Clear
    </Button>
  );
  return (
    <>
      <div
        className="mb-3 flex flex-wrap items-center gap-2 lg:flex-nowrap lg:gap-3"
        data-testid="offer-filters"
      >
        <div className="min-w-0 flex-1 basis-40">
          <SearchField
            variant="compact"
            label="Search units for sale"
            placeholder="Search units..."
            value={filters.search}
            onChange={(search) => set({ search })}
          />
        </div>
        <FiltersButton
          open={open}
          count={folded}
          onToggle={() => setOpen(!open)}
          className="lg:hidden"
        />
        <div
          className={`${open ? 'grid' : 'hidden'} w-full items-center gap-2 sm:grid-cols-2 lg:flex lg:w-auto lg:gap-3`}
        >
          <Select
            variant="compact"
            aria-label="Filter by seller"
            placeholder="All Sellers"
            value={filters.seller}
            options={choices(
              SELLER,
              new Set(offers.map(({ marketType }) => marketType)),
            )}
            onChange={(event) => set({ seller: event.target.value })}
          />
          <Select
            variant="compact"
            aria-label="Filter by unit type"
            placeholder="All Unit Types"
            value={filters.kind}
            options={choices(
              KIND,
              new Set(offers.map(({ unitId }) => KIND_OF.get(unitId))),
            )}
            onChange={(event) => set({ kind: event.target.value })}
          />
          <Select
            variant="compact"
            aria-label="Sort offers"
            value={filters.order}
            options={ORDER_OPTIONS}
            onChange={(event) => set({ order: event.target.value })}
          />
          <Switch
            label="Affordable"
            checked={filters.affordable}
            onChange={(affordable) => set({ affordable })}
          />
        </div>
      </div>
      <div className="text-text-theme-secondary mb-2 flex min-h-8 items-center gap-3 text-sm">
        <p aria-live="polite">
          {shown.length === offers.length
            ? `${offers.length} for sale`
            : shown.length === 0
              ? `No units match (${offers.length} for sale)`
              : `${shown.length} of ${offers.length} for sale`}
        </p>
        {(folded > 0 || filters.search) && clear}
      </div>
      {children(shown)}
    </>
  );
}
