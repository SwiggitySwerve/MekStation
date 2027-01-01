/**
 * Where the campaign's units are worked on, after MekHQ e7adc2c6f
 * ContractRepairLocation.java:55-101 and Unit.java:1577-1586. The type of
 * contract decides it, and of several active contracts the best site counts.
 * A unit in a rented bay (`facilities/repairBays.ts`) has that better site.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ContractGroup } from '@/types/campaign/contracts/contractTypes';

import { CONTRACT_TYPE_DEFINITIONS } from '@/types/campaign/contracts/contractTypes';

import type { IMaintenanceModifier } from './maintenanceCheck';

import { selectActiveContracts } from '../campaignCommandSelectors';
import { rentedBay } from '../facilities/repairBays';

const BASIC: IMaintenanceModifier = { name: 'Basic facility', modifier: 0 };

const SITES: Partial<Readonly<Record<ContractGroup, IMaintenanceModifier>>> = {
  guerrilla: { name: 'Improvised repair site', modifier: 2 },
  raid: { name: 'Field workshop', modifier: 1 },
};

/** The site of a unit, and what it adds to maintenance and refit rolls. */
export function repairSite(
  campaign: ICampaign,
  unitId: string,
): IMaintenanceModifier {
  const bay = rentedBay(campaign, unitId);
  if (bay) return { name: bay.label, modifier: bay.modifier };
  const sites = selectActiveContracts(campaign).map(
    ({ atbContractType: type }) =>
      (type && SITES[CONTRACT_TYPE_DEFINITIONS[type].group]) ?? BASIC,
  );
  return sites.length === 0
    ? BASIC
    : sites.reduce((best, site) =>
        site.modifier < best.modifier ? site : best,
      );
}

/**
 * Whether work at this site is done in the open: an improvised or field site,
 * the ones that add to the roll (PlanetaryWorkConditions.java:210).
 */
export function isInTheOpen({ modifier }: IMaintenanceModifier): boolean {
  return modifier > 0;
}
