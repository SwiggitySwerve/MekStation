/**
 * Every reason that counts in a turnover check, in the order the day report
 * lists them. MekHQ `RetirementDefectionTracker.java` (e7adc2c) also counts
 * management skill, unit rating, origin, family and Tactical Genius; this app
 * has none of those (docs/OPEN-WORK.md).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { fatigueOptions } from '../fatigue/fatigue';
import {
  getAgeModifier,
  getBaseTargetModifier,
  getFatigueModifier,
  getFounderModifier,
  getHostileTerritoryModifier,
  getInjuryModifier,
  getLoyaltyModifier,
  getMissionStatusModifier,
  getOfficeModifier,
  getOfficerModifier,
  getPirateModifier,
  getRecentPromotionModifier,
  getServiceContractModifier,
  getSharesModifier,
  getSkillDesirabilityModifier,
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
      id: 'shares',
      displayName: 'Profit Shares',
      evaluate: (_entry, _pilot, campaign) => getSharesModifier(campaign),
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
  ];
