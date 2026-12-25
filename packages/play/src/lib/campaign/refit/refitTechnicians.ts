/**
 * Who works on which refit. A new order gets the most skilled technician on
 * duty who has no refit yet, as maintenance hands out its checks. MekHQ has the
 * player pick one (Refit.java:2972); this game has no such choice for any work.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRefitOrder } from '@/types/campaign/Refit';

import { techniciansBySkill } from '../maintenance/technicians';
import { isActiveRefitOrder } from './refitPipeline';

/** The best technician on duty whom no running refit has, if there is one. */
export function freeRefitTechnician(
  orders: readonly IRefitOrder[],
  roster: readonly ICampaignRosterEntry[],
): ICampaignRosterEntry | undefined {
  const recorded = orders.filter(
    ({ technicianId }) => technicianId !== undefined,
  );
  const taken = new Set(refitTechnicians(recorded, roster).values());
  return techniciansBySkill(roster).find((entry) => !taken.has(entry));
}

/**
 * The technician of each running refit, by order id. One who is not on duty is
 * replaced by the best one free, in the order the refits were placed; a refit
 * for which nobody is left has none, and the workshop does it. An order from
 * before technicians were recorded has the best one on duty, also when they
 * have a refit of their own, and keeps nobody from another refit.
 */
export function refitTechnicians(
  orders: readonly IRefitOrder[],
  roster: readonly ICampaignRosterEntry[],
): ReadonlyMap<string, ICampaignRosterEntry> {
  const onDuty = techniciansBySkill(roster);
  const running = orders.filter(isActiveRefitOrder);
  const found = new Map<string, ICampaignRosterEntry>();
  const taken = new Set<ICampaignRosterEntry>();
  const recorded = running.filter(
    ({ technicianId }) => technicianId !== undefined,
  );
  for (const { id, technicianId } of recorded) {
    const own = onDuty.find(({ pilotId }) => pilotId === technicianId);
    if (!own) continue;
    found.set(id, own);
    taken.add(own);
  }
  for (const { id } of recorded) {
    if (found.has(id)) continue;
    const next = onDuty.find((entry) => !taken.has(entry));
    if (!next) break;
    found.set(id, next);
    taken.add(next);
  }
  const [best] = onDuty;
  if (best)
    for (const { id, technicianId } of running)
      if (technicianId === undefined) found.set(id, best);
  return found;
}
