/**
 * Where the campaign's units are worked on, after MekHQ e7adc2c6f
 * ContractRepairLocation.java:55-101 and Unit.java:1577-1586. The type of
 * contract decides it, and of several active contracts the best site counts.
 * MekHQ keeps the site on each unit and lets the player rent a better one;
 * a campaign here does neither, so every unit is at the same site.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ContractGroup } from '@/types/campaign/contracts/contractTypes';

import { CONTRACT_TYPE_DEFINITIONS } from '@/types/campaign/contracts/contractTypes';

import type { IMaintenanceModifier } from './maintenanceCheck';

import { selectActiveContracts } from '../campaignCommandSelectors';

const BASIC: IMaintenanceModifier = { name: 'Basic facility', modifier: 0 };

const SITES: Partial<Readonly<Record<ContractGroup, IMaintenanceModifier>>> = {
  guerrilla: { name: 'Improvised repair site', modifier: 2 },
  raid: { name: 'Field workshop', modifier: 1 },
};

/** The site of the units, and what it adds to maintenance and refit rolls. */
export function repairSite(campaign: ICampaign): IMaintenanceModifier {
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
