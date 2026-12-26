/**
 * Wrecks the employer offers money for, each with its one choice. They
 * stay here, day after day, until the player chooses.
 */
import { useState } from 'react';

import type { BattleLossChoice } from '@/types/campaign/BattleLossOffer';
import type { ICampaign } from '@/types/campaign/Campaign';

import { WreckOffers } from '@/components/campaign/command/WreckOffers';
import {
  battleLossChoiceRefusal,
  openBattleLossOffers,
} from '@/lib/campaign/contracts/battleLossCompensation';
import { chooseBattleLoss } from '@/stores/campaign/battleLossActions';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';

export function BattleLossOffers({
  campaign,
  isAdvancing,
}: {
  readonly campaign: ICampaign;
  readonly isAdvancing: boolean;
}): React.ReactElement | null {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readOnly = useCampaignDamageStore(
    ({ damaged }) => damaged[campaign.id],
  );
  const offers = openBattleLossOffers(campaign);
  if (offers.length === 0) return null;
  const refusal = readOnly
    ? 'This campaign is read only.'
    : battleLossChoiceRefusal(campaign, isAdvancing);

  const choose = async (unitId: string, choice: BattleLossChoice) => {
    setBusy(true);
    setError(null);
    try {
      const result = await chooseBattleLoss(unitId, choice);
      if (!result.applied) setError(result.reason);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <WreckOffers
      offers={offers}
      disabled={busy || !!refusal}
      error={error ?? undefined}
      refusal={refusal}
      onChoose={(unitId, choice) => void choose(unitId, choice)}
      className="mb-6"
    />
  );
}
