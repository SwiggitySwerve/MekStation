import React, { useState } from 'react';
import { useStore } from 'zustand';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, Notice } from '@/components/ui';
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
    <CampaignPanel
      title="Implants"
      level={3}
      className="mt-4"
      data-testid="implant-shop"
    >
      <div className="space-y-2">
        {blocked && <p className="text-sm text-amber-300">{blocked}</p>}
        <Notice>{error}</Notice>
        <ul className="space-y-2">
          {getAllSPAs().map((spa) => {
            if (!isSoldImplant(spa.id)) return null;
            const price = IMPLANT_PRICES[spa.id];
            const owned = hasImplant(entry, pilot, spa.id);
            const tooDear = orderPriceRefusal(campaign, price);
            return (
              <CampaignRow
                key={spa.id}
                level={4}
                data-testid={`implant-${spa.id}`}
                title={spa.displayName}
                facts={
                  <CampaignFact
                    icon="c-bills"
                    word="Price"
                    className="tabular-nums"
                  >
                    {formatCBills(price)}
                  </CampaignFact>
                }
                actions={
                  owned ? (
                    <Badge variant="amber">Owned</Badge>
                  ) : (
                    <Button
                      variant="secondary"
                      disabled={!!(blocked ?? tooDear)}
                      onClick={() =>
                        setError(buyImplant(pilotId, spa.id).reason)
                      }
                    >
                      Buy
                    </Button>
                  )
                }
              >
                <p className="text-text-theme-secondary text-sm">
                  {spa.description}
                </p>
                {!owned && !blocked && tooDear && (
                  <p className="text-sm text-amber-300">{tooDear}</p>
                )}
              </CampaignRow>
            );
          })}
        </ul>
      </div>
    </CampaignPanel>
  );
}
