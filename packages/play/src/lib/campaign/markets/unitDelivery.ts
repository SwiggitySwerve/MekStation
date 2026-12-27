/**
 * A bought unit on its way: how long it takes, when it is due and what the
 * campaign becomes when it joins. A unit on its way is in no force and on no
 * roster; it is only the entry in `unitDeliveries`.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IForce } from '@/types/campaign/Force';
import type {
  IUnitDelivery,
  IUnitMarketOffer,
} from '@/types/campaign/markets/marketTypes';
import type { PartQuality } from '@/types/campaign/quality/PartQuality';

import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';
import { NEW_UNIT_MAINTENANCE } from '@/types/campaign/quality/IUnitQuality';

import { deliveryDateFrom, transitUnitsFor } from '../acquisition/deliveryTime';
import { deliveriesHeld } from '../acquisition/heldDeliveries';
import { roll2d6 } from '../utils/campaignDice';

const DAY_MS = 86_400_000;

const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/**
 * The days a new offer takes to arrive: an availability of 2d6-2, then the
 * part transit time in the campaign's transit unit, counted on the calendar
 * from today. MekHQ e7adc2c6f AbstractUnitMarket.java:253-257,
 * Campaign.java:5641-5656. The dice are keyed by the offer.
 */
export function rollUnitTransitDays(
  campaign: ICampaign,
  offerId: string,
): number {
  const random = createKeyedRandom(campaign, `unit-transit:${offerId}`);
  const availability = roll2d6(random) - 2;
  const arrives = deliveryDateFrom(
    campaign.currentDate,
    transitUnitsFor(availability, random),
    campaign.options.acquisitionTransitUnit,
  );
  return Math.round(
    (arrives.getTime() - campaign.currentDate.getTime()) / DAY_MS,
  );
}

/**
 * The days from buying `offer` until the unit joins; 0 is at once. An employer
 * sells at once, and so does a campaign with instant delivery on, which a save
 * without the option has (MekHQ e7adc2c6f UnitMarketPane.java:558-559).
 */
export function unitDeliveryDays(
  {
    options,
  }: {
    readonly options: Pick<ICampaign['options'], 'instantUnitMarketDelivery'>;
  },
  offer: Pick<IUnitMarketOffer, 'marketType' | 'transitDays'>,
): number {
  return options.instantUnitMarketDelivery === false &&
    offer.marketType !== UnitMarketType.EMPLOYER
    ? (offer.transitDays ?? 0)
    : 0;
}

/** The day a unit bought today with `days` of transit arrives, YYYY-MM-DD. */
export function unitArrivalDay(today: Date, days: number): string {
  return dayOf(new Date(today.getTime() + days * DAY_MS));
}

/**
 * The deliveries whose day has come; none while the force travels and holds
 * its deliveries. A campaign that owes days has only come as far as the oldest
 * of them, whatever its clock says.
 */
export function dueUnitDeliveries(
  campaign: ICampaignWithCommand,
): readonly IUnitDelivery[] {
  const [owed] = campaign.owedDayWork ?? [];
  const reached = owed ? new Date(owed) : campaign.currentDate;
  if (deliveriesHeld(campaign, reached)) return [];
  const today = dayOf(reached);
  return (campaign.unitDeliveries ?? []).filter(
    ({ arrivesOn }) => arrivesOn <= today,
  );
}

/**
 * The campaign with a bought unit in `rootForce`, once, and new to maintenance in
 * the quality it was bought in.
 */
export function campaignWithEnrolledUnit(
  campaign: ICampaignWithCommand,
  rootForce: IForce,
  unitId: string,
  quality: IUnitDelivery['quality'],
): ICampaignWithCommand {
  const forces = new Map(campaign.forces);
  if (!rootForce.unitIds.includes(unitId))
    forces.set(rootForce.id, {
      ...rootForce,
      unitIds: [...rootForce.unitIds, unitId],
      updatedAt: new Date().toISOString(),
    });
  return {
    ...campaign,
    forces,
    unitMaintenance: {
      ...campaign.unitMaintenance,
      [unitId]: {
        ...NEW_UNIT_MAINTENANCE,
        quality: quality as PartQuality,
      },
    },
  };
}

/**
 * The campaign with a delivered unit enrolled and off the list of deliveries.
 * Undefined when the campaign has no root force.
 */
export function campaignWithDeliveredUnit(
  campaign: ICampaignWithCommand,
  { unitId, quality }: IUnitDelivery,
): ICampaignWithCommand | undefined {
  const rootForce = campaign.forces.get(campaign.rootForceId);
  if (!rootForce) return undefined;
  return {
    ...campaignWithEnrolledUnit(campaign, rootForce, unitId, quality),
    unitDeliveries: campaign.unitDeliveries?.filter(
      (one) => one.unitId !== unitId,
    ),
  };
}

/**
 * The campaign with every delivery due on its date taken in. The same object
 * when none is due.
 */
export function campaignWithArrivals(campaign: ICampaign): ICampaign {
  return dueUnitDeliveries(campaign).reduce<ICampaign>(
    (current, delivery) =>
      campaignWithDeliveredUnit(current, delivery) ?? current,
    campaign,
  );
}
