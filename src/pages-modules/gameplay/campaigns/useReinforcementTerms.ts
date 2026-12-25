/** Who comes to a battle from elsewhere, and what they rolled so far. */
import { useMemo } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  earlierLaunches,
  type IEarlierLaunches,
  type IReinforcementTerms,
  reinforcementTerms,
} from '@/lib/campaign/encounter/missionArrivals';

import { useCommandRoster } from './ForceCommand';

export function useReinforcementTerms(
  campaign: ICampaign | null,
  missionKey: string | null,
  battle: IContractBattle | undefined,
  units: readonly IRosterUnitProjection[],
  /** Co-op: the host lets other forces arrive later in this battle. */
  chosen = false,
): IEarlierLaunches & { readonly terms: IReinforcementTerms | undefined } {
  const commandRoster = useCommandRoster(
    !!campaign?.options.reinforcementsArriveLater,
  );
  const terms = useMemo(
    () =>
      campaign
        ? reinforcementTerms(
            campaign,
            missionKey,
            battle,
            commandRoster,
            chosen,
          )
        : undefined,
    [campaign, missionKey, battle, commandRoster, chosen],
  );
  const sent = useMemo(
    () =>
      earlierLaunches(
        terms,
        battle,
        units.map(({ unitId }) => unitId),
      ),
    [battle, terms, units],
  );
  return { terms, ...sent };
}
