/**
 * What the faction someone came from adds to their turnover target:
 * `getFactionModifiers`, `RetirementDefectionTracker.java:198-234` (MekHQ
 * e7adc2c). Its +4 for people from a faction at war with the campaign's is not
 * here: the game holds no record of who is at war.
 *
 * A campaign names only its kind of force, not a House. Someone without an
 * `originFaction` is from the campaign's own faction.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  capturingForce,
  isMercenaryFaction,
} from '@/lib/campaign/prisoners/fate';
import { isClanFaction } from '@/lib/starmap/factionNames';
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
  return own === CampaignType.HOUSE_COMMAND && entry.originFaction === undefined
    ? -1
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
