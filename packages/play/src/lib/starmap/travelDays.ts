/** How long the company's journeys take. */
import type { ICampaign } from '@/types/campaign/Campaign';

import type { IRechargeStop } from './jumpGraph';

import { starMap } from './starMap';
import { companyRoute } from './systemAccess';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole days the journey along `route` takes: from the start's planet out to
 * its jump point, the waits at the stops between start and end, and from the
 * end's jump point in, rounded up once (MekHQ e7adc2c6f
 * JumpPath.java:143-161,204-218,272-277; LocationUtils.java:227). A company
 * still on its way in to the start has that much less of the way out to fly
 * (JumpPath.java:143-149); one that has yet to reach the start's jump point
 * waits until then.
 */
export function tripDays(
  campaign: ICampaign,
  route: readonly IRechargeStop[],
): number {
  const toPoint = (stop: IRechargeStop | undefined): number => {
    const days = starMap().daysToJumpPoint(stop?.systemId ?? '') ?? 0;
    // A retired world of an endless class O star counts as none.
    return Number.isFinite(days) ? days : 0;
  };
  const waits = route
    .slice(1, -1)
    .reduce((sum, stop) => sum + stop.rechargeHours / 24, 0);
  const { arrivesOn, currentDate } = campaign;
  const inbound = arrivesOn
    ? Math.max(0, Date.parse(arrivesOn) - currentDate.getTime()) / DAY_MS
    : 0;
  const out = Math.abs(toPoint(route[0]) - inbound);
  return Math.ceil(out + waits + toPoint(route.at(-1)));
}

/**
 * Days a travel order to the system takes; undefined when there is no way or
 * no trip. Needs the star map (loadStarMap).
 */
export function travelDaysTo(
  campaign: ICampaign,
  systemId: string,
): number | undefined {
  const { route } = companyRoute(campaign, systemId);
  return route && route.length > 1 ? tripDays(campaign, route) : undefined;
}
