import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';

import { campaignDay } from './contracts/contractBattles';

/**
 * One sentence for each battle recorded on `day`, naming the units it
 * destroyed. A battle is recorded either when its result is taken over, before
 * the day advances, or by the day itself; both carry the same date.
 */
export function battleNews(
  campaign: ICampaign & {
    readonly recentlyAppliedOutcomes?: readonly IAppliedCombatOutcome[];
  },
  day: Date,
  units: readonly Pick<IRosterUnitProjection, 'unitId' | 'unitName'>[],
): readonly string[] {
  return (campaign.recentlyAppliedOutcomes ?? [])
    .filter(
      ({ appliedOn }) =>
        appliedOn !== undefined &&
        campaignDay(new Date(appliedOn)) === campaignDay(day),
    )
    .map(({ contractId, unitManifest = {} }) => {
      const mission = campaign.missions.get(contractId ?? '');
      const lost = Object.values(unitManifest).flatMap((entry) => {
        if (!('rosterUnitId' in entry)) return [];
        const id = entry.rosterUnitId;
        const state = campaign.unitCombatStates[id];
        const destroyed =
          state !== undefined &&
          deriveRosterReadiness(state, campaign.unitMaxStates?.[id]) ===
            'Destroyed';
        const name = units.find((unit) => unit.unitId === id)?.unitName;
        return destroyed && name ? [name] : [];
      });
      return `Battle fought${mission ? ` for "${mission.name}"` : ''}.${lost.length ? ` Destroyed: ${lost.join(', ')}.` : ''}`;
    });
}
