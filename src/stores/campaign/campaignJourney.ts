/**
 * A journey as one campaign advance: the fee is paid on departure, every
 * travel day runs as a campaign day, and the jump is logged on arrival.
 */

import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICampaign } from '@/types/campaign/Campaign';

import { arrivalWarNews } from '@/lib/campaign/warNews';
import { starMap } from '@/lib/starmap/starMap';
import { departForSystem } from '@/lib/starmap/starmapTravelPreview';
import { type IStarmapTravelPreview } from '@/lib/starmap/starmapTravelTypes';
import { plural } from '@/utils/formatting/plural';

import type { ICampaignAdvance, IComputedDay } from './campaignDayCompute';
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
 * The line `campaign`'s latest journey logged about the owner of the system it
 * reached, on the day it reached it and while it is still there.
 */
export function arrivalNewsOf(
  log: readonly IActivityLogEntry[],
  campaign: Pick<
    ICampaign,
    'id' | 'arrivesOn' | 'currentDate' | 'currentSystemId'
  >,
): string | undefined {
  const { arrivesOn, currentDate } = campaign;
  if (arrivesOn?.slice(0, 10) !== currentDate.toISOString().slice(0, 10))
    return undefined;
  const jump = log.findLast(
    (entry) => entry.category === 'travel' && entry.campaignId === campaign.id,
  );
  return jump?.category === 'travel' &&
    jump.payload.toSystemId === campaign.currentSystemId
    ? jump.payload.ownerNews
    : undefined;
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
  const append = (entry: IActivityLogEntry) => entries.push(entry);
  const jumpId = `travel-${campaign.id}-${preview.generatedAt}-${destination.id}`;
  const ownerNews = arrivalWarNews(
    starMap(),
    destination.id,
    new Date(preview.departureDate),
    campaign.currentDate,
  );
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
      ...(ownerNews && { ownerNews }),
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
