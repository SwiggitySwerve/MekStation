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
  /** Units that cannot reach the battle, and why. */
  readonly unreachable: ReadonlyMap<string, string>;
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
    const unreachable = new Map<string, string>();
    const committed = new Set<string>();
    if (terms)
      for (const { unitId } of units) {
        if (terms.present.has(unitId)) continue;
        const refusal = terms.refusalOf(unitId);
        const kept = battle?.reinforcements?.[terms.groupOf(unitId)];
        if (refusal) unreachable.set(unitId, refusal);
        // One that fought its way out may come, and does not have to.
        else if (
          kept?.result !== 'intercepted' &&
          kept?.unitIds.includes(unitId)
        )
          committed.add(unitId);
      }
    return { unreachable, committed };
  }, [battle, terms, units]);
  return { terms, ...sent };
}
