/**
 * What the company has in stores, and selling what no repair needs. The page
 * owns the sale; this shows the price before it is made.
 */
import React, { useState } from 'react';

import type { IStoredPart } from '@/lib/campaign/markets/partSale';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Button, EmptyState, Input } from '@/components/ui';
import { Money } from '@/types/campaign/Money';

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
    <CampaignRow
      title={partName}
      data-testid={`stored-part-${partId}`}
      facts={
        <span>
          In Stores: {inStores}
          {forSale < inStores ? ` | For Repairs: ${inStores - forSale}` : ''}
        </span>
      }
      actions={
        <HostOnly>
          <div className="flex items-end gap-2">
            <div className="w-24">
              <Input
                variant="compact"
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
              variant="danger"
              aria-describedby={noteId}
              disabled={!!refusal}
              aria-label={`Sell ${partName}`}
              onClick={() => onSell(partId, quantity)}
            >
              Sell
            </Button>
          </div>
        </HostOnly>
      }
    >
      <HostOnly>
        <p id={noteId} className="text-text-theme-secondary mt-1 text-xs">
          {refusal ??
            `Sells for ${new Money(priceOf(partId, quantity)).format()}`}
        </p>
      </HostOnly>
    </CampaignRow>
  );
}

export function PartsStoresPanel({
  parts,
  ...sale
}: PartsStoresPanelProps): React.ReactElement {
  return (
    <CampaignPanel title="Parts In Stores" className="mt-4">
      {parts.length === 0 ? (
        <EmptyState
          title="No Parts In Stores"
          message="Delivered orders and salvaged parts are kept here."
          data-testid="command-empty"
        />
      ) : (
        <>
          <HostOnly to="sell parts" />
          <ul className="space-y-2">
            {parts.map((part) => (
              <PartRow key={part.partId} part={part} {...sale} />
            ))}
          </ul>
        </>
      )}
    </CampaignPanel>
  );
}
