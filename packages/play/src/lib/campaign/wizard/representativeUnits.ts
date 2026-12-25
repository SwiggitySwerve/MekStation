import { WeightClass } from '@/types/enums/WeightClass';

/**
 * One stock design per weight class for the campaign wizard and solo desk.
 * Tonnage, movement and year are the canonical design's own facts (pinned against
 * the catalog by representativeUnits.dataTest.test.ts), so the wizard shows
 * and enrolls exactly what server enrollment resolves for `unitRef`.
 */
export interface IWizardRepresentativeUnit {
  readonly weightClass: WeightClass;
  readonly unitRef: string;
  readonly unitName: string;
  readonly tonnage: number;
  readonly walkMP: number;
  readonly jumpMP: number;
  /** The year the design is first built. */
  readonly year: number;
}

export const WIZARD_REPRESENTATIVE_UNITS: readonly IWizardRepresentativeUnit[] =
  Object.freeze([
    {
      weightClass: WeightClass.LIGHT,
      unitRef: 'locust-lct-1v',
      unitName: 'Locust LCT-1V',
      tonnage: 20,
      walkMP: 8,
      jumpMP: 0,
      year: 2499,
    },
    {
      weightClass: WeightClass.MEDIUM,
      unitRef: 'hunchback-hbk-4g',
      unitName: 'Hunchback HBK-4G',
      tonnage: 50,
      walkMP: 4,
      jumpMP: 0,
      year: 2572,
    },
    {
      weightClass: WeightClass.HEAVY,
      unitRef: 'marauder-mad-3r',
      unitName: 'Marauder MAD-3R',
      tonnage: 75,
      walkMP: 4,
      jumpMP: 0,
      year: 2819,
    },
    {
      weightClass: WeightClass.ASSAULT,
      unitRef: 'atlas-as7-d',
      unitName: 'Atlas AS7-D',
      tonnage: 100,
      walkMP: 3,
      jumpMP: 0,
      year: 2755,
    },
  ]);

/** The stock design recorded under exactly this unit reference, if any. */
export function representativeUnitByRef(
  unitRef: string | undefined,
): IWizardRepresentativeUnit | undefined {
  if (unitRef === undefined) return undefined;
  return WIZARD_REPRESENTATIVE_UNITS.find((unit) => unit.unitRef === unitRef);
}
