/**
 * The technology of a unit as lists show and filter it: Inner Sphere, Clan or
 * Mixed. `TechBase` has no Mixed member because a component has one side; a list
 * row keeps its chassis-independent side in `techBase` and says Mixed beside it.
 */
import { TechBase } from '@/types/enums/TechBase';

export const MIXED_TECH_LABEL = 'Mixed';

export type UnitTechLabel = TechBase | typeof MIXED_TECH_LABEL;

/** Every label, in the order the filters offer them. */
export const UNIT_TECH_LABELS: readonly UnitTechLabel[] = [
  TechBase.INNER_SPHERE,
  TechBase.CLAN,
  MIXED_TECH_LABEL,
];

/** The technology fields of a list row. */
export interface IUnitTechFields {
  readonly techBase: TechBase;
  /** Present when the design mixes both technologies. */
  readonly isMixedTech?: true;
}

/** Row fields of the technology text a unit file states. */
export function unitTechFields(rawTechBase: string): IUnitTechFields {
  const text = rawTechBase.toLowerCase();
  if (text.includes('mixed')) {
    return { techBase: TechBase.INNER_SPHERE, isMixedTech: true };
  }
  return {
    techBase: text.includes('clan') ? TechBase.CLAN : TechBase.INNER_SPHERE,
  };
}

export function unitTechLabel(unit: IUnitTechFields): UnitTechLabel {
  return unit.isMixedTech ? MIXED_TECH_LABEL : unit.techBase;
}
