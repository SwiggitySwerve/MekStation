/**
 * Bought units joining on their day. A delivery leaves the campaign's list in
 * the same save that puts the unit on the roster, so one that was not saved is
 * still listed and is tried again after the next day or load.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { toast } from '@/components/shared/Toast';
import {
  campaignWithDeliveredUnit,
  dueUnitDeliveries,
} from '@/lib/campaign/markets/unitDelivery';

import type { CampaignGet } from './useCampaignStore.types';

import { campaignDayFor } from './campaignDayActivity';
import { ensureCampaignUnitMaxStates } from './campaignUnitMaxStates';

/** Enrol every unit whose day has come. Never rejects. */
export async function deliverDueUnits(get: CampaignGet): Promise<void> {
  const open: ICampaignWithCommand | null = get().campaign;
  if (!open || open.coopSession?.mode === 'guest') return;
  for (const delivery of dueUnitDeliveries(open)) {
    const { unitId, unitRef, unitName, chassisVariant } = delivery;
    const notAdded = (reason: string) =>
      toast({
        message: `${unitName} has arrived but could not be added (${reason}). It is tried again after the next day.`,
        variant: 'warning',
      });
    try {
      const campaign: ICampaignWithCommand | null = get().campaign;
      if (campaign?.id !== open.id) return;
      // Another call may have enrolled it while this one waited.
      if (!campaign.unitDeliveries?.some((one) => one.unitId === unitId))
        continue;
      const next = campaignWithDeliveredUnit(campaign, delivery);
      if (!next) return void notAdded('the root force is missing');
      const result = await get().commitRosterChange(
        campaign,
        ({ units, pilots }) => ({
          units: units.some((one) => one.unitId === unitId)
            ? units
            : [
                ...units,
                {
                  unitId,
                  unitRef,
                  unitSource: 'canonical',
                  unitName,
                  chassisVariant,
                  readiness: 'Ready',
                },
              ],
          pilots,
        }),
        next,
        true,
      );
      if (!result.committed) {
        notAdded(result.reason ?? 'the save was refused');
        continue;
      }
      get().appendActivityLogEntry({
        id: `act-unit-delivery-${unitId}`,
        campaignId: campaign.id,
        category: 'acquisitions',
        timestamp: new Date().toISOString(),
        campaignDay: campaignDayFor(next),
        message: `Delivered: ${unitName}`,
        payload: {
          event: 'day-event',
          dayEventType: 'delivery',
          severity: 'info',
        },
      });
      // The server now stores the unit, so its armor and structure can be read.
      await ensureCampaignUnitMaxStates(campaign.id);
    } catch (error) {
      notAdded(error instanceof Error ? error.message : String(error));
    }
  }
}
