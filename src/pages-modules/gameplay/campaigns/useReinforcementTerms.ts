/** Who comes to a solo battle from elsewhere, and what they rolled so far. */
import { useMemo } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  type IReinforcementTerms,
  reinforcementTerms,
} from '@/lib/campaign/encounter/missionArrivals';

import { useCommandRoster } from './ForceCommand';

export function useReinforcementTerms(
  campaign: ICampaign | null,
  missionKey: string | null,
  battle: IContractBattle | undefined,
  units: readonly IRosterUnitProjection[],
): {
  readonly terms: IReinforcementTerms | undefined;
  readonly turnedBack: ReadonlySet<string>;
  /** Units that were sent and are on their way. */
  readonly committed: ReadonlySet<string>;
} {
  const commandRoster = useCommandRoster(
    !!campaign?.options.reinforcementsArriveLater && !campaign.coopSession,
  );
  const terms = useMemo(
    () =>
      campaign
        ? reinforcementTerms(campaign, missionKey, battle, commandRoster)
        : undefined,
    [campaign, missionKey, battle, commandRoster],
  );
  const sent = useMemo(() => {
    const turnedBack = new Set<string>();
    const committed = new Set<string>();
    if (terms)
      for (const { unitId } of units) {
        const group = terms.groupOf(unitId);
        if (terms.present.has(unitId)) continue;
        if (terms.resultOf(group)?.result === 'turnedBack')
          turnedBack.add(unitId);
        else if (battle?.reinforcements?.[group]?.unitIds.includes(unitId))
          committed.add(unitId);
      }
    return { turnedBack, committed };
  }, [battle, terms, units]);
  return { terms, ...sent };
}
