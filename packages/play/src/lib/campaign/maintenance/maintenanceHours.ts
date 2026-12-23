import type { ICampaign } from '@/types/campaign/Campaign';

/** The hours a campaign's workshop works each day without hired technicians. */
export const DEFAULT_DAILY_REPAIR_HOURS = 8;

/** The hours maintenance took from the workshop on this day. */
export function maintenanceShiftHours(campaign: ICampaign, date: Date): number {
  const day = date.toISOString().slice(0, 10);
  return Object.values(campaign.unitMaintenance ?? {}).reduce(
    (sum, { lastCheck }) =>
      lastCheck?.date === day ? sum + lastCheck.shiftHours : sum,
    0,
  );
}
