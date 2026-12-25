/** Who comes to a battle from elsewhere, and what they rolled so far. */
import { useMemo } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { MissionHostChoices } from '@/types/multiplayer/Protocol';

import {
  earlierLaunches,
  type IEarlierLaunches,
  type IReinforcementTerms,
  reinforcementTerms,
} from '@/lib/campaign/encounter/missionArrivals';

import { useCommandRoster } from './ForceCommand';

const NO_UNITS: readonly IRosterUnitProjection[] = [];

type ToldArrivals = MissionHostChoices['later'];

/**
 * What the host's page tells the others about a battle in which other forces
 * arrive later; undefined when all start on the map, and for everybody else.
 */
export function useArrivalsToTell(
  campaign: ICampaign | null,
  missionKey: string | null,
  battle: IContractBattle | undefined,
  chosen: boolean,
): ToldArrivals {
  const hosting = campaign?.coopSession?.mode === 'host';
  const { terms } = useReinforcementTerms(
    hosting ? campaign : null,
    missionKey,
    battle,
    NO_UNITS,
    chosen,
  );
  return useMemo(() => {
    if (!campaign || !battle || !terms) return undefined;
    return {
      battleId: battle.id,
      rolled: Object.keys(battle.reinforcements ?? {}).length,
      sooner: terms.sooner,
      chances: Object.fromEntries(
        Array.from(campaign.forces.values())
          .filter(({ unitIds }) => unitIds.some((id) => !terms.present.has(id)))
          .map(({ id }) => [id, terms.chancesOf(id)]),
      ),
    };
  }, [battle, campaign, terms]);
}

/** `told`: for a guest, what the host's page says of this battle. */
export function useReinforcementTerms(
  campaign: ICampaign | null,
  missionKey: string | null,
  battle: IContractBattle | undefined,
  units: readonly IRosterUnitProjection[],
  /** Co-op: the host lets other forces arrive later in this battle. */
  chosen = false,
  told?: ToldArrivals,
): IEarlierLaunches & { readonly terms: IReinforcementTerms | undefined } {
  const commandRoster = useCommandRoster(
    !!campaign?.options.reinforcementsArriveLater,
  );
  const terms = useMemo(() => {
    const own =
      campaign &&
      reinforcementTerms(campaign, missionKey, battle, commandRoster, chosen);
    if (!own || !told) return own ?? undefined;
    return {
      ...own,
      sooner: told.sooner,
      chancesOf: (group: string) => told.chances[group] ?? own.chancesOf(group),
    };
  }, [campaign, missionKey, battle, commandRoster, chosen, told]);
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
