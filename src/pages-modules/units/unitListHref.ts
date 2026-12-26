import { isUnitFamily } from '@/types/unit/UnitIndex';

/** The address of a family's list in the unit database, without a search. */
export const unitListHref = (family: unknown): string =>
  `/compendium/units${isUnitFamily(family) && family !== 'battlemechs' ? `?family=${family}` : ''}`;
