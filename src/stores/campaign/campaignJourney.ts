/**
 * A journey as one campaign advance: the fee is paid on departure, every
 * travel day runs as a campaign day, and the jump is logged on arrival.
 */

import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';

import { departForSystem } from '@/lib/starmap/starmapTravelPreview';
import { type IStarmapTravelPreview } from '@/lib/starmap/starmapTravelTypes';
import { plural } from '@/utils/formatting/plural';

import type { ICampaignAdvance, IComputedDay } from './campaignDayCompute';
import type { AppendEntry } from './contractPaymentActivity';
import type { CampaignGet } from './useCampaignStore.types';

import { campaignDayFor } from './campaignDayActivity';

/** The advance that takes the company to `systemId` as `preview` plans it. */
export function journeyAdvance(
  get: CampaignGet,
  systemId: string,
  preview: IStarmapTravelPreview,
): ICampaignAdvance {
  return {
    days: preview.elapsedDays,
    name: 'jump',
    travelToSystemId: systemId,
    depart: (campaign) => departForSystem(campaign, preview),
    arrive: (days) => emitTravelActivityEntries(get, preview, days),
  };
}

/**
 * The journey's own entries: the jump, its fee and the repairs finished on
 * the way. Each day's costs and recoveries are logged with the day.
 */
function emitTravelActivityEntries(
  get: CampaignGet,
  preview: IStarmapTravelPreview,
  days: readonly IComputedDay[],
): void {
  const { campaign } = get();
  const destination = preview.destinationSystem;
  if (!campaign || !destination) return;

  const campaignDay = campaignDayFor(campaign);
  const entries: IActivityLogEntry[] = [];
  const append: AppendEntry = (entry) => entries.push(entry);
  const jumpId = `travel-${campaign.id}-${preview.generatedAt}-${destination.id}`;
  append({
    id: jumpId,
    timestamp: preview.generatedAt,
    campaignDay,
    category: 'travel',
    message: `Jumped to ${destination.name} over ${plural(preview.elapsedDays, 'day')}.`,
    payload: {
      event: 'jump',
      fromSystemId: preview.fromSystem.id,
      toSystemId: destination.id,
      toSystemName: destination.name,
    },
  });

  if (!preview.travelFees.isZero()) {
    append({
      id: `act-finances-travel-fee-${campaign.id}-${preview.generatedAt}-${destination.id}`,
      timestamp: preview.generatedAt,
      campaignDay,
      category: 'finances',
      causedBy: jumpId,
      message: `Travel fees: ${preview.travelFees.format()}`,
      payload: {
        event: 'spend',
        amount: -preview.travelFees.amount,
        currency: 'C-bills',
        memo: `${preview.fromSystem.name} to ${destination.name}`,
      },
    });
  }

  days
    .flatMap((day) => day.events)
    .filter((event) => event.type === 'repair_completed')
    .forEach((event, index) => {
      const unitId =
        typeof event.data?.unitId === 'string' ? event.data.unitId : 'unit';
      append({
        id: `act-technical-travel-repair-${campaign.id}-${preview.generatedAt}-${unitId}-${index}`,
        timestamp: preview.generatedAt,
        campaignDay,
        category: 'technical',
        message: event.description,
        payload: {
          event: 'repair-complete',
          unitId,
          unitName: unitId,
        },
      });
    });
  get().appendActivityLogEntry(...entries);
}
