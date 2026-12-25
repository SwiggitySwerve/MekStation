import type { ICampaignMissionRecord } from '@/stores/campaign/campaignRosterStore.types';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

/**
 * Per `canonicalize-unit-combat-state` PR-B: the dashboard's roster row
 * is the thin `IRosterUnitProjection` (display identity + readiness).
 * Damage data is read from canonical
 * `useCampaignStore.campaign.unitCombatStates` by the unit card
 * directly — see `CampaignDashboardPage.sections.tsx`.
 */
export type CampaignRosterUnit = IRosterUnitProjection;

export type CampaignMissionHistoryItem = Pick<
  ICampaignMissionRecord,
  'id' | 'name' | 'missionNumber' | 'result'
>;
