import { isPositiveTonnage } from '@/utils/validation/unitTonnage';

import supportSizeClass from './supportSizeClass.json';

/**
 * The one owner of the support-vehicle size class (3.2-vd 4a-1 found-and-fixed:
 * the support handler and the crew rule read it too). MegaMek 48fcb2f64
 * EntityWeightClass.java: small is under 5 t (LESS_THAN_5, :76) and the medium
 * ceiling is per movement mode (:79-99), selected in getWeightClass(double,
 * Entity) for SupportTank / SupportVTOL (:333-391).
 */
export function isSmallSupportVehicle(tonnage: number): boolean {
  return (
    isPositiveTonnage(tonnage) && tonnage < supportSizeClass.smallBelowTons
  );
}
