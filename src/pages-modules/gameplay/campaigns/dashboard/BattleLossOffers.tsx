/**
 * Wrecks the employer offers money for, each with its one choice. The offers
 * stay here, day after day, until the player chooses.
 */
import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { Button, Notice } from '@/components/ui';
import {
  battleLossChoiceRefusal,
  openBattleLossOffers,
} from '@/lib/campaign/contracts/battleLossCompensation';
import {
  chooseBattleLoss,
  type BattleLossChoice,
} from '@/stores/campaign/battleLossActions';
import { formatCBills } from '@/types/campaign/Money';

export function BattleLossOffers({
  campaign,
  isAdvancing,
}: {
  readonly campaign: ICampaign;
  readonly isAdvancing: boolean;
}): React.ReactElement | null {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offers = openBattleLossOffers(campaign);
  if (offers.length === 0) return null;
  const refusal = battleLossChoiceRefusal(campaign, isAdvancing);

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
    <Notice
      tone="warning"
      title="Money or Wreck"
      className="mb-6"
      data-testid="battle-loss-offers"
    >
      <p>
        The employer takes a wreck it pays for. A wreck you keep is yours to
        repair or sell.
      </p>
      <ul className="mt-3 space-y-3">
        {offers.map(({ unitId, unitName, amount }) => (
          <li
            key={unitId}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              {unitName}: {formatCBills(amount)}
            </span>
            <span className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy || !!refusal}
                aria-label={`Take the Money for ${unitName}`}
                onClick={() => void choose(unitId, 'money')}
              >
                Take the Money
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !!refusal}
                aria-label={`Keep the Wreck of ${unitName}`}
                onClick={() => void choose(unitId, 'wreck')}
              >
                Keep the Wreck
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {(error ?? refusal) && (
        <p className="mt-3" role={error ? 'alert' : undefined}>
          {error ?? refusal}
        </p>
      )}
    </Notice>
  );
}
