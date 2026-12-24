import type { RulesLevel } from '@/types/enums/RulesLevel';
import type { TechBase } from '@/types/enums/TechBase';
import type { WeightClass } from '@/types/enums/WeightClass';
import type { UnitTechLabel } from '@/utils/unit/unitTechLabel';

export interface UnitEntry {
  id: string;
  chassis: string;
  variant: string;
  tonnage: number;
  techBase: TechBase;
  isMixedTech?: true;
  era: string;
  rulesLevel: RulesLevel;
  unitType: string;
  weightClass: WeightClass;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
}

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
