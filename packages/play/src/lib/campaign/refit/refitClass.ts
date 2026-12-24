/** How the player reads a refit's class (MekHQ Refit.java getRefitClassName). */
import { RefitClass } from '@/types/campaign/Refit';

/** The kinds of change, smallest first; the biggest one is the refit's class. */
export const REFIT_CLASS_ORDER: readonly RefitClass[] = [
  RefitClass.Omni,
  RefitClass.A,
  RefitClass.B,
  RefitClass.C,
  RefitClass.D,
  RefitClass.E,
  RefitClass.F,
];

const LABELS: Readonly<Record<RefitClass, string>> = {
  [RefitClass.Omni]: 'Pod Swap',
  [RefitClass.A]: 'Class A Refit',
  [RefitClass.B]: 'Class B Refit',
  [RefitClass.C]: 'Class C Refit',
  [RefitClass.D]: 'Class D Refit',
  [RefitClass.E]: 'Class E Refit',
  [RefitClass.F]: 'Class F Refit',
  [RefitClass.EquipmentSwap]: 'Equipment Swap',
  [RefitClass.VariantUpgrade]: 'Variant Upgrade',
  [RefitClass.ChassisConversion]: 'Chassis Conversion',
};

export function refitClassLabel(refitClass: RefitClass): string {
  return LABELS[refitClass];
}

/** What the class means: MekHQ calls A and B field, C and D maintenance, E and F factory. */
const MEANINGS: Partial<Readonly<Record<RefitClass, string>>> = {
  [RefitClass.Omni]: 'pods only, the quickest work',
  [RefitClass.A]: 'field work',
  [RefitClass.B]: 'field work',
  [RefitClass.C]: 'maintenance work',
  [RefitClass.D]: 'maintenance work',
  [RefitClass.E]: 'factory work',
  [RefitClass.F]: 'factory work, the biggest kind',
};

/**
 * Work beyond Class B without a refit kit costs the unit a quality level when
 * it is done (Refit.java:1670-1679). Our refits never use a kit; the classes of
 * older saves are none of these.
 */
export const refitCostsQuality = (refitClass: RefitClass): boolean =>
  REFIT_CLASS_ORDER.indexOf(refitClass) >
  REFIT_CLASS_ORDER.indexOf(RefitClass.B);

export function refitClassMeaning(refitClass: RefitClass): string | undefined {
  return MEANINGS[refitClass];
}
