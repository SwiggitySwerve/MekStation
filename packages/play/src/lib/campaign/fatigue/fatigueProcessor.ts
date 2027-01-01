/** Monday's fatigue: forces stood down, then each person's recovery (`fatigue.ts`). */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { isInTransit } from '@/lib/campaign/isInTransit';
import { ForceRole } from '@/types/campaign/enums';

import type { ICampaignDayStores } from '../campaignDayStores';

import { selectActiveContracts } from '../campaignCommandSelectors';
import { openBattles } from '../contracts/contractBattles';
import {
  DayPhase,
  isMonday,
  PERSONNEL_NEWS,
  personnelNews,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import { crewOf } from '../personnel/pilotSeats';
import { getCombatTeamsForContract } from '../processors/scenarioGenerationProcessor';
import {
  effectiveFatigue,
  fatigueMonday,
  fatigueOptions,
  type IFatigueCompany,
} from './fatigue';

/**
 * The forces too tired to be offered a battle this week: at least half the
 * units, rounded up, have somebody aboard at the threshold. A force with a
 * battle waiting is left in place (`Fatigue.java:299-355`, run on Mondays
 * before recovery, `CampaignNewDayManager.java:441-442`). MekHQ withdraws them
 * from a StratCon track; here the week's battles pass them by
 * (`getCombatTeamsForContract` reads the event).
 */
function standDowns(
  campaign: ICampaign,
  company: IFatigueCompany,
): IDayEvent[] {
  const { useFatigue, standDownThreshold } = fatigueOptions(campaign);
  const onTheRoad = isInTransit(campaign.arrivesOn, campaign.currentDate);
  if (
    !useFatigue ||
    standDownThreshold <= 0 ||
    !campaign.options.useAtBScenarios ||
    onTheRoad
  )
    return [];
  const contracts = selectActiveContracts(campaign);
  const waiting = new Set(
    contracts.flatMap((contract) =>
      openBattles(contract).map((battle) => battle.forceId),
    ),
  );
  const teams = new Set(
    contracts.flatMap((contract) =>
      getCombatTeamsForContract(campaign, contract).map((team) => team.forceId),
    ),
  );
  const tooTired = (pilotId: string) => {
    const entry = company.pilots.find((one) => one.pilotId === pilotId);
    return (
      !!entry &&
      effectiveFatigue(
        entry,
        company.vaultPilot?.(pilotId) ?? null,
        campaign,
      ) >= standDownThreshold
    );
  };
  return Array.from(teams).flatMap((forceId) => {
    const force = campaign.forces.get(forceId);
    if (!force || force.forceType !== ForceRole.STANDARD) return [];
    const tired = force.unitIds.filter((unitId) => {
      const unit = company.units.find((one) => one.unitId === unitId);
      return !!unit && crewOf(unit).some(tooTired);
    }).length;
    if (waiting.has(forceId) || tired < Math.ceil(force.unitIds.length / 2))
      return [];
    return [
      {
        type: PERSONNEL_NEWS,
        description: `Command Alert: Due to excess fatigue among its personnel, ${force.name} has been withdrawn from active duty.`,
        severity: 'warning' as const,
        data: { standDownForceId: forceId },
      },
    ];
  });
}

export function createFatigueProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'fatigue',
    phase: DayPhase.PERSONNEL,
    displayName: 'Fatigue Recovery',

    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      if (!isMonday(date)) return { campaign, events: [] };
      const today = { ...campaign, currentDate: date };
      const { pilots, units } = stores.roster.getState();
      const vault = stores.vault.getState().pilots;
      const company = {
        units,
        pilots,
        vaultPilot: (id: string) =>
          vault.find((pilot) => pilot.id === id) ?? null,
      };
      const events = standDowns(today, company);
      const patches = new Map<string, Partial<ICampaignRosterEntry>>();
      for (const entry of pilots) {
        const after = fatigueMonday(entry, today, company);
        events.push(
          ...after.news.map((text) => personnelNews(entry.pilotId, text)),
        );
        if (after.entry === entry) continue;
        const { fatigue, status, recoveringFromFatigue } = after.entry;
        patches.set(entry.pilotId, {
          status,
          ...(fatigue !== undefined && { fatigue }),
          ...(recoveringFromFatigue !== undefined && { recoveringFromFatigue }),
        });
      }
      if (patches.size > 0) stores.roster.getState().applyPilotPatches(patches);
      return { campaign, events };
    },
  };
}
