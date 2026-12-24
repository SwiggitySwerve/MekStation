/**
 * What the faction someone came from adds to their turnover target:
 * `getFactionModifiers`, `RetirementDefectionTracker.java:198-234` (MekHQ
 * e7adc2c). Someone without an `originFaction` is from the campaign's own
 * faction. A House or Clan campaign may name its faction (campaignFaction).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  campaignFaction,
  campaignFactionCodes,
} from '@/lib/campaign/campaignFaction';
import { isDatedCampaign } from '@/lib/campaign/contracts/contractMarketConstants';
import {
  capturingForce,
  isMercenaryFaction,
} from '@/lib/campaign/prisoners/fate';
import { factionCodesOf, isClanFaction } from '@/lib/starmap/factionNames';
import { starMap } from '@/lib/starmap/starMap';
import { CampaignType } from '@/types/campaign/CampaignType';

/** The kind of faction this person is from. */
function originKind(
  { originFaction }: ICampaignRosterEntry,
  campaign: ICampaign,
): CampaignType {
  if (originFaction === undefined) return capturingForce(campaign);
  if (isClanFaction(originFaction)) return CampaignType.CLAN;
  if (isMercenaryFaction(originFaction)) return CampaignType.MERCENARY;
  if (/pirate/i.test(originFaction)) return CampaignType.PIRATE;
  if (/comstar|word of blake/i.test(originFaction)) return CampaignType.COMSTAR;
  return CampaignType.HOUSE_COMMAND;
}

/** A House keeps its own people, and ComStar those from ComStar. */
export function getFactionLoyaltyModifier(
  entry: ICampaignRosterEntry,
  campaign: ICampaign,
): number {
  const own = capturingForce(campaign);
  if (own === CampaignType.COMSTAR)
    return originKind(entry, campaign) === CampaignType.COMSTAR ? -2 : 0;
  const sameHouse =
    entry.originFaction === undefined ||
    entry.originFaction === campaignFaction(campaign);
  return own === CampaignType.HOUSE_COMMAND && sameHouse ? -1 : 0;
}

/**
 * Whether a turnover check needs the star map (loadStarMap) first: only people
 * who name a faction are judged by its data.
 */
export const originsNeedStarMap = (
  roster: readonly ICampaignRosterEntry[],
): boolean => roster.some((entry) => entry.originFaction !== undefined);

/**
 * +4 for someone whose faction is at war with the campaign's House or Clan on
 * the day (RetirementDefectionTracker.java:228-232). The campaign's own people
 * are never at war with it: from 2755 on the data has no civil war that sets
 * one of these factions against itself.
 */
export function getFactionEnemyModifier(
  { originFaction }: ICampaignRosterEntry,
  campaign: ICampaign,
): number {
  const own = campaignFaction(campaign);
  const date = campaign.currentDate;
  if (own === undefined || originFaction === undefined || originFaction === own)
    return 0;
  // A campaign without a date of its own has no wars.
  if (!isDatedCampaign(date)) return 0;
  const { diplomacy } = starMap();
  const theirs = factionCodesOf(originFaction);
  return campaignFactionCodes(campaign).some((ours) =>
    theirs.some((code) => diplomacy.isAtWar(ours, code, date)),
  )
    ? 4
    : 0;
}

/** A pirate is restless anywhere but among pirates. */
export function getPirateOriginModifier(
  entry: ICampaignRosterEntry,
  campaign: ICampaign,
): number {
  return capturingForce(campaign) !== CampaignType.PIRATE &&
    originKind(entry, campaign) === CampaignType.PIRATE
    ? 1
    : 0;
}

export function getMercenaryOriginModifier(
  entry: ICampaignRosterEntry,
  campaign: ICampaign,
): number {
  return originKind(entry, campaign) === CampaignType.MERCENARY ? 1 : 0;
}

export function getClanOriginModifier(
  entry: ICampaignRosterEntry,
  campaign: ICampaign,
): number {
  return originKind(entry, campaign) === CampaignType.CLAN ? -2 : 0;
}
