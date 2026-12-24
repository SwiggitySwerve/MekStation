/**
 * The structure weight a support vehicle's chassis is priced on: MegaMek
 * 48fcb2f64 common/verifier/SupportVeeStructure.java:123-128 rounds it DOWN to
 * the half ton (the kilogram under 5 t), where construction rounds it up.
 */
import type { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { isSmallSupportVehicle } from '@/utils/construction/vehicle/supportSize';
import { computeSupportStructureWeight } from '@/utils/construction/vehicle/supportWeight';

/**
 * The construction rule only gives the rounded-up weight. Each VSTOL entry
 * doubles the weight it rounds, so 30 of them make the rounding step small
 * enough to vanish; dividing back gives the unrounded weight.
 */
const SCALE = Array.from({ length: 30 }, () => ({ equipmentId: 'vstol' }));

/** A table value without the noise of the division above. */
const tidy = (value: number): number => Math.round(value * 1e6) / 1e6;

export function supportStructureTons(
  tonnage: number,
  motionType: GroundMotionType,
  structuralTechRating: number | undefined,
  /** The chassis modifications mounted, in MegaMek's order. */
  mounts: readonly { readonly key: string }[],
): number {
  // Rail and maglev have no base chassis value (SupportTank.java:281-326).
  if (motionType === 'Rail' || motionType === 'Maglev') return 0;
  const exact = (
    rating: number | undefined,
    mods: readonly { equipmentId: string }[],
  ): number =>
    computeSupportStructureWeight({
      tonnage,
      motionType,
      structuralTechRating: rating,
      equipment: [...mods, ...SCALE],
    }) /
    2 ** SCALE.length;
  // Tech rating D multiplies by 1.
  const plain = exact(3, []);
  const modsFactor = mounts.reduce(
    (all, { key }) => all * tidy(exact(3, [{ equipmentId: key }]) / plain),
    1,
  );
  // MegaMek multiplies in this order and rounds down with no tolerance, so a
  // product a hair under a half ton loses it: 0.15 x 1.5 x 60 makes 13 t.
  const weight =
    tidy(plain / tonnage) *
    tidy(exact(structuralTechRating, []) / plain) *
    modsFactor *
    tonnage;
  const perTon = isSmallSupportVehicle(tonnage) ? 1_000 : 2;
  return Math.floor(weight * perTon) / perTon;
}
