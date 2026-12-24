/**
 * Every reason that counts in a turnover check, in the order the day report
 * lists them. MekHQ `RetirementDefectionTracker.java` (e7adc2c) also counts
 * family, which this app does not track (docs/OPEN-WORK.md).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { campaignFaction } from '../campaignFaction';
import { fatigueOptions } from '../fatigue/fatigue';
import {
  getAgeModifier,
  getBaseTargetModifier,
  getClanOriginModifier,
  getFactionEnemyModifier,
  getFactionLoyaltyModifier,
  getFatigueModifier,
  getFounderModifier,
  getHostileTerritoryModifier,
  getInjuryModifier,
  getLoyaltyModifier,
  getManagementSkillModifier,
  getMercenaryOriginModifier,
  getMissionStatusModifier,
  getOfficeModifier,
  getOfficerModifier,
  getPirateModifier,
  getPirateOriginModifier,
  getRecentPromotionModifier,
  getServiceContractModifier,
  getSharesModifier,
  getSkillDesirabilityModifier,
  getTacticalGeniusModifier,
  getUnitRatingModifier,
} from './modifiers';

interface TurnoverModifierDefinition {
  readonly id: string;
  /** Shown in the day report. */
  readonly displayName: string;
  /** Absent: the reason is listed in every campaign. */
  readonly appliesTo?: (campaign: ICampaign) => boolean;
  readonly evaluate: (
    entry: ICampaignRosterEntry,
    pilot: IPilot | null,
    campaign: ICampaign,
    roster: readonly ICampaignRosterEntry[],
    /** Pilot records of the roster, by pilot id. */
    pilots: ReadonlyMap<string, IPilot>,
  ) => number;
}

export const TURNOVER_MODIFIER_REGISTRY: readonly TurnoverModifierDefinition[] =
  [
    {
      id: 'baseTarget',
      displayName: 'Base Target',
      evaluate: (_entry, _pilot, campaign) => getBaseTargetModifier(campaign),
    },
    {
      id: 'founder',
      displayName: 'Founder',
      evaluate: (entry, pilot) => getFounderModifier(entry, pilot),
    },
    {
      id: 'serviceContract',
      displayName: 'Service Contract',
      evaluate: (entry, pilot, campaign) =>
        getServiceContractModifier(entry, pilot, campaign),
    },
    {
      id: 'skillDesirability',
      displayName: 'Skill Desirability',
      evaluate: (entry, pilot, campaign) =>
        getSkillDesirabilityModifier(entry, pilot, campaign),
    },
    {
      id: 'recentPromotion',
      displayName: 'Recent Promotion',
      evaluate: (entry, pilot, campaign) =>
        getRecentPromotionModifier(entry, pilot, campaign),
    },
    {
      id: 'fatigue',
      displayName: 'Fatigue',
      appliesTo: (campaign) => fatigueOptions(campaign).useFatigue,
      evaluate: (entry, pilot, campaign) =>
        getFatigueModifier(entry, pilot, campaign),
    },
    {
      id: 'hrStrain',
      displayName: 'Too Few Administrators',
      evaluate: (_entry, _pilot, campaign, roster) =>
        getOfficeModifier(campaign, roster),
    },
    {
      id: 'managementSkill',
      displayName: 'Management Skill',
      evaluate: (entry, _pilot, _campaign, roster, pilots) =>
        getManagementSkillModifier(entry, roster, pilots),
    },
    {
      id: 'shares',
      displayName: 'Profit Shares',
      evaluate: (_entry, _pilot, campaign) => getSharesModifier(campaign),
    },
    {
      id: 'unitRating',
      displayName: 'Unit Rating',
      evaluate: (_entry, _pilot, _campaign, roster, pilots) =>
        getUnitRatingModifier(roster, pilots),
    },
    {
      id: 'hostileTerritory',
      displayName: 'Hostile Territory',
      evaluate: (_entry, _pilot, campaign) =>
        getHostileTerritoryModifier(campaign),
    },
    {
      id: 'missionStatus',
      displayName: 'Mission Status',
      evaluate: (_entry, _pilot, campaign) =>
        getMissionStatusModifier(campaign),
    },
    {
      id: 'loyalty',
      displayName: 'Loyalty',
      evaluate: (entry) => getLoyaltyModifier(entry),
    },
    {
      id: 'factionCampaign',
      displayName: 'Pirate Band',
      evaluate: (_entry, _pilot, campaign) => getPirateModifier(campaign),
    },
    {
      id: 'factionLoyalty',
      displayName: 'Faction Loyalty',
      evaluate: (entry, _pilot, campaign) =>
        getFactionLoyaltyModifier(entry, campaign),
    },
    {
      id: 'pirateOrigin',
      displayName: 'Pirate Origin',
      evaluate: (entry, _pilot, campaign) =>
        getPirateOriginModifier(entry, campaign),
    },
    {
      id: 'mercenaryOrigin',
      displayName: 'Mercenary Origin',
      evaluate: (entry, _pilot, campaign) =>
        getMercenaryOriginModifier(entry, campaign),
    },
    {
      id: 'clanOrigin',
      displayName: 'Clan Origin',
      evaluate: (entry, _pilot, campaign) =>
        getClanOriginModifier(entry, campaign),
    },
    {
      id: 'factionEnemy',
      displayName: 'Enemy Faction',
      appliesTo: (campaign) => campaignFaction(campaign) !== undefined,
      evaluate: (entry, _pilot, campaign) =>
        getFactionEnemyModifier(entry, campaign),
    },
    {
      id: 'age',
      displayName: 'Age',
      evaluate: (entry, pilot, campaign) =>
        getAgeModifier(entry, pilot, campaign),
    },
    {
      id: 'injuries',
      displayName: 'Injuries',
      evaluate: (entry, pilot) => getInjuryModifier(entry, pilot),
    },
    {
      id: 'officer',
      displayName: 'Officer Status',
      evaluate: (entry, pilot, campaign) =>
        getOfficerModifier(entry, pilot, campaign),
    },
    {
      id: 'tacticalGenius',
      displayName: 'Tactical Genius',
      evaluate: (entry, pilot, campaign) =>
        getTacticalGeniusModifier(
          entry,
          pilot,
          getOfficerModifier(entry, pilot, campaign),
        ),
    },
  ];
