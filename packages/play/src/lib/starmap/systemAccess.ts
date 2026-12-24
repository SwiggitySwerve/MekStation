/**
 * Whether the company may enter a system: a faction that outlawed it closes
 * the systems it holds (MekHQ FactionStandingUtilities.java:486-575 at
 * e7adc2c). MekHQ's rule about being at war with the campaign's own faction is
 * left out: a campaign here has no faction of its own.
 *
 * Only the destination of a journey is judged. MekHQ also routes around closed
 * systems (Campaign.java:4468-4473), which can leave no way to a signed
 * contract, so the stops on the way are not judged here. The system a contract
 * is fought in is always open, as MekHQ intends for contract paths
 * (Campaign.java:4398-4401).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { getStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';
import { isContract } from '@/types/campaign/Mission';

import { isOutlawed } from '../campaign/factionStanding/standingEffects';
import { starMap } from './starMap';
import { CONTRACT_FACTION_CODES } from './starmapTravelLenses';

const CODE_BY_NAME: Readonly<Record<string, string>> = CONTRACT_FACTION_CODES;

const codeOf = (factionName: string): string | undefined =>
  CODE_BY_NAME[factionName.toLowerCase()];

/**
 * The regard each holder of a system has for the company. A holder no contract
 * names has the default regard of 0.
 */
export function holderRegards(
  campaign: ICampaign,
  system: Pick<IStarSystem, 'factionCodes'>,
): readonly number[] {
  const standings = Object.entries(campaign.factionStandings ?? {});
  return system.factionCodes.map((code) => {
    const own = standings.find(([name]) => codeOf(name) === code);
    return own?.[1].regard ?? 0;
  });
}

/**
 * The company is outlawed in a system when the best regard any of its holders
 * has for it is at an outlawed level. A holder no contract names has the
 * default regard of 0. A system nobody holds outlaws nobody.
 */
function isOutlawedIn(campaign: ICampaign, system: IStarSystem): boolean {
  if (system.isAbandoned || system.factionCodes.length === 0) return false;
  const best = Math.max(...holderRegards(campaign, system));
  return isOutlawed(getStandingLevel(best));
}

/**
 * Why the company may not enter the system, in words for the player;
 * undefined when it may. Always open: with faction standing off, a system
 * without people or holder, the system of an unfinished contract, one held by
 * an unfinished contract's employer or target, and any system while the
 * company leaves one that outlawed it. Needs the star map (loadStarMap).
 */
export function closedSystemReason(
  campaign: ICampaign,
  systemId: string,
): string | undefined {
  if (!campaign.options.trackFactionStanding) return undefined;
  const map = starMap();
  const target = map.findSystem(systemId, campaign.currentDate);
  if (!target || target.population === 0) return undefined;
  if (!isOutlawedIn(campaign, target)) return undefined;

  const contracts = Array.from(campaign.missions.values())
    .filter(isContract)
    .filter(({ status }) => !isTerminalMissionStatus(status));
  const isForContract = contracts.some(
    (contract) =>
      map.resolveId(contract.systemId) === target.id ||
      [contract.employerId, contract.targetId].some((name) => {
        const code = codeOf(name);
        return code !== undefined && target.factionCodes.includes(code);
      }),
  );
  if (isForContract) return undefined;

  const current = map.findSystem(
    campaign.currentSystemId ?? 'terra',
    campaign.currentDate,
  );
  if (current && isOutlawedIn(campaign, current)) return undefined;

  return `${target.name} is closed to the company: it is held by ${target.faction}, where the company is outlawed.`;
}
