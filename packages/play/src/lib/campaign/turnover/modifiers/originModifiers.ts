/**
 * What the faction someone came from adds to their turnover target:
 * `getFactionModifiers`, `RetirementDefectionTracker.java:198-234` (MekHQ
 * e7adc2c). Someone without an `originFaction` is from the campaign's own
 * faction, whether or not the campaign names it.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  homeFaction,
  isEnemyOfHome,
  isSameFaction,
} from '@/lib/campaign/homeFaction';
import { capturingForce, factionKind } from '@/lib/campaign/prisoners/fate';
import { CampaignType } from '@/types/campaign/CampaignType';

/** The kind of faction this person is from. */
function originKind(
  { originFaction }: ICampaignRosterEntry,
  campaign: ICampaign,
): CampaignType {
  return originFaction === undefined
    ? capturingForce(campaign)
    : factionKind(originFaction);
}

/** A House keeps its own people, and ComStar those from ComStar. */
export function getFactionLoyaltyModifier(
  entry: ICampaignRosterEntry,
  campaign: ICampaign,
): number {
  const own = capturingForce(campaign);
  if (own === CampaignType.COMSTAR)
    return originKind(entry, campaign) === CampaignType.COMSTAR ? -2 : 0;
  if (own !== CampaignType.HOUSE_COMMAND) return 0;
  const { originFaction } = entry;
  const home = homeFaction(campaign);
  return originFaction === undefined ||
    (home !== undefined && isSameFaction(home, originFaction))
    ? -1
    : 0;
}

/** Somebody from a faction at war with the one the campaign serves. */
export const getEnemyOriginModifier = (
  entry: ICampaignRosterEntry,
  campaign: ICampaign,
): number =>
  isEnemyOfHome(campaign, entry.originFaction, campaign.currentDate) ? 4 : 0;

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
