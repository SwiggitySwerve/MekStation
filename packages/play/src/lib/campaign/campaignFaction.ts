/**
 * The House or Clan a campaign belongs to. It is kept in `factionId`, under the
 * names contracts use. A campaign that names none keeps its type there
 * ("house_command"), as every campaign did before the choice existed.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { factionCodesOf } from '@/lib/starmap/factionNames';
import { CampaignType } from '@/types/campaign/CampaignType';

import { CLAN_EMPLOYERS, hasEnded } from './contracts/contractMarketConstants';

const HOUSES = ['Davion', 'Steiner', 'Kurita', 'Liao', 'Marik'] as const;

/** The factions a campaign of this type can belong to; none for the others. */
export function campaignFactionChoices(type: CampaignType): readonly string[] {
  if (type === CampaignType.HOUSE_COMMAND) return HOUSES;
  return type === CampaignType.CLAN ? CLAN_EMPLOYERS : [];
}

/**
 * Those of them that can be chosen on `date`. A Clan company may start before
 * the invasion; `campaignStart.ts` keeps it from starting before the Clans.
 */
export function campaignFactionsOn(
  type: CampaignType,
  date: Date,
): readonly string[] {
  return campaignFactionChoices(type).filter((name) => !hasEnded(name, date));
}

/** The campaign's House or Clan; undefined when none was chosen. */
export function campaignFaction({
  campaignType,
  factionId,
}: Pick<ICampaign, 'campaignType' | 'factionId'>): string | undefined {
  return campaignFactionChoices(campaignType).find(
    (name) => name === factionId,
  );
}

/** Its MegaMek codes; empty when none was chosen. */
export function campaignFactionCodes(
  campaign: Pick<ICampaign, 'campaignType' | 'factionId'>,
): readonly string[] {
  const name = campaignFaction(campaign);
  return name === undefined ? [] : factionCodesOf(name);
}
