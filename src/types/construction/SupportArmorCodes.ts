/**
 * MegaMek 48fcb2f64 EquipmentType.java:128-136, ArmorType.java:92-94
 * and BLKFile.java:487-525. A material code is separate from the rating
 * stored on a location. In particular, an absent source rating is not BAR 5.
 */
export const JAVA_SV_BAR_MIN_CODE = 43;
export const JAVA_SV_BAR_MAX_CODE = 51;
const MIN_BAR = 2;
const BAR_CODE_OFFSET = JAVA_SV_BAR_MIN_CODE - MIN_BAR;

export function isSupportBarArmorCode(code: number): boolean {
  return (
    Number.isInteger(code) &&
    code >= JAVA_SV_BAR_MIN_CODE &&
    code <= JAVA_SV_BAR_MAX_CODE
  );
}

/** Convert a previously validated rating to its material code. */
export function barArmorTypeCode(rating: number): number {
  return rating + BAR_CODE_OFFSET;
}

export function isSupportBarRating(rating: unknown): rating is number {
  return (
    typeof rating === 'number' &&
    Number.isInteger(rating) &&
    rating >= MIN_BAR &&
    rating <= JAVA_SV_BAR_MAX_CODE - BAR_CODE_OFFSET
  );
}

export function barRatingFromArmorCode(code: number): number | undefined {
  return isSupportBarArmorCode(code) ? code - BAR_CODE_OFFSET : undefined;
}

/**
 * Uniform BAR material for construction. Older editors stored only the
 * protection rating. An explicit material always takes precedence, and an
 * invalid explicit value must never silently select a different material.
 * MegaMek 48fcb2f64 BLKFile.java:484-532, TestSupportVehicle.java:630-639.
 */
export function resolveBarMaterialRating(facts: {
  readonly barMaterialRating?: number;
  readonly barRating?: number | null;
}): number | undefined {
  const rating =
    facts.barMaterialRating === undefined
      ? facts.barRating
      : facts.barMaterialRating;
  return isSupportBarRating(rating) ? rating : undefined;
}

/** An explicit choice wins. Older fixed-wing editors stored BAR as Standard
 * with a protection rating and no material flag. */
export function usesFixedWingBarArmor(
  facts: {
    readonly usesBarArmor?: boolean;
    readonly barMaterialRating?: number;
    readonly barRating?: number;
  },
  isStandard: boolean,
): boolean {
  return (
    facts.usesBarArmor ??
    (facts.barMaterialRating !== undefined ||
      (isStandard && facts.barRating !== undefined))
  );
}

/** Keep legacy saved armor byte-compatible when a single rating describes both facts. */
export function distinctBarMaterial(
  material: number | undefined,
  protection: number | null | undefined,
): { readonly barMaterialRating?: number } {
  return material !== undefined && material !== protection
    ? { barMaterialRating: material }
    : {};
}
