/**
 * The fatigue of a force that got away from an enemy that had caught it
 * (MekHQ e7adc2c StratConRulesManager.java:2429-2442): everyone aboard its
 * units gains the fatigue of one battle, and may go on leave for it.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { getAllUnits } from '@/types/campaign/Force';

import type { ICommandRoster } from '../campaignForces';

import { crewOf } from '../personnel/pilotSeats';
import { fatigueActions, fatigueAfterBattle, fatigueOptions } from './fatigue';

/** What changes on whom, by person; nothing with fatigue off. */
export function evasionFatigue(
  campaign: ICampaign,
  forceIds: readonly string[],
  roster: ICommandRoster,
): ReadonlyMap<string, Partial<ICampaignRosterEntry>> {
  const { useFatigue, fatigueRate } = fatigueOptions(campaign);
  if (!useFatigue) return new Map();
  const unitIds = new Set(
    forceIds.flatMap((id) => {
      const force = campaign.forces.get(id);
      return force ? getAllUnits(force, campaign.forces) : [];
    }),
  );
  const aboard = new Set(
    roster.units.filter(({ unitId }) => unitIds.has(unitId)).flatMap(crewOf),
  );
  return new Map(
    roster.pilots
      .filter(({ pilotId }) => aboard.has(pilotId))
      .map((entry) => {
        const pilot = roster.vaultPilot?.(entry.pilotId) ?? null;
        const { fatigue, status, recoveringFromFatigue } = fatigueActions(
          {
            ...entry,
            fatigue: fatigueAfterBattle(
              entry,
              fatigueRate,
              0,
              false,
              pilot?.abilities?.map(({ abilityId }) => abilityId) ?? [],
            ),
          },
          pilot,
          campaign,
        ).entry;
        return [
          entry.pilotId,
          {
            fatigue,
            status,
            ...(recoveringFromFatigue !== undefined && {
              recoveringFromFatigue,
            }),
          },
        ] as const;
      }),
  );
}
