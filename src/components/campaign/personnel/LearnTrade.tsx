/** Buys one pilot a further crew trade with their experience. */
import React, { useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { Button, Notice, Select } from '@/components/ui';
import {
  learnableTrades,
  tradeCost,
} from '@/lib/campaign/personnel/tradeTraining';
import { learnTrade } from '@/stores/campaign/campaignPersonnelActions';
import { useSpendableXp } from '@/stores/campaign/campaignPilotRecords';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

export function LearnTrade({
  entry,
  pilot,
}: {
  readonly entry: ICampaignRosterEntry;
  readonly pilot: IPilot;
}): React.ReactElement | null {
  const options = useStore(
    useCampaignStore(),
    (state) => state.campaign?.options,
  );
  const xp = useSpendableXp(entry);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const trades = learnableTrades(entry);
  if (!options || trades.length === 0) return null;

  const price = (trade: (typeof trades)[number]) =>
    tradeCost(entry, trade, pilot.skills, {
      traits: entry.traits,
      xpCostMultiplier: options.xpCostMultiplier,
    });
  const trade = trades.find((one) => one === chosen);
  const missing = trade ? price(trade) - xp : 0;
  const learn = async () => {
    if (!trade) return;
    setBusy(true);
    setError((await learnTrade(entry.pilotId, trade)).reason);
    setBusy(false);
  };

  return (
    <div className="space-y-2">
      <Notice>{error}</Notice>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <Select
            variant="compact"
            label="New Trade"
            placeholder="Choose a Trade"
            value={trade ?? ''}
            onChange={(event) => setChosen(event.target.value)}
            options={trades.map((one) => ({
              value: one,
              label: `${one} (${price(one)} XP)`,
            }))}
          />
        </div>
        <Button
          disabled={busy || !trade || missing > 0}
          aria-describedby={missing > 0 ? 'trade-missing-xp' : undefined}
          onClick={() => void learn()}
        >
          Learn Trade
        </Button>
      </div>
      {missing > 0 && (
        <p id="trade-missing-xp" className="text-text-theme-secondary">
          Need {missing} more XP.
        </p>
      )}
    </div>
  );
}
