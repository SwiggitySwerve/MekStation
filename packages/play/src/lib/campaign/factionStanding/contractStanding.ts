/** What the end of a contract does to the company's faction standing. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import {
  STANDING_LEVEL_NAMES,
  type IFactionStanding,
} from '@/types/campaign/factionStanding/IFactionStanding';
import { REGARD_DELTAS } from '@/types/campaign/factionStanding/IFactionStanding';

import type { IDayEvent } from '../dayPipeline';

import { CLAN_EMPLOYERS } from '../contracts/contractMarketConstants';
import {
  adjustRegard,
  createDefaultStanding,
  processContractOutcome,
} from './standingService';

const OUTCOMES: Partial<
  Record<MissionStatus, Parameters<typeof processContractOutcome>[3]>
> = {
  [MissionStatus.SUCCESS]: 'success',
  [MissionStatus.PARTIAL]: 'partial',
  [MissionStatus.FAILED]: 'failure',
  [MissionStatus.BREACH]: 'breach',
};

/**
 * Longer contracts move standing more (MekHQ FactionStandings.java:1321-1323 at
 * e7adc2c). Our own rule: months are the contract's dates in 30-day steps, and
 * a contract without both dates counts as one month.
 */
function durationFactor({
  startDate,
  endDate,
}: Pick<IContract, 'startDate' | 'endDate'>): number {
  const days =
    startDate && endDate
      ? (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000
      : 0;
  const months = Math.max(1, Math.round(days / 30) || 1);
  return 1 + Math.log1p(Math.sqrt(months / 6));
}

/**
 * Moves the employer's regard by the contract's result, and the target's by
 * half as much the other way. A contract is counted once: its id stays in the
 * saved history. Returns the same campaign when nothing changes.
 */
export function applyContractStanding(
  campaign: ICampaign,
  contract: IContract,
  date: Date,
): ICampaign {
  const outcome = OUTCOMES[contract.status];
  const { trackFactionStanding, regardChangeMultiplier } = campaign.options;
  if (!trackFactionStanding || !outcome || !contract.employerId)
    return campaign;
  const standings = campaign.factionStandings ?? {};
  const counted = Object.values(standings).some(({ history }) =>
    history.some(({ contractId }) => contractId === contract.id),
  );
  if (counted) return campaign;
  return {
    ...campaign,
    factionStandings: processContractOutcome(
      standings,
      contract.employerId,
      contract.targetId || undefined,
      outcome,
      date,
      {
        multiplier: (regardChangeMultiplier ?? 1) * durationFactor(contract),
        contract,
      },
    ),
  };
}

/**
 * What signing a contract does to the faction it is against: its regard falls,
 * half as far for a Clan (MekHQ FactionStandings.java:1196-1225 at e7adc2c).
 * The browser and the server both sign through this. The entry names no
 * contract, because an entry that does marks the contract's end as counted.
 */
export function standingsAfterAccept(
  campaign: Pick<ICampaign, 'factionStandings'> & {
    readonly options: Pick<
      ICampaign['options'],
      'trackFactionStanding' | 'regardChangeMultiplier'
    >;
  },
  contract: Pick<IContract, 'name' | 'targetId' | 'startDate' | 'endDate'>,
  date: Date,
): ICampaign['factionStandings'] {
  const { trackFactionStanding, regardChangeMultiplier } = campaign.options;
  const { targetId } = contract;
  if (!trackFactionStanding || !targetId) return campaign.factionStandings;
  return {
    ...campaign.factionStandings,
    [targetId]: adjustRegard(
      campaign.factionStandings?.[targetId] ?? createDefaultStanding(targetId),
      REGARD_DELTAS.ACCEPT_ENEMY_CONTRACT *
        (CLAN_EMPLOYERS.includes(targetId) ? 0.5 : 1),
      `Contract accepted: ${contract.name}`,
      date,
      (regardChangeMultiplier ?? 1) * durationFactor(contract),
    ),
  };
}

/** One day-report line for each faction whose regard differs between the two. */
export function standingChangeEvents(
  before: ICampaign,
  after: ICampaign,
  /** The one contract whose end moved the standings, where there is one. */
  contractId?: string,
): IDayEvent[] {
  const standings: [string, IFactionStanding][] = Object.entries(
    after.factionStandings ?? {},
  );
  return standings.flatMap(([factionId, { regard, level }]) => {
    const earlier = before.factionStandings?.[factionId]?.regard ?? 0;
    if (regard === earlier) return [];
    const moved = regard > earlier ? 'rose' : 'fell';
    return [
      {
        type: 'faction_standing_changed',
        description: `Standing with ${factionId} ${moved} to ${regard.toFixed(1)} (${STANDING_LEVEL_NAMES[level]})`,
        severity: regard > earlier ? 'info' : 'warning',
        data: {
          factionId,
          regard,
          previousRegard: earlier,
          ...(contractId && { contractId }),
        },
      },
    ];
  });
}
