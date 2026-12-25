/**
 * Selling units on the solo desk, and the choice between the employer's money
 * and a wreck. Prices and refusals come from the server; a sale goes back with
 * the price the player saw.
 */
import { useState, type ReactElement } from 'react';

import type { BattleLossChoice } from '@/types/campaign/BattleLossOffer';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { UnitSaleList } from '@/components/campaign/command/UnitMarketPanel';
import { WreckOffers } from '@/components/campaign/command/WreckOffers';
import { Disclosure } from '@/components/ui/Disclosure';

export function SoloUnitSalePanel({
  desk: { sales, wrecks = [], units, unitMarket },
  busy,
  onSell,
  onChooseWreck,
}: {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onSell: (unitId: string, price: number) => void;
  readonly onChooseWreck: (unitId: string, choice: BattleLossChoice) => void;
}): ReactElement | null {
  const [asked, setAsked] = useState<string>();
  if (!sales?.length) return null;
  const entryOf = (unitId?: string) =>
    sales.find((one) => one.unitId === unitId);
  const chosen = entryOf(asked);
  return (
    <CampaignPanel
      title="Sell Units"
      note="A sold unit is gone for good. Its crew stays without a unit."
      data-testid="solo-unit-sale"
    >
      <div className="space-y-3">
        <WreckOffers offers={wrecks} disabled={busy} onChoose={onChooseWreck} />
        <Disclosure title={`Your Units (${sales.length})`}>
          <UnitSaleList
            units={units.map(({ unit }) => unit)}
            sale={
              chosen && 'quote' in chosen
                ? { unitId: chosen.unitId, ...chosen.quote }
                : null
            }
            busy={busy}
            refusalOf={(unitId) => {
              const entry = entryOf(unitId);
              return entry && 'refusal' in entry ? entry.refusal : undefined;
            }}
            qualityNamesReversed={unitMarket?.options.qualityNamesReversed}
            onAskPrice={setAsked}
            onSell={({ unitId, price }) => {
              setAsked(undefined);
              onSell(unitId, price);
            }}
            onKeep={() => setAsked(undefined)}
          />
        </Disclosure>
      </div>
    </CampaignPanel>
  );
}
