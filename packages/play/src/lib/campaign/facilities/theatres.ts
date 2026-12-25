/** How many patients the company's MASH theatres have beds for. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { rentedCapacity } from './rentals';
import { onContractPlanetside, workingFacilities } from './supportUnits';

/** `CampaignOption.java:444-445`. */
const BEDS_PER_THEATRE = 25;

/**
 * The most patients doctors can treat at once: the beds of the company's own
 * theatres and the rented ones, on contract and planetside only. Undefined
 * when nothing limits them (`AbstractForce.java:606-622`,
 * `OptimizeInfirmaryAssignments.java:131-151`, e7adc2c).
 */
export function theatreBeds(
  campaign: ICampaign,
  company: Parameters<typeof workingFacilities>[1],
): number | undefined {
  const { useMASHTheatres, mashTheatreCapacity } = campaign.options;
  if (!useMASHTheatres || !onContractPlanetside(campaign)) return undefined;
  return (
    workingFacilities(campaign, company, 'mashTheatres') *
      (mashTheatreCapacity ?? BEDS_PER_THEATRE) +
    rentedCapacity(campaign, 'hospitalBeds')
  );
}
