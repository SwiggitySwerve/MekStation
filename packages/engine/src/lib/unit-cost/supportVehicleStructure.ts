/**
 * The structure weight a support vehicle's chassis is priced on: MegaMek
 * 48fcb2f64 common/verifier/SupportVeeStructure.java:123-128 rounds it DOWN to
 * the half ton (the kilogram under 5 t), where construction rounds it up.
 */
import type { SupportVehicleMotionKind } from '@/utils/construction/vehicle/engine';

import { isSmallSupportVehicle } from '@/utils/construction/vehicle/supportSize';
import { unroundedSupportStructureWeight } from '@/utils/construction/vehicle/supportWeight';

export function supportStructureTons(
  tonnage: number,
  motionType: SupportVehicleMotionKind,
  structuralTechRating: number | undefined,
  /** The chassis modifications mounted. */
  mounts: readonly { readonly key: string }[],
): number {
  // Rail and maglev have no base chassis value (SupportTank.java:281-326).
  if (motionType === 'Rail' || motionType === 'Maglev') return 0;
  // Rounded down with no tolerance, as MegaMek does: a product a hair under a
  // half ton loses it (0.15 x 1.5 x 60 makes 13 t).
  const weight = unroundedSupportStructureWeight({
    tonnage,
    motionType,
    structuralTechRating,
    equipment: mounts.map(({ key }) => ({ equipmentId: key })),
  });
  const perTon = isSmallSupportVehicle(tonnage) ? 1_000 : 2;
  return Math.floor(weight * perTon) / perTon;
}
