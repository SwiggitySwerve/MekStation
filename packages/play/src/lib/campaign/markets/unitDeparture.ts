/** Everything in the campaign that leaves with a unit, however it leaves. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { withUnitTaken } from '../salvage/salvageUnitAward';

function without<T>(
  record: Readonly<Record<string, T>> | undefined,
  unitId: string,
): Record<string, T> | undefined {
  if (!record) return undefined;
  const { [unitId]: _gone, ...rest } = record;
  return rest;
}

/**
 * The campaign with nothing of the unit left. The roster is not part of it. The
 * award of a salvaged unit is recorded as accepted, which an older save does not
 * have.
 */
export function campaignWithoutUnit(
  campaign: ICampaign,
  unitId: string,
): Partial<ICampaign> & Pick<ICampaign, 'forces'> {
  const now = new Date().toISOString();
  const salvageAllocations = withUnitTaken(campaign.salvageAllocations, unitId);
  return {
    forces: new Map(
      Array.from(campaign.forces, ([id, force]) => [
        id,
        force.unitIds.includes(unitId)
          ? {
              ...force,
              unitIds: force.unitIds.filter((one) => one !== unitId),
              updatedAt: now,
            }
          : force,
      ]),
    ),
    unitCombatStates: without(campaign.unitCombatStates, unitId) ?? {},
    unitMaxStates: without(campaign.unitMaxStates, unitId),
    unitMaintenance: without(campaign.unitMaintenance, unitId),
    ...(campaign.rentedBays && {
      rentedBays: {
        ...campaign.rentedBays,
        units: without(campaign.rentedBays.units, unitId) ?? {},
      },
    }),
    unitConfigurations: without(campaign.unitConfigurations, unitId),
    repairQueue: campaign.repairQueue?.filter(
      (ticket) => ticket.unitId !== unitId,
    ),
    ...(campaign.battleLossOffers && {
      battleLossOffers: campaign.battleLossOffers.filter(
        (offer) => offer.unitId !== unitId,
      ),
    }),
    ...(salvageAllocations && { salvageAllocations }),
  };
}
