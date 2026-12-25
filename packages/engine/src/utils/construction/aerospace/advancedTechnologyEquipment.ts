/**
 * MegaMek's technology facts of the items a small craft, DropShip or capital
 * ship mounts, from the one table of them (partTechnology.ts). The catalog's
 * own `rulesLevel` and years are not used: they differ from MegaMek's.
 */
import type { SimpleRulesOrdinal } from '../unitTechnology';
import type {
  AdvancedAerospaceEquipmentTechResolver,
  AdvancedAerospaceTechBase,
  IAdvancedAerospaceEquipmentTechFact,
} from './advancedTechnology.types';

import { getAmmunitionEntry, getEquipmentEntry } from '../equipmentBV';
import { isAmmunitionEquipmentId } from '../equipmentBV/catalogLoader';
import { techRouteId } from '../equipmentBVCatalogData';
import {
  ammunitionTechnology,
  partTechnology,
  type PartTechnology,
} from '../partTechnology';
import { DATE_NONE } from '../validationYear';

const TECH_BASES: Readonly<Record<string, AdvancedAerospaceTechBase>> = {
  I: 'IS',
  C: 'CLAN',
  A: 'ALL',
};

/** The first year of one side; a recovery can come before the common year
 * (TechAdvancement.java:706-715 at 48fcb2f64). */
function introduction(first: number, reintroduced: number): number {
  if (first && reintroduced) return Math.min(first, reintroduced);
  return first || reintroduced || DATE_NONE;
}

/** The facts TestEntity asks of a row (ITechnology.java:185-216). Its lowest
 * level counts the years of both sides together, so it is the same for each. */
export function equipmentTechFact(
  name: string,
  isAmmo: boolean,
  row: PartTechnology,
): IAdvancedAerospaceEquipmentTechFact {
  const [base, , level, prototype, production, common, ...clan] = row;
  const [clanPrototype, clanProduction, clanCommon, , ...recovered] = clan;
  const [reintroduced, , clanReintroduced] = recovered;
  let lowest: SimpleRulesOrdinal = 4;
  if (common || clanCommon) lowest = level === 0 ? 0 : 1;
  else if (production || clanProduction) lowest = 2;
  else if (prototype || clanPrototype) lowest = 3;
  return {
    name,
    isAmmo,
    techBase: TECH_BASES[base] ?? 'ALL',
    introIS: introduction(prototype || production || common, reintroduced),
    introClan: introduction(
      clanPrototype || clanProduction || clanCommon,
      clanReintroduced,
    ),
    minRulesLevelIS: lowest,
    minRulesLevelClan: lowest,
    minRulesLevelAny: lowest,
  };
}

/** Whether a file names the item of the other side than the row's. The catalog
 * keeps one record for some pairs, such as Artemis IV (ISArtemisIV and
 * CLArtemisIV), with the facts of one of them. */
function namesOtherSide(token: string, [base]: PartTechnology): boolean {
  const side = /^(?:(CL)|(IS))(?=[A-Z])|^(?:(Clan)|(IS)) /.exec(token);
  if (!side) return false;
  return base === (side[1] || side[3] ? 'I' : 'C');
}

/** An item the catalog or the table does not have stays without facts, which
 * never makes a design invalid. */
export const resolveAdvancedAerospaceEquipmentTech: AdvancedAerospaceEquipmentTechResolver =
  ({ lookupToken, isAmmoTokenHint, unitTech }) => {
    for (const token of [
      techRouteId(lookupToken, unitTech.fallbackPrefix === 'Clan '),
      lookupToken,
      unitTech.fallbackPrefix + lookupToken,
    ]) {
      if (!token) continue;
      const isAmmo = isAmmoTokenHint || isAmmunitionEquipmentId(token);
      const entry = isAmmo
        ? getAmmunitionEntry(token)
        : getEquipmentEntry(token);
      const row =
        entry &&
        (isAmmo ? ammunitionTechnology(entry.id) : partTechnology(entry.id));
      if (row && !namesOtherSide(token, row))
        return {
          status: 'resolved',
          fact: equipmentTechFact(entry.name, isAmmo, row),
        };
    }
    return { status: 'unavailable' };
  };
