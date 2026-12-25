/**
 * Every reason that counts in a turnover check, in the order the day report
 * lists them. MekHQ `RetirementDefectionTracker.java` (e7adc2c) also counts
 * family, which this app does not track (docs/OPEN-WORK.md).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { fatigueOptions } from '../fatigue/fatigue';
import {
  getAgeModifier,
  getBaseTargetModifier,
  getClanOriginModifier,
  getEnemyOriginModifier,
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

/** MekHQ's one switch for all of `getFactionModifiers` (`:589`). */
const factionReasonsCount = ({ options }: ICampaign) =>
  options.useFactionModifiers !== false;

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
      evaluate: getFounderModifier,
    },
    {
      id: 'serviceContract',
      displayName: 'Service Contract',
      evaluate: getServiceContractModifier,
    },
    {
      id: 'skillDesirability',
      displayName: 'Skill Desirability',
      evaluate: getSkillDesirabilityModifier,
    },
    {
      id: 'recentPromotion',
      displayName: 'Recent Promotion',
      // MekHQ's switch for this is USE_TIME_IN_RANK (`:474`).
      appliesTo: ({ options }) => options.useRecentPromotionModifier !== false,
      evaluate: getRecentPromotionModifier,
    },
    {
      id: 'fatigue',
      displayName: 'Fatigue',
      appliesTo: (campaign) => fatigueOptions(campaign).useFatigue,
      evaluate: getFatigueModifier,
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
      evaluate: getLoyaltyModifier,
    },
    {
      id: 'factionCampaign',
      displayName: 'Pirate Band',
      appliesTo: factionReasonsCount,
      evaluate: (_entry, _pilot, campaign) => getPirateModifier(campaign),
    },
    {
      id: 'factionLoyalty',
      displayName: 'Faction Loyalty',
      appliesTo: factionReasonsCount,
      evaluate: (entry, _pilot, campaign) =>
        getFactionLoyaltyModifier(entry, campaign),
    },
    {
      id: 'pirateOrigin',
      displayName: 'Pirate Origin',
      appliesTo: factionReasonsCount,
      evaluate: (entry, _pilot, campaign) =>
        getPirateOriginModifier(entry, campaign),
    },
    {
      id: 'mercenaryOrigin',
      displayName: 'Mercenary Origin',
      appliesTo: factionReasonsCount,
      evaluate: (entry, _pilot, campaign) =>
        getMercenaryOriginModifier(entry, campaign),
    },
    {
      id: 'clanOrigin',
      displayName: 'Clan Origin',
      appliesTo: factionReasonsCount,
      evaluate: (entry, _pilot, campaign) =>
        getClanOriginModifier(entry, campaign),
    },
    {
      id: 'factionEnemy',
      displayName: 'At War With Their Faction',
      appliesTo: factionReasonsCount,
      evaluate: (entry, _pilot, campaign) =>
        getEnemyOriginModifier(entry, campaign),
    },
    {
      id: 'age',
      displayName: 'Age',
      evaluate: getAgeModifier,
    },
    {
      id: 'injuries',
      displayName: 'Injuries',
      evaluate: getInjuryModifier,
    },
    {
      id: 'officer',
      displayName: 'Officer Status',
      evaluate: getOfficerModifier,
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
