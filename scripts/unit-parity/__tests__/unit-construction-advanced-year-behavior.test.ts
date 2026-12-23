import * as fs from 'node:fs';
import * as path from 'node:path';

import { BlkParserService } from '../../../packages/engine/src/services/conversion/BlkParserService';
import { assessAerospaceSource } from '../../../packages/engine/src/utils/construction/aerospace/sourceValidation';
import {
  ADVANCED_YEAR_CELL_IDS,
  ADVANCED_YEAR_DESIGN_SPECS,
  ADVANCED_YEAR_OWNER,
  ADVANCED_YEAR_RULE_PINS,
  advancedYearBehaviorLocalSetting,
  buildAdvancedYearCellDesigns,
  isAdvancedTechArmorError,
  parseAdvancedTechArmorError,
  probeAllAdvancedYearBehaviorCells,
  probeCellAdvancedGameYear,
  renderAdvancedYearBlk,
  type AdvancedYearCellId,
  type IAdvancedYearBehaviorProbeOptions,
  type IAdvancedYearEvaluationRequest,
  type IAdvancedYearOutcome,
} from '../unit-construction-advanced-year-behavior';
import {
  BEHAVIOR_CELL_IDS,
  BEHAVIOR_GOAL_PINS,
} from '../unit-construction-behavior';

const ADVANCED_CELLS: readonly (readonly [
  string,
  string,
  AdvancedYearCellId,
])[] = [
  ['aerospace', 'TestSmallCraft', 'aerospace/TestSmallCraft'],
  ['capital', 'TestSmallCraft', 'capital/TestSmallCraft'],
  ['capital', 'TestAdvancedAerospace', 'capital/TestAdvancedAerospace'],
];

const OTHER_CELLS: readonly (readonly [string, string])[] =
  BEHAVIOR_CELL_IDS.filter(
    (id) => !(ADVANCED_YEAR_CELL_IDS as readonly string[]).includes(id),
  ).map((id) => {
    const [family, verifierClass] = id.split('/');
    return [family, verifierClass] as const;
  });

function makeMutatedEvaluator(
  mutate: (
    req: IAdvancedYearEvaluationRequest,
    runReal: () => IAdvancedYearOutcome,
  ) => IAdvancedYearOutcome,
): NonNullable<IAdvancedYearBehaviorProbeOptions['evaluate']> {
  const parser = new BlkParserService();
  return (req) => {
    const runReal = (): IAdvancedYearOutcome => {
      const parsed = parser.parse(req.blkText);
      if (!parsed.success) {
        return {
          stage: 'parse-error',
          isValid: false,
          errors: parsed.error.errors,
        };
      }
      const res =
        req.validationYear === undefined
          ? assessAerospaceSource(parsed.data.document)
          : assessAerospaceSource(parsed.data.document, req.validationYear);
      return {
        stage: 'ok',
        isValid: res.errors.length === 0,
        errors: res.errors,
        measuredWeight: res.measuredWeight,
      };
    };
    return mutate(req, runReal);
  };
}

describe('pinned Java citations, cell scope, and module hygiene', () => {
  test('matches goalPins in config/reference-policy/derivation.json and pins exact Java file:line sites', () => {
    const raw = fs.readFileSync(
      path.join(process.cwd(), 'config/reference-policy/derivation.json'),
      'utf8',
    );
    const match = /"goalPins"\s*:\s*\{[\s\S]*?\}/.exec(raw);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(`{${match![0]}}`) as {
      goalPins: Record<string, string>;
    };
    expect(BEHAVIOR_GOAL_PINS.megamek).toBe(parsed.goalPins.megamek);

    expect(Object.keys(ADVANCED_YEAR_RULE_PINS).sort()).toEqual([
      'TestAdvancedAerospace',
      'TestSmallCraft',
    ]);
    for (const [cls, pin] of Object.entries(ADVANCED_YEAR_RULE_PINS)) {
      expect(pin.megamekCommit).toBe(parsed.goalPins.megamek);
      expect(pin.site).toContain(`${cls}.java:`);
      expect(pin.site).toContain('TestEntity.java:90,301-314,1248-1253');
      expect(pin.xmlSite).toContain('TestEntity.java:90,310-314,1251');
    }

    expect([...ADVANCED_YEAR_CELL_IDS]).toEqual([
      'aerospace/TestSmallCraft',
      'capital/TestSmallCraft',
      'capital/TestAdvancedAerospace',
    ]);

    const allSubtypes = ADVANCED_YEAR_CELL_IDS.flatMap((id) =>
      buildAdvancedYearCellDesigns(id).map((d) => d.subtype),
    );
    expect(allSubtypes).toEqual([
      'SmallCraft',
      'DropShip',
      'JumpShip',
      'WarShip',
      'SpaceStation',
    ]);
  });

  test('maintains type-only settings import and zero scratch, fixture, or rule-constant imports', () => {
    const source = fs.readFileSync(
      path.join(
        process.cwd(),
        'scripts/unit-parity/unit-construction-advanced-year-behavior.ts',
      ),
      'utf8',
    );
    expect(source).toMatch(
      /import\s+type\s+\{[^}]*ISettingContext[^}]*LocalSetting[^}]*\}\s+from\s+['"]\.\/unit-construction-settings['"]/,
    );
    expect(source).not.toMatch(
      /import\s+(?!type\b)[^;]+from\s+['"]\.\/unit-construction-settings['"]/,
    );
    expect(source).toContain('assessAerospaceSource');
    expect(source).not.toMatch(/_scratch/i);
    expect(source).not.toMatch(/adv-bare-neon/i);
    expect(source).not.toMatch(/from\s+['"][^'"]*advancedTechnology['"]/);
    expect(source).not.toMatch(/from\s+['"][^'"]*validationYear['"]/);
    expect(source).not.toMatch(/INTRO_YEAR_MARGIN/);
    expect(source).not.toMatch(/DEFAULT_VALIDATION_YEAR_SENTINEL/);
    expect(source).not.toMatch(/__tests__\/fixtures/);
    expect(source).not.toMatch(/public\/data\/units/);
    expect(source).not.toMatch(/unit-construction-settings-acceptance\.json/);
  });

  test('returns undefined outside the 3 advanced aerospace cells or for any non-gameYear key', () => {
    for (const [family, verifierClass] of OTHER_CELLS) {
      expect(probeCellAdvancedGameYear(family, verifierClass)).toBeUndefined();
      expect(
        advancedYearBehaviorLocalSetting('gameYear', { family, verifierClass }),
      ).toBeUndefined();
    }
    for (const [family, verifierClass] of ADVANCED_CELLS) {
      for (const key of [
        'showIncorrectIntroYear',
        'getIntroYearMargin',
        'skip',
        'showCorrectArmor',
        'showFailedEquip',
      ]) {
        expect(
          advancedYearBehaviorLocalSetting(key, { family, verifierClass }),
        ).toBeUndefined();
      }
    }
  });
});

describe('factored minimal equipment-free BLKs and real production controls', () => {
  const parser = new BlkParserService();

  test.each(
    ADVANCED_YEAR_CELL_IDS.flatMap((cellId) =>
      ADVANCED_YEAR_DESIGN_SPECS[cellId].map(
        (design) => [cellId, design.subtype, design] as const,
      ),
    ),
  )(
    '%s (%s): equipment-free BLKs parse cleanly, hit exact design tonnage, pass legal controls, and fail overweight control in real assessAerospaceSource',
    (_cellId, _subtype, design) => {
      const E = design.pinnedEarliest;
      const legalModes = [
        { mode: 'same-side' as const, year: E - 1, validationYear: undefined },
        { mode: 'same-side' as const, year: E - 1, validationYear: 2000 },
        { mode: 'opp' as const, year: 3050, validationYear: undefined },
        { mode: 'opp' as const, year: 3050, validationYear: -1 },
        { mode: 'opp' as const, year: 3050, validationYear: 0 },
        { mode: 'opp' as const, year: E - 1, validationYear: E },
        {
          mode: 'opp' as const,
          year: E - 10,
          originalBuildYear: E,
          validationYear: -1,
        },
        { mode: 'low-etl' as const, year: 3050, validationYear: 3150 },
      ];

      for (const spec of legalModes) {
        const blkText = renderAdvancedYearBlk(design, {
          mode: spec.mode,
          year: spec.year,
          ...(spec.originalBuildYear !== undefined
            ? { originalBuildYear: spec.originalBuildYear }
            : {}),
        });
        const parsed = parser.parse(blkText);
        expect(parsed.success).toBe(true);
        if (!parsed.success) continue;
        const doc = parsed.data.document;
        expect(doc.mappedUnitType).toBe(design.expectedMappedUnitType);
        expect(Object.keys(doc.equipmentByLocation)).toEqual([]);
        expect(
          Object.keys(doc.rawTags).filter((k) => /equipment$/i.test(k)),
        ).toEqual([]);

        const assessed =
          spec.validationYear === undefined
            ? assessAerospaceSource(doc)
            : assessAerospaceSource(doc, spec.validationYear);
        expect(assessed.measuredWeight).toBeCloseTo(design.tonnage, 9);
        if (spec.mode === 'low-etl') {
          expect(assessed.errors).toHaveLength(1);
          expect(isAdvancedTechArmorError(assessed.errors[0])).toBe(true);
        } else {
          expect(assessed.errors).toEqual([]);
        }
      }

      const overBlk = renderAdvancedYearBlk(design, {
        mode: 'overweight',
        year: 3050,
      });
      const overParsed = parser.parse(overBlk);
      expect(overParsed.success).toBe(true);
      if (overParsed.success) {
        const overAssessed = assessAerospaceSource(overParsed.data.document);
        expect(overAssessed.measuredWeight).toBeGreaterThan(design.tonnage);
        expect(overAssessed.errors.some((e) => /^Weight:\s/i.test(e))).toBe(
          true,
        );
      }
    },
  );
});

describe('real production assessAerospaceSource behavioral probes across all 3 cells and 5 subtypes', () => {
  test.each(ADVANCED_CELLS)(
    '%s/%s observes gameYear=-1 with exact margin=0 thresholds, sentinels, originalBuildYear, and negative controls',
    (family, verifierClass) => {
      const result = probeCellAdvancedGameYear(family, verifierClass);
      expect(result).toBeDefined();
      expect(result!.status).toBe('observed');
      expect(result!.value).toBe(-1);
      expect(result!.owner).toBe(ADVANCED_YEAR_OWNER);
      expect(result!.reason).toBeNull();
      expect(result!.javaPin.megamekCommit).toBe(BEHAVIOR_GOAL_PINS.megamek);
      expect(result!.observations.length).toBeGreaterThanOrEqual(1);

      for (const obs of result!.observations) {
        expect(obs.status).toBe('observed');
        expect(obs.observed).toBe(-1);
        expect(obs.outcomes['control-overweight']?.isValid).toBe(false);
        expect(obs.outcomes['control-same-side-default']?.isValid).toBe(true);
        expect(obs.outcomes['control-same-side-far-past']?.isValid).toBe(true);
        expect(obs.outcomes['control-opp-default-legal']?.isValid).toBe(true);
        expect(
          obs.outcomes['control-opp-sentinel-minus-one-legal']?.isValid,
        ).toBe(true);
        expect(obs.outcomes['control-opp-sentinel-zero-legal']?.isValid).toBe(
          true,
        );
        expect(obs.outcomes['opp-default-early']?.isValid).toBe(false);
        expect(obs.outcomes['opp-default-early']?.errors).toHaveLength(1);
        expect(obs.outcomes['opp-far-past']?.isValid).toBe(false);
        expect(obs.outcomes['opp-outside-margin-five']?.isValid).toBe(false);
        expect(obs.outcomes['opp-margin-five']?.isValid).toBe(false);
        expect(obs.outcomes['opp-before-threshold']?.isValid).toBe(false);
        expect(obs.outcomes['opp-at-threshold']?.isValid).toBe(true);
        expect(obs.outcomes['opp-above-threshold']?.isValid).toBe(true);
        expect(obs.outcomes['opp-sentinel-minus-one-early']?.isValid).toBe(
          false,
        );
        expect(obs.outcomes['opp-sentinel-zero-early']?.isValid).toBe(false);
        expect(obs.outcomes['opp-override-tighten-before']?.isValid).toBe(
          false,
        );
        expect(obs.outcomes['opp-override-tighten-at']?.isValid).toBe(true);
        expect(obs.outcomes['opp-orig-build-before']?.isValid).toBe(false);
        expect(obs.outcomes['opp-orig-build-at']?.isValid).toBe(true);
        expect(obs.outcomes['opp-orig-build-rescues-positive']?.isValid).toBe(
          true,
        );
        expect(obs.outcomes['opp-low-etl-no-rescue']?.isValid).toBe(false);
      }

      expect(
        advancedYearBehaviorLocalSetting('gameYear', { family, verifierClass }),
      ).toEqual({ value: -1, owner: ADVANCED_YEAR_OWNER });
    },
  );

  test('probeAllAdvancedYearBehaviorCells observes all 3 cells across all 5 concrete subtypes', () => {
    const all = probeAllAdvancedYearBehaviorCells();
    expect(Object.keys(all).sort()).toEqual([...ADVANCED_YEAR_CELL_IDS].sort());
    for (const cellId of ADVANCED_YEAR_CELL_IDS) {
      expect(all[cellId].status).toBe('observed');
      expect(all[cellId].value).toBe(-1);
    }
    expect(
      all['capital/TestAdvancedAerospace'].observations.map((o) => o.subtype),
    ).toEqual(['JumpShip', 'WarShip', 'SpaceStation']);
  });
});

describe('exact diagnostic attribution and isolated in-memory mutant kills', () => {
  test('parseAdvancedTechArmorError distinguishes canonical armor tech-level errors from confounding errors', () => {
    expect(
      parseAdvancedTechArmorError(
        "Armor is illegal at unit's tech level (Clan TW, 2424): IS Standard Aerospace (IS TW non-box set)",
      ),
    ).toEqual({
      unitLevelLabel: 'Clan TW',
      reportedYear: 2424,
      armorName: 'IS Standard Aerospace',
      armorLevelLabel: 'IS TW non-box set',
    });
    expect(
      parseAdvancedTechArmorError(
        "Armor is illegal at unit's tech level (IS advanced, 2424): Clan Standard Aerospace (Clan TW)",
      ),
    ).toEqual({
      unitLevelLabel: 'IS advanced',
      reportedYear: 2424,
      armorName: 'Clan Standard Aerospace',
      armorLevelLabel: 'Clan TW',
    });
    expect(
      isAdvancedTechArmorError(
        "Armor is illegal at unit's tech level (Clan TW, 2469): IS Standard Aerospace (IS TW non-box set)",
      ),
    ).toBe(true);

    const rejected = [
      'Weight: 160.0 is greater than 150.0',
      'Total armor, 10.0 tons, is greater than the maximum: 8.5',
      'More armor allocated than is available according to armor tonnage.',
      'Requires at least 2 officers',
      'Requires quarters for 10 crew but only has 0',
      'Standard Cockpit has intro date of 2455',
      'IS Standard Aerospace has intro date of 2455',
      'VAL-UNIV-014: Total weight exceeds max',
      'Unsupported aerospace construction family: SmallCraft',
      "Armor is illegal at unit's tech level (Clan TW, 0): IS Standard Aerospace (IS TW non-box set)",
    ];
    for (const msg of rejected) {
      expect(isAdvancedTechArmorError(msg)).toBe(false);
      expect(parseAdvancedTechArmorError(msg)).toBeNull();
    }
  });

  test('kills all-pass validator and unwired/missing-coverage mutants', () => {
    const allPass = probeCellAdvancedGameYear('aerospace', 'TestSmallCraft', {
      assess: () => ({ errors: [] }),
    });
    expect(allPass?.status).toBe('unexpected-skip');
    expect(allPass?.value).toBeNull();
    expect(
      advancedYearBehaviorLocalSetting(
        'gameYear',
        { family: 'aerospace', verifierClass: 'TestSmallCraft' },
        { assess: () => ({ errors: [] }) },
      ),
    ).toHaveProperty('gap');

    // Simulates pre-wiring assessAerospaceSource (weight/armor/crew live, tech gate absent)
    const unwired = probeCellAdvancedGameYear('aerospace', 'TestSmallCraft', {
      assess: (source, year) => {
        const base =
          year === undefined
            ? assessAerospaceSource(source)
            : assessAerospaceSource(source, year);
        return {
          ...base,
          errors: base.errors.filter((e) => !isAdvancedTechArmorError(e)),
        };
      },
    });
    expect(unwired?.status).toBe('unsupported-fallback');
    expect(unwired?.value).toBeNull();
  });

  test('kills forbidden broad-margin (margin=5, margin=1), strict-inequality, and DropShip IS-approx mutants', () => {
    // 1. Margin=5 mutant (shifts effective validationYear by +5)
    const marginFiveAssess: typeof assessAerospaceSource = (s, vy) => {
      const shiftedYear = vy !== undefined && vy > 0 ? vy + 5 : s.year + 5;
      return assessAerospaceSource(s, shiftedYear);
    };
    const marginFive = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        assess: marginFiveAssess,
      },
    );
    expect(marginFive?.status).toBe('drift');
    expect(marginFive?.value).toBeNull();
    expect(marginFive?.reason).toMatch(/forbidden broad margin/i);

    // 2. Margin=1 mutant
    const marginOneAssess: typeof assessAerospaceSource = (s, vy) => {
      const shiftedYear = vy !== undefined && vy > 0 ? vy + 1 : s.year + 1;
      return assessAerospaceSource(s, shiftedYear);
    };
    const marginOne = probeCellAdvancedGameYear('capital', 'TestSmallCraft', {
      assess: marginOneAssess,
    });
    expect(marginOne?.status).toBe('drift');
    expect(marginOne?.value).toBeNull();

    // 3. Strict inequality (< instead of <=): rejects E, accepts E+1
    const strictIneq = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) => {
          if (req.probeCase === 'opp-at-threshold') {
            return {
              stage: 'ok',
              isValid: false,
              errors: [
                "Armor is illegal at unit's tech level (Clan TW, 2424): IS Standard Aerospace (IS TW non-box set)",
              ],
            };
          }
          return runReal();
        }),
      },
    );
    expect(strictIneq?.status).toBe('drift');
    expect(strictIneq?.value).toBeNull();

    // 4. DropShip IS-approx bug (2465 instead of Clan 2470)
    const dsApproxBug = probeCellAdvancedGameYear('capital', 'TestSmallCraft', {
      assess: (s, vy) => {
        const eff = vy !== undefined && vy > 0 ? vy + 5 : s.year + 5;
        return assessAerospaceSource(s, eff);
      },
    });
    expect(dsApproxBug?.status).toBe('drift');
    expect(dsApproxBug?.value).toBeNull();
  });

  test('kills absent validationYear override, one-way override, and sentinel -1/0 mutants', () => {
    // 1. validationYear completely ignored
    const ignoredOverride = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        assess: (s) => assessAerospaceSource(s),
      },
    );
    expect(ignoredOverride?.status).toBe('unsupported-fallback');
    expect(ignoredOverride?.value).toBeNull();

    // 2. Relax works, tighten broken (e.g. max(unitYear, validationYear))
    const noTighten = probeCellAdvancedGameYear('capital', 'TestSmallCraft', {
      assess: (s, vy) =>
        assessAerospaceSource(
          s,
          vy !== undefined && vy > 0 ? Math.max(s.year, vy) : vy,
        ),
    });
    expect(noTighten?.status).toBe('unsupported-fallback');
    expect(noTighten?.value).toBeNull();

    // 3. Sentinel -1 treated as literal pre-era year (rejects legal year=3050)
    const negLiteral = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) => {
          if (req.probeCase === 'control-opp-sentinel-minus-one-legal') {
            return {
              stage: 'ok',
              isValid: false,
              errors: [
                "Armor is illegal at unit's tech level (Clan TW, 3050): IS Standard Aerospace (IS TW non-box set)",
              ],
            };
          }
          return runReal();
        }),
      },
    );
    expect(negLiteral?.status).toBe('drift');

    // 4. Sentinel 0 treated as literal pre-era year (rejects legal year=3050)
    const zeroLiteral = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) => {
          if (req.probeCase === 'control-opp-sentinel-zero-legal') {
            return {
              stage: 'ok',
              isValid: false,
              errors: [
                "Armor is illegal at unit's tech level (Clan TW, 3050): IS Standard Aerospace (IS TW non-box set)",
              ],
            };
          }
          return runReal();
        }),
      },
    );
    expect(zeroLiteral?.status).toBe('drift');

    // 5. Sentinel -1 disables check on failing year=E-1
    const negDisables = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) =>
          req.probeCase === 'opp-sentinel-minus-one-early'
            ? { stage: 'ok', isValid: true, errors: [] }
            : runReal(),
        ),
      },
    );
    expect(negDisables?.status).toBe('drift');

    // 6. Sentinel 0 disables check on failing year=E-1
    const zeroDisables = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) =>
          req.probeCase === 'opp-sentinel-zero-early'
            ? { stage: 'ok', isValid: true, errors: [] }
            : runReal(),
        ),
      },
    );
    expect(zeroDisables?.status).toBe('drift');
  });

  test('kills originalBuildYear, same-side negative control, and eTechLevel < eRulesLevel mutants', () => {
    // 1. originalBuildYear ignored
    const stripOrigAssess: typeof assessAerospaceSource = (s, vy) => {
      const strippedRaw = { ...s.rawTags };
      delete strippedRaw['originalBuildYear'];
      return assessAerospaceSource(
        { ...s, originalBuildYear: undefined, rawTags: strippedRaw },
        vy,
      );
    };
    const noOrig = probeCellAdvancedGameYear('aerospace', 'TestSmallCraft', {
      assess: stripOrigAssess,
    });
    expect(noOrig?.status).toBe('unsupported-fallback');

    // 2. originalBuildYear not included in anyMatch alongside positive validationYear
    const noOrigAnyMatch = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) => {
          if (req.probeCase === 'opp-orig-build-rescues-positive') {
            return {
              stage: 'ok',
              isValid: false,
              errors: [
                "Armor is illegal at unit's tech level (Clan TW, 2415): IS Standard Aerospace (IS TW non-box set)",
              ],
            };
          }
          return runReal();
        }),
      },
    );
    expect(noOrigAnyMatch?.status).toBe('drift');

    // 3. originalBuildYear=E-1 wrongly rescues (broad margin on originalBuildYear)
    const origMargin = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) =>
          req.probeCase === 'opp-orig-build-before'
            ? { stage: 'ok', isValid: true, errors: [] }
            : runReal(),
        ),
      },
    );
    expect(origMargin?.status).toBe('drift');

    // 4. Same-side negative control wrongly fails with leaked intro-year error
    const sameSideIntroLeak = probeCellAdvancedGameYear(
      'capital',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) =>
          req.probeCase === 'control-same-side-far-past'
            ? {
                stage: 'ok',
                isValid: false,
                errors: ['Standard Aerospace has intro date of 2470'],
              }
            : runReal(),
        ),
      },
    );
    expect(sameSideIntroLeak?.status).toBe('drift');

    // 5. Same-side negative control fails with unrelated invalidity
    const sameSideUnrelated = probeCellAdvancedGameYear(
      'capital',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) =>
          req.probeCase === 'control-same-side-default'
            ? {
                stage: 'ok',
                isValid: false,
                errors: ['Requires quarters for 10 crew but only has 0'],
              }
            : runReal(),
        ),
      },
    );
    expect(sameSideUnrelated?.status).toBe('non-tech-rejection');

    // 6. Missing eTechLevel >= eRulesLevel precondition guard
    const missingEtlGuard = probeCellAdvancedGameYear(
      'capital',
      'TestAdvancedAerospace',
      {
        evaluate: makeMutatedEvaluator((req, runReal) =>
          req.probeCase === 'opp-low-etl-no-rescue'
            ? { stage: 'ok', isValid: true, errors: [] }
            : runReal(),
        ),
      },
    );
    expect(missingEtlGuard?.status).toBe('drift');
  });

  test('kills wrong diagnostic reason, duplicate/contaminated errors, missing fact, multi-subtype disagreement, and exception refusals', () => {
    // 1. Wrong reason (fails with non-tech error instead of armor tech error)
    const wrongReason = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) =>
          req.probeCase === 'opp-default-early'
            ? {
                stage: 'ok',
                isValid: false,
                errors: ['Weight: 155.0 is greater than 150.0'],
              }
            : runReal(),
        ),
      },
    );
    expect(wrongReason?.status).toBe('non-tech-rejection');

    // 2. Contaminated error (right armor error + unrelated error)
    const contaminated = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) => {
          if (req.probeCase === 'opp-before-threshold') {
            const base = runReal();
            return {
              ...base,
              errors: [...base.errors, 'Requires at least 2 officers'],
            };
          }
          return runReal();
        }),
      },
    );
    expect(contaminated?.status).toBe('non-tech-rejection');

    // 3. Duplicate armor tech-level diagnostic (double-wired regression)
    const duplicate = probeCellAdvancedGameYear('aerospace', 'TestSmallCraft', {
      evaluate: makeMutatedEvaluator((req, runReal) => {
        if (req.probeCase === 'opp-default-early') {
          const base = runReal();
          return { ...base, errors: [...base.errors, ...base.errors] };
        }
        return runReal();
      }),
    });
    expect(duplicate?.status).toBe('drift');

    // 4. Missing fact (wrong armor name in diagnostic)
    const wrongArmor = probeCellAdvancedGameYear(
      'aerospace',
      'TestSmallCraft',
      {
        evaluate: makeMutatedEvaluator((req, runReal) =>
          req.probeCase === 'opp-default-early'
            ? {
                stage: 'ok',
                isValid: false,
                errors: [
                  "Armor is illegal at unit's tech level (Clan TW, 2424): Wrong Armor (IS TW non-box set)",
                ],
              }
            : runReal(),
        ),
      },
    );
    expect(wrongArmor?.status).toBe('missing-fact');

    // 5. Multi-subtype disagreement: JumpShip & WarShip succeed, SpaceStation fails
    const partialCapital = probeCellAdvancedGameYear(
      'capital',
      'TestAdvancedAerospace',
      {
        evaluate: makeMutatedEvaluator((req, runReal) => {
          if (
            req.subtype === 'SpaceStation' &&
            req.probeCase === 'opp-override-tighten-before'
          ) {
            return { stage: 'ok', isValid: true, errors: [] };
          }
          return runReal();
        }),
      },
    );
    expect(partialCapital?.status).toBe('unsupported-fallback');
    expect(partialCapital?.value).toBeNull();
    expect(partialCapital?.reason).toContain('SpaceStation');

    // 6. Exception in assess fails closed as refusal
    const boom = probeCellAdvancedGameYear('aerospace', 'TestSmallCraft', {
      assess: () => {
        throw new Error('validator exploded');
      },
    });
    expect(boom?.status).toBe('refusal');
    expect(boom?.value).toBeNull();
  });
});
