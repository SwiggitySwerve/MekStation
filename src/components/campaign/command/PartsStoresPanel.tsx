/**
 * What the company has in stores, and selling what no repair needs. The page
 * owns the sale; this shows the price before it is made.
 */
import React, { useState } from 'react';

import type { IStoredPart } from '@/lib/campaign/markets/partSale';

import { Button, Card, Input } from '@/components/ui';
import { Money } from '@/types/campaign/Money';

import { CommandEmpty } from './CommandStates';

export interface PartsStoresPanelProps {
  readonly parts: readonly IStoredPart[];
  readonly priceOf: (partId: string, quantity: number) => number;
  /** Why this many cannot be sold now. */
  readonly refusalFor: (partId: string, quantity: number) => string | undefined;
  readonly onSell: (partId: string, quantity: number) => void;
}

function PartRow({
  part,
  priceOf,
  refusalFor,
  onSell,
}: Omit<PartsStoresPanelProps, 'parts'> & {
  readonly part: IStoredPart;
}): React.ReactElement {
  const [draft, setDraft] = useState('1');
  const { partId, partName, inStores, forSale } = part;
  const quantity = draft.trim() === '' ? Number.NaN : Number(draft);
  const refusal = refusalFor(partId, quantity);
  const noteId = `part-sale-${partId}`;
  return (
    <Card
      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between"
      data-testid={`stored-part-${partId}`}
    >
      <div className="min-w-0">
        <p className="text-text-theme-primary text-base font-semibold break-words">
          {partName}
        </p>
        <p className="text-text-theme-secondary mt-1 text-xs">
          In Stores: {inStores}
          {forSale < inStores ? ` | For Repairs: ${inStores - forSale}` : ''}
        </p>
        <p id={noteId} className="text-text-theme-secondary mt-1 text-xs">
          {refusal ??
            `Sells for ${new Money(priceOf(partId, quantity)).format()}`}
        </p>
      </div>
      <div className="flex items-end gap-2">
        <div className="w-24">
          <Input
            label="Quantity"
            type="number"
            min={1}
            max={forSale}
            step={1}
            value={draft}
            aria-label={`Quantity of ${partName} to sell`}
            aria-describedby={noteId}
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <Button
          variant="secondary"
          disabled={!!refusal}
          aria-label={`Sell ${partName}`}
          onClick={() => onSell(partId, quantity)}
        >
          Sell
        </Button>
      </div>
    </Card>
  );
}

export function PartsStoresPanel({
  parts,
  ...sale
}: PartsStoresPanelProps): React.ReactElement {
  return (
    <section className="mt-6 space-y-3" aria-labelledby="parts-in-stores">
      <h2
        id="parts-in-stores"
        className="text-text-theme-primary text-lg font-semibold"
      >
        Parts In Stores
      </h2>
      {parts.length === 0 ? (
        <CommandEmpty
          title="No Parts In Stores"
          message="Delivered orders and salvaged parts are kept here."
        />
      ) : (
        parts.map((part) => <PartRow key={part.partId} part={part} {...sale} />)
      )}
    </section>
  );
}
