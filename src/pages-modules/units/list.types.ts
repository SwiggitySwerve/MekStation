import type { WeightClass } from '@/types/enums/WeightClass';
import type { ICustomUnitIndexEntry } from '@/types/persistence/UnitPersistence';
import type { UnitTechLabel } from '@/utils/unit/unitTechLabel';

/** A saved design as the list API sends it; its era is read as plain text. */
export type UnitEntry = Omit<ICustomUnitIndexEntry, 'era'> & { era: string };

export interface FilterState {
  search: string;
  unitType: string;
  techBase: UnitTechLabel | '';
  /** A rules-level tag ("STANDARD") or '' for all levels. */
  rulesLevel: string;
  weightClass: WeightClass | '';
}

/** Which saved designs are ticked, and how a view changes that. */
export interface UnitSelection {
  readonly selectedIds: ReadonlySet<string>;
  readonly onChange: (next: ReadonlySet<string>) => void;
}
