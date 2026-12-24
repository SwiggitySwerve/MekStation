/**
 * Core validation-year, margin, sentinel, and Omni tech-date policy owner.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - TestEntity.java:90,291-293,301-314,1251,1473-1486,1612-1622
 * - TestXMLOption.java:85-86,202-205
 * - Entity.java:351,1774-1818,1872-1882,17365-17370,17917-17926
 * - ITechnology.java:53
 * - TechAdvancement.java:95,334-344,720-733
 */

/** Default verifier intro-year grace margin (`TestXMLOption.java:85-86,202-205`; `TestEntity.java:291-293,1473`). */
export const INTRO_YEAR_MARGIN = 5;

/** Default unset `TestEntity.gameYear` sentinel (`TestEntity.java:90,301-314`). */
export const DEFAULT_VALIDATION_YEAR_SENTINEL = -1;

/** Missing tech-advancement date sentinel (`ITechnology.java:53`). */
export const DATE_NONE = -1;

// Entity.java:1774-1818; TechAdvancement.java:95,334-344,720-733.
// Approximate prototype dates shift earlier by APPROXIMATE_MARGIN (5) before
// TestEntity applies getIntroYearMargin():
// - TA_OMNI IS: common 3052 (exact) -> 3052
// - TA_OMNI Clan: prototype 2854 (approximate) -> 2849
// - TA_OMNI_VEHICLE IS: prototype 3008 (approximate) -> 3003
// - TA_OMNI_VEHICLE Clan: prototype 2854 (approximate) -> 2849
const OMNI_INTRO_YEAR_IS = 3052;
const OMNI_INTRO_YEAR_IS_VEHICLE = 3003;
const OMNI_INTRO_YEAR_CLAN = 2849;

/**
 * Options separating component validation year (`TestEntity.gameYear`) from
 * campaign availability (`VAL-UNIV-011`).
 */
export interface IValidationYearOptions {
  /**
   * MegaMek `TestEntity.gameYear` (`TestEntity.java:90,301-314,1613`).
   * Takes precedence over `campaignYear` whenever defined, including when set
   * to a non-positive sentinel (`<= 0`) to force unit-year validation.
   */
  readonly validationYear?: number;
  /**
   * Legacy campaign date fallback used only when `validationYear` is omitted.
   */
  readonly campaignYear?: number;
}

/** True iff `year` is a positive finite explicit year (`TestEntity.java:1613`: `gameYear > 0`). */
export function isExplicitValidationYear(
  year: number | null | undefined,
): year is number {
  return typeof year === 'number' && Number.isFinite(year) && year > 0;
}

/**
 * The MTF loader retains the original era as native metadata. Saved library
 * designs carry the same fact at the top level (MtfFile.java:335-341,
 * MegaMek 48fcb2f64). Only a positive year is meaningful here.
 */
export function resolveMechOriginalBuildYear(
  serialized: object,
): number | undefined {
  const source = 'mtfSource' in serialized ? serialized.mtfSource : undefined;
  if (
    source &&
    typeof source === 'object' &&
    !Array.isArray(source) &&
    'originalBuildYear' in source
  ) {
    const year = source.originalBuildYear;
    if (typeof year === 'number' && isExplicitValidationYear(year)) return year;
  }
  const direct =
    'originalBuildYear' in serialized
      ? serialized.originalBuildYear
      : undefined;
  return typeof direct === 'number' && isExplicitValidationYear(direct)
    ? direct
    : undefined;
}

/**
 * True iff the unit has a distinct positive original build year
 * (`Entity.java:351,17924-17926`: `(originalBuildYear > 0) && (originalBuildYear != year)`).
 */
export function hasOriginalBuildYear(
  unitYear: number,
  originalBuildYear?: number,
): originalBuildYear is number {
  return (
    isExplicitValidationYear(originalBuildYear) &&
    originalBuildYear !== unitYear
  );
}

/**
 * Selects the effective positive validation-year override from options.
 * When `validationYear` is explicitly provided (even as sentinel `<= 0`),
 * `campaignYear` is never consulted as a fallback.
 */
export function selectEffectiveValidationYear(
  options?: IValidationYearOptions,
): number | undefined {
  if (!options) return undefined;
  if (options.validationYear !== undefined) {
    return isExplicitValidationYear(options.validationYear)
      ? options.validationYear
      : undefined;
  }
  return isExplicitValidationYear(options.campaignYear)
    ? options.campaignYear
    : undefined;
}

/**
 * Resolves the year(s) that may satisfy component introduction dates.
 *
 * Pinned `TestEntity.getIntroYearValidationYears` (`TestEntity.java:1612-1618`)
 * with `Entity.getTechLevelYear` (`Entity.java:17365-17370`) and
 * `Entity.hasOriginalBuildYear` (`Entity.java:17924-17926`).
 */
export function resolveValidationYears(
  unitYear: number,
  originalBuildYear?: number,
  validationYear?: number,
): readonly number[] {
  const baseYear = isExplicitValidationYear(validationYear)
    ? validationYear
    : unitYear;
  if (
    hasOriginalBuildYear(unitYear, originalBuildYear) &&
    originalBuildYear !== baseYear
  ) {
    return [baseYear, originalBuildYear];
  }
  return [baseYear];
}

/**
 * Checks whether `introDate` is introduced within `margin` years of any
 * resolved validation year (`TestEntity.java:1620-1622`; `margin = 0` at `:1251`,
 * `margin = INTRO_YEAR_MARGIN` at `:1473-1474`).
 * `DATE_NONE` (`-1`, `ITechnology.java:53`) is never flagged.
 */
export function isIntroducedByValidationYear(
  introDate: number,
  years: readonly number[],
  margin: number = INTRO_YEAR_MARGIN,
): boolean {
  if (introDate === DATE_NONE) return true;
  return years.some((year) => introDate <= year + margin);
}

/**
 * Pinned Omni technology effective introduction year
 * (`TestEntity.java:1477-1479`; `Entity.java:1774-1818,1876-1882`).
 */
export function getOmniIntroductionYear(source: {
  readonly clan: boolean;
  readonly mixed: boolean;
  readonly isTank?: boolean;
}): number {
  if (source.clan || source.mixed) {
    return OMNI_INTRO_YEAR_CLAN;
  }
  return source.isTank ? OMNI_INTRO_YEAR_IS_VEHICLE : OMNI_INTRO_YEAR_IS;
}

/**
 * Omni technology introduction-year check (`TestEntity.java:1477-1486`).
 */
export function omniIntroductionErrors(source: {
  readonly isOmni: boolean;
  readonly years: readonly number[];
  readonly clan: boolean;
  readonly mixed: boolean;
  readonly isTank?: boolean;
  readonly margin?: number;
}): string[] {
  if (!source.isOmni) return [];
  const introDate = getOmniIntroductionYear(source);
  if (isIntroducedByValidationYear(introDate, source.years, source.margin)) {
    return [];
  }
  return [`Omni technology has intro date of ${introDate}`];
}
