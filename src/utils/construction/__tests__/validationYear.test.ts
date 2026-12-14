/**
 * Tests for core validation-year policy helpers.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - TestEntity.java:90,291-293,301-314,1251,1473-1486,1612-1622
 * - TestXMLOption.java:85-86,202-205
 * - Entity.java:351,1774-1818,1872-1882,17365-17370,17917-17926
 * - ITechnology.java:53
 * - TechAdvancement.java:95,334-344,720-733
 */
import {
  DATE_NONE,
  DEFAULT_VALIDATION_YEAR_SENTINEL,
  getOmniIntroductionYear,
  hasOriginalBuildYear,
  INTRO_YEAR_MARGIN,
  isExplicitValidationYear,
  isIntroducedByValidationYear,
  omniIntroductionErrors,
  resolveValidationYears,
  selectEffectiveValidationYear,
} from '../validationYear';

describe('validationYear core constants and sentinels', () => {
  it('matches pinned MegaMek default margin and sentinels', () => {
    expect(INTRO_YEAR_MARGIN).toBe(5);
    expect(DEFAULT_VALIDATION_YEAR_SENTINEL).toBe(-1);
    expect(DATE_NONE).toBe(-1);
  });

  it.each([
    [3050, true],
    [1, true],
    [0, false],
    [-1, false],
    [-3050, false],
    [undefined, false],
    [Number.NaN, false],
    [Number.POSITIVE_INFINITY, false],
    [Number.NEGATIVE_INFINITY, false],
  ])('isExplicitValidationYear(%s) === %s', (input, expected) => {
    expect(isExplicitValidationYear(input)).toBe(expected);
  });

  it.each([
    [3052, 3060, true],
    [3052, 2900, true],
    [3052, 3052, false],
    [3052, 0, false],
    [3052, -1, false],
    [3052, undefined, false],
    [3052, Number.NaN, false],
  ])(
    'hasOriginalBuildYear(%i, %s) === %s',
    (unitYear, originalBuildYear, expected) => {
      expect(hasOriginalBuildYear(unitYear, originalBuildYear)).toBe(expected);
    },
  );
});

describe('selectEffectiveValidationYear (validationYear vs campaignYear)', () => {
  it('prefers explicit positive validationYear over campaignYear', () => {
    expect(
      selectEffectiveValidationYear({
        validationYear: 3060,
        campaignYear: 3025,
      }),
    ).toBe(3060);
  });

  it('honors explicit sentinel validationYear <= 0 without falling back to campaignYear', () => {
    expect(
      selectEffectiveValidationYear({
        validationYear: -1,
        campaignYear: 3025,
      }),
    ).toBeUndefined();
    expect(
      selectEffectiveValidationYear({
        validationYear: 0,
        campaignYear: 3025,
      }),
    ).toBeUndefined();
  });

  it('falls back to positive campaignYear only when validationYear is omitted', () => {
    expect(selectEffectiveValidationYear({ campaignYear: 3025 })).toBe(3025);
    expect(selectEffectiveValidationYear({ campaignYear: -1 })).toBeUndefined();
    expect(selectEffectiveValidationYear({ campaignYear: 0 })).toBeUndefined();
    expect(selectEffectiveValidationYear({})).toBeUndefined();
    expect(selectEffectiveValidationYear(undefined)).toBeUndefined();
  });
});

describe('resolveValidationYears', () => {
  it.each([
    [3052, undefined, undefined, [3052]],
    [3052, undefined, -1, [3052]],
    [3052, undefined, 0, [3052]],
    [3052, undefined, -500, [3052]],
    [3052, undefined, Number.NaN, [3052]],
    [3052, undefined, 3060, [3060]],
    [3052, undefined, 3040, [3040]],
    [3052, 3060, undefined, [3052, 3060]],
    [3052, 3060, -1, [3052, 3060]],
    [3052, 3060, 0, [3052, 3060]],
    [3052, 3060, 3040, [3040, 3060]],
    [3052, 3060, 3060, [3060]],
    [3052, 3052, undefined, [3052]],
    // Entity.hasOriginalBuildYear() compares against entity.year, not baseYear (Entity.java:17925).
    [3052, 3052, 3040, [3040]],
    [3052, -1, undefined, [3052]],
    [3052, 0, undefined, [3052]],
    [3052, -1, 3040, [3040]],
  ] as const)(
    'resolveValidationYears(%i, %s, %s) -> %j',
    (unitYear, originalBuildYear, validationYear, expected) => {
      expect(
        resolveValidationYears(unitYear, originalBuildYear, validationYear),
      ).toEqual(expected);
    },
  );
});

describe('isIntroducedByValidationYear', () => {
  it('enforces the default 5-year margin boundary', () => {
    expect(isIntroducedByValidationYear(3055, [3050])).toBe(true);
    expect(isIntroducedByValidationYear(3056, [3050])).toBe(false);
  });

  it('supports explicit margin = 0 (TestEntity.hasIllegalTechLevels:1251)', () => {
    expect(isIntroducedByValidationYear(3052, [3052], 0)).toBe(true);
    expect(isIntroducedByValidationYear(3052, [3051], 0)).toBe(false);
  });

  it('passes when any resolved validation year satisfies introDate <= year + margin', () => {
    expect(isIntroducedByValidationYear(3063, [3052, 3060])).toBe(true);
    expect(isIntroducedByValidationYear(3065, [3052, 3060])).toBe(true);
    expect(isIntroducedByValidationYear(3066, [3052, 3060])).toBe(false);
  });

  it('never flags DATE_NONE (-1) even with margin = 0 or empty years', () => {
    expect(isIntroducedByValidationYear(DATE_NONE, [1950], 0)).toBe(true);
    expect(isIntroducedByValidationYear(DATE_NONE, [], 0)).toBe(true);
  });

  it('returns false when years is empty for a positive introDate', () => {
    expect(isIntroducedByValidationYear(3050, [])).toBe(false);
  });
});

describe('Omni technology introduction dates (Entity.java:1774-1818,1876-1882)', () => {
  it('returns pinned MegaMek TA_OMNI and TA_OMNI_VEHICLE effective dates', () => {
    // IS Omni (non-Tank): 3052 exact (Entity.java:1774-1776)
    expect(
      getOmniIntroductionYear({ clan: false, mixed: false, isTank: false }),
    ).toBe(3052);
    // Clan Omni: 2854 prototype marked approximate -> 2849 (Entity.java:1777-1780; TechAdvancement.java:731)
    expect(
      getOmniIntroductionYear({ clan: true, mixed: false, isTank: false }),
    ).toBe(2849);
    // Mixed-tech IS chassis passes (isClan() || isMixedTech()) = true (TestEntity.java:1478-1479)
    expect(
      getOmniIntroductionYear({ clan: false, mixed: true, isTank: false }),
    ).toBe(2849);
    // IS OmniVehicle: 3008 prototype marked approximate -> 3003 (Entity.java:1795-1798,1877-1878)
    expect(
      getOmniIntroductionYear({ clan: false, mixed: false, isTank: true }),
    ).toBe(3003);
    // Clan OmniVehicle: 2854 approximate -> 2849
    expect(
      getOmniIntroductionYear({ clan: true, mixed: false, isTank: true }),
    ).toBe(2849);
  });

  it('emits exact MegaMek diagnostic outside margin and passes inside margin', () => {
    expect(
      omniIntroductionErrors({
        isOmni: false,
        years: [2500],
        clan: false,
        mixed: false,
      }),
    ).toEqual([]);
    expect(
      omniIntroductionErrors({
        isOmni: true,
        years: [3046],
        clan: false,
        mixed: false,
      }),
    ).toEqual(['Omni technology has intro date of 3052']);
    expect(
      omniIntroductionErrors({
        isOmni: true,
        years: [3047],
        clan: false,
        mixed: false,
      }),
    ).toEqual([]);
    expect(
      omniIntroductionErrors({
        isOmni: true,
        years: [2997],
        clan: false,
        mixed: false,
        isTank: true,
      }),
    ).toEqual(['Omni technology has intro date of 3003']);
    expect(
      omniIntroductionErrors({
        isOmni: true,
        years: [2998],
        clan: false,
        mixed: false,
        isTank: true,
      }),
    ).toEqual([]);
  });
});
