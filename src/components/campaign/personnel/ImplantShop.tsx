import React, { useState } from 'react';
import { useStore } from 'zustand';

import { Button } from '@/components/ui';
import { orderPriceRefusal } from '@/lib/campaign/repair/orderPayment';
import { getAllSPAs } from '@/lib/spa';
import { IMPLANT_PRICES, isSoldImplant } from '@/lib/spa/catalog/implantPrices';
import {
  buyImplant,
  hasImplant,
  implantBuyerRefusal,
} from '@/stores/campaign/campaignImplantActions';
import { rosterRefusal } from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotById } from '@/stores/usePilotStore';
/** The implants a campaign can buy for one person, with their prices. */
import { formatCBills } from '@/types/campaign/Money';

export function ImplantShop({
  pilotId,
}: {
  readonly pilotId: string;
}): React.ReactElement | null {
  const entry = useCampaignRosterStore((state) =>
    state.pilots.find((one) => one.pilotId === pilotId),
  );
  const campaignStore = useCampaignStore();
  const campaign = useStore(campaignStore, (state) => state.campaign);
  // Read so that the buttons follow a running day.
  useStore(campaignStore, (state) => state.dayAdvanceInFlight);
  const pilot = usePilotById(pilotId);
  const [error, setError] = useState<string>();

  if (!entry || !campaign || !pilot) return null;
  const blocked = rosterRefusal() ?? implantBuyerRefusal(entry, pilot);

  return (
    <section className="mt-4 space-y-2" data-testid="implant-shop">
      <h3 className="text-text-theme-primary text-base font-semibold">
        Implants
      </h3>
      {blocked && <p className="text-sm text-amber-300">{blocked}</p>}
      {error && (
        <p className="text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
      <ul className="space-y-2">
        {getAllSPAs().map((spa) => {
          if (!isSoldImplant(spa.id)) return null;
          const price = IMPLANT_PRICES[spa.id];
          const owned = hasImplant(entry, pilot, spa.id);
          const tooDear = orderPriceRefusal(campaign, price);
          return (
            <li
              key={spa.id}
              data-testid={`implant-${spa.id}`}
              className="border-border-theme-subtle bg-surface-raised/40 space-y-1 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-text-theme-primary text-sm font-semibold">
                  {spa.displayName}
                </h4>
                <span className="text-text-theme-secondary text-sm tabular-nums">
                  {formatCBills(price)}
                </span>
              </div>
              <p className="text-text-theme-secondary text-sm">
                {spa.description}
              </p>
              {owned ? (
                <p className="text-accent text-sm font-medium">Owned</p>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!!(blocked ?? tooDear)}
                    onClick={() => setError(buyImplant(pilotId, spa.id).reason)}
                  >
                    Buy
                  </Button>
                  {!blocked && tooDear && (
                    <p className="text-sm text-amber-300">{tooDear}</p>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
