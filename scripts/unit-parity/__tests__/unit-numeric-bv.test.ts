import personnel from '../../../packages/engine/src/services/units/handlers/__tests__/fixtures/personnel-validity.json';
import protoSources from '../../../packages/engine/src/utils/construction/protomech/__tests__/fixtures/bv-residual-sources.json';
import {
  isCalculationFinding,
  summarizeCalculations,
  type ICalculationStage,
} from '../../../packages/engine/src/utils/validation/calculationAudit';
import capitalPinned from '../../__tests__/fixtures/capital-terms.pinned.json';
import { morpheus } from '../../__tests__/fixtures/morpheus-mrp-3w';
import vehicleAeroFixture from '../../__tests__/fixtures/vehicle_aero_contract_bv.json';
import bvStages from '../../java-reference/bv-stages.json';
import {
  buildDeltaReport,
  type IComputedRow,
  type IDeltaRow,
  type IJavaReferenceRow,
} from '../unit-bv-parity';
import { auditBattleValue } from '../unit-numeric-bv';
import { calculateRow } from '../vehicle-aero-bv-delta';

const SHA = 'a'.repeat(64);

const BASE_TERMS: Record<string, number> = {
  armorBV: 60,
  structureBV: 10,
  defensiveEquipmentBV: 0,
  explosivePenalty: 0,
  typeModifier: 1,
  defensiveFactor: 1,
  weaponBV: 30,
  ammoBV: 0,
  offensiveEquipmentBV: 0,
  weightBV: 0,
  speedFactor: 1,
  offensiveTypeModifier: 1,
  summaryModifier: 1,
  adjustment: 0,
};

function makeDeltaRow(
  options: {
    family?: string;
    path?: string;
    concreteFamily?: string;
    javaTerms?: Record<string, number>;
    oursTerms?: Record<string, number | undefined>;
    javaAggregates?: {
      defensiveValue: number;
      offensiveValue: number;
      baseBV?: number;
      adjustedBV?: number;
    };
    javaTotal?: number;
    oursDefensive?: number;
    oursOffensive?: number;
    oursTotal?: number;
    runtimeTotal?: number;
    handlerTotal?: number;
    joined?: boolean;
  } = {},
): IDeltaRow {
  const family = options.family ?? 'vehicles';
  const path =
    options.path ??
    (family === 'battlemechs'
      ? 'meks/probe.mtf'
      : family === 'battlearmor'
        ? 'battlearmor/probe.blk'
        : family === 'infantry'
          ? 'infantry/probe.blk'
          : `${family}/probe.blk`);
  const javaRef: IJavaReferenceRow = {
    path,
    sha256: SHA,
    concreteFamily: options.concreteFamily ?? 'Tank',
    battleValue: {
      total: options.javaTotal ?? 100,
      aggregates: options.javaAggregates ?? {
        defensiveValue: 70,
        offensiveValue: 30,
        baseBV: 100,
        adjustedBV: 100,
      },
      terms: 'javaTerms' in options ? options.javaTerms : { ...BASE_TERMS },
    },
  };
  const computed: IComputedRow = {
    path,
    sha256: options.joined === false ? 'b'.repeat(64) : SHA,
    figure: {
      total: options.oursTotal ?? 100,
      defensive: options.oursDefensive ?? 70,
      offensive: options.oursOffensive ?? 30,
      terms: 'oursTerms' in options ? options.oursTerms : { ...BASE_TERMS },
    },
    ...(options.runtimeTotal !== undefined
      ? { runtimeTotal: options.runtimeTotal }
      : {}),
    ...(options.handlerTotal !== undefined
      ? { handlerTotal: options.handlerTotal }
      : {}),
  };
  return buildDeltaReport([computed], [javaRef], [family], true).rows[0];
}

function stageById(
  stages: readonly ICalculationStage[],
  id: string,
): ICalculationStage {
  const found = stages.find((stage) => stage.id === id);
  if (!found) throw new Error(`Missing calculation stage ${id}`);
  return found;
}

describe('unit-numeric-bv', () => {
  test('emits unique bv.-prefixed stages ordered by bv-stages.json and passes clean rows', () => {
    const row = makeDeltaRow();
    const stages = auditBattleValue(row);
    const summary = summarizeCalculations(stages);
    expect(summary.findings).toBe(0);
    expect(summary.firstFinding).toBeNull();
    expect(stages.every((stage) => stage.id.startsWith('bv.'))).toBe(true);
    const emittedStageKeys = stages
      .filter((stage) => stage.id.startsWith('bv.stage.'))
      .map((stage) => stage.id.slice('bv.stage.'.length));
    expect(emittedStageKeys).toEqual(Object.keys(bvStages));
    expect(stageById(stages, 'bv.reconstruct.java.baseBV').status).toBe(
      'exact',
    );
    expect(stageById(stages, 'bv.reconstruct.java.adjustedBV').status).toBe(
      'exact',
    );
    expect(stageById(stages, 'bv.total')).toMatchObject({
      policy: 'integer',
      status: 'exact',
      expected: 100,
      actual: 100,
    });
  });

  test('detects cancelling stage and detail errors and attributes firstFinding to earliest stage', () => {
    const stageCancel = auditBattleValue(
      makeDeltaRow({
        oursTerms: { ...BASE_TERMS, armorBV: 59, structureBV: 11 },
      }),
    );
    const stageSummary = summarizeCalculations(stageCancel);
    expect(stageSummary.firstFinding).toBe('bv.stage.armorBV');
    expect(stageSummary.counts.different).toBe(2);
    expect(stageById(stageCancel, 'bv.stage.armorBV')).toMatchObject({
      status: 'different',
      decisionDelta: -1,
    });
    expect(stageById(stageCancel, 'bv.stage.structureBV')).toMatchObject({
      status: 'different',
      decisionDelta: 1,
    });
    expect(stageById(stageCancel, 'bv.defensiveValue').status).toBe('exact');
    expect(stageById(stageCancel, 'bv.total').status).toBe('exact');

    const weaponCancel = auditBattleValue(
      makeDeltaRow({
        javaTerms: {
          ...BASE_TERMS,
          'weapon.0.LA.Medium Laser': 15,
          'weapon.1.RA.Medium Laser': 15,
        },
        oursTerms: {
          ...BASE_TERMS,
          'weapon.0.LA.medium-laser': 18,
          'weapon.1.RA.medium-laser': 12,
        },
      }),
    );
    const weaponSummary = summarizeCalculations(weaponCancel);
    expect(stageById(weaponCancel, 'bv.stage.weaponBV').status).toBe('exact');
    expect(stageById(weaponCancel, 'bv.total').status).toBe('exact');
    expect(weaponSummary.firstFinding).toBe('bv.detail.weapon.LA.#0');
    expect(weaponSummary.findings).toBe(2);
  });

  test('fails on missing or nonfinite stages and never infers absent values from matching totals', () => {
    const missingArmor = auditBattleValue(
      makeDeltaRow({
        oursTerms: { ...BASE_TERMS, armorBV: undefined },
        javaAggregates: { defensiveValue: 70, offensiveValue: 30 },
      }),
    );
    const missingSummary = summarizeCalculations(missingArmor);
    expect(missingSummary.firstFinding).toBe('bv.stage.armorBV');
    expect(stageById(missingArmor, 'bv.stage.armorBV').status).toBe('missing');
    expect(
      stageById(missingArmor, 'bv.reconstruct.ours.defensiveValue').status,
    ).toBe('missing');
    expect(stageById(missingArmor, 'bv.baseBV').status).toBe('missing');
    expect(stageById(missingArmor, 'bv.baseBV.rounded').status).toBe('missing');
    expect(stageById(missingArmor, 'bv.adjustedBV').status).toBe('missing');
    expect(stageById(missingArmor, 'bv.reconstruct.ours.total').status).toBe(
      'missing',
    );
    // Optional java.aggregates.baseBV / adjustedBV omitted when absent.
    expect(
      missingArmor.some((stage) => stage.id === 'bv.reconstruct.java.baseBV'),
    ).toBe(false);
    expect(stageById(missingArmor, 'bv.total').status).toBe('exact');

    const nonfiniteStage = auditBattleValue(
      makeDeltaRow({
        oursTerms: { ...BASE_TERMS, speedFactor: Number.NaN },
      }),
    );
    expect(summarizeCalculations(nonfiniteStage).firstFinding).toBe(
      'bv.stage.speedFactor',
    );
    expect(stageById(nonfiniteStage, 'bv.stage.speedFactor').status).toBe(
      'invalid',
    );
    expect(
      stageById(nonfiniteStage, 'bv.reconstruct.ours.offensiveValue').status,
    ).toBe('invalid');

    const unjoined = auditBattleValue(makeDeltaRow({ joined: false }));
    expect(summarizeCalculations(unjoined).firstFinding).toBe('bv.join');
    expect(stageById(unjoined, 'bv.join').status).toBe('invalid');
  });

  test('separates accumulator-scaled binary64 noise from real sub-1e-9 drift', () => {
    // Modeled on ProtoMech ammoBV extracted from a ~160 BV accumulator
    // (scripts/java-reference/bv-terms.ts) and Capital ammo.arc extracted from ~2000 BV
    // offensiveValue (scripts/java-reference/bv-terms.ts).
    const noisy = auditBattleValue(
      makeDeltaRow({
        family: 'capital',
        path: 'dropships/probe.blk',
        concreteFamily: 'DropShip',
        javaTerms: {
          ...BASE_TERMS,
          weaponBV: 2000,
          ammoBV: 115.5,
          'ammo.arc.Right Side': 115.49999999999909,
        },
        oursTerms: {
          ...BASE_TERMS,
          weaponBV: 2000,
          ammoBV: 115.5 + 2e-13,
          'ammo.arc.Right Side': 115.5,
        },
        javaAggregates: {
          defensiveValue: 70,
          offensiveValue: 2115.5,
          baseBV: 2185.5,
          adjustedBV: 2186,
        },
        javaTotal: 2186,
        oursDefensive: 70,
        oursOffensive: 2115.5,
        oursTotal: 2186,
      }),
    );
    expect(summarizeCalculations(noisy).findings).toBe(0);
    expect(stageById(noisy, 'bv.stage.ammoBV').status).toBe('floating-point');
    expect(stageById(noisy, 'bv.detail.ammo.arc.Right Side').status).toBe(
      'floating-point',
    );

    // 1e-9 drift passes unit-bv-parity.ts AGGREGATE_REL_TOLERANCE, but is far
    // above binary64 representation noise and must be flagged as different.
    const drifted = auditBattleValue(
      makeDeltaRow({
        oursTerms: { ...BASE_TERMS, armorBV: 60 + 1e-9 },
      }),
    );
    expect(summarizeCalculations(drifted).firstFinding).toBe(
      'bv.stage.armorBV',
    );
    expect(stageById(drifted, 'bv.stage.armorBV').status).toBe('different');
  });

  test('honors near-.5 rounding thresholds without waiving integer boundary flips', () => {
    // Pinned MegaMek 48fcb2f64 BVCalculator.java:167,1253 (Math.round half toward +inf).
    // Modeled on Vulcan VT-7T.mtf (baseBV = 1499.4999999999998 vs 1499.5: 1 ULP crosses .5).
    const crossed = auditBattleValue(
      makeDeltaRow({
        javaTerms: { ...BASE_TERMS, armorBV: 1459.4999999999998 },
        oursTerms: { ...BASE_TERMS, armorBV: 1459.5 },
        javaAggregates: {
          defensiveValue: 1469.4999999999998,
          offensiveValue: 30,
          baseBV: 1499.4999999999998,
          adjustedBV: 1499,
        },
        javaTotal: 1499,
        oursDefensive: 1469.5,
        oursOffensive: 30,
        oursTotal: 1500,
      }),
    );
    expect(stageById(crossed, 'bv.stage.armorBV').status).toBe(
      'floating-point',
    );
    expect(stageById(crossed, 'bv.baseBV').status).toBe('floating-point');
    expect(stageById(crossed, 'bv.baseBV.rounded')).toMatchObject({
      policy: 'integer',
      status: 'different',
      expected: 1499,
      actual: 1500,
      decisionDelta: 1,
    });
    expect(stageById(crossed, 'bv.baseBV.rounded').reason).toMatch(/near-\.5/i);
    expect(summarizeCalculations(crossed).firstFinding).toBe(
      'bv.baseBV.rounded',
    );
    expect(stageById(crossed, 'bv.total')).toMatchObject({
      status: 'different',
      decisionDelta: 1,
    });

    // Near-.5 on the same side of the threshold (modeled on Black Wolf BA Sqd5): 0 findings.
    const sameSide = auditBattleValue(
      makeDeltaRow({
        javaTerms: { ...BASE_TERMS, armorBV: 348.5000000000001 },
        oursTerms: { ...BASE_TERMS, armorBV: 348.50000000000006 },
        javaAggregates: {
          defensiveValue: 358.5000000000001,
          offensiveValue: 30,
          baseBV: 388.5000000000001,
          adjustedBV: 389,
        },
        javaTotal: 389,
        oursDefensive: 358.50000000000006,
        oursOffensive: 30,
        oursTotal: 389,
      }),
    );
    expect(summarizeCalculations(sameSide).findings).toBe(0);
    expect(stageById(sameSide, 'bv.baseBV.rounded').status).toBe('exact');

    // Exact half-toward-+inf (100.5 -> 101, not banker's 100) and
    // Java Math.round(0.49999999999999994) === 0 (never naive floor(x + 0.5)).
    const halfUp = auditBattleValue(
      makeDeltaRow({
        javaTerms: { ...BASE_TERMS, armorBV: 60.5 },
        oursTerms: { ...BASE_TERMS, armorBV: 60.5 },
        javaAggregates: {
          defensiveValue: 70.5,
          offensiveValue: 30,
          baseBV: 100.5,
          adjustedBV: 101,
        },
        javaTotal: 101,
        oursDefensive: 70.5,
        oursOffensive: 30,
        oursTotal: 101,
      }),
    );
    expect(summarizeCalculations(halfUp).findings).toBe(0);
    expect(stageById(halfUp, 'bv.baseBV.rounded').expected).toBe(101);

    const subHalf = auditBattleValue(
      makeDeltaRow({
        javaTerms: {
          ...BASE_TERMS,
          armorBV: 0.49999999999999994,
          structureBV: 0,
          weaponBV: 0,
          adjustment: 1,
        },
        oursTerms: {
          ...BASE_TERMS,
          armorBV: 0.49999999999999994,
          structureBV: 0,
          weaponBV: 0,
          adjustment: 1,
        },
        javaAggregates: {
          defensiveValue: 0.49999999999999994,
          offensiveValue: 0,
          baseBV: 0.49999999999999994,
          adjustedBV: 1,
        },
        javaTotal: 1,
        oursDefensive: 0.49999999999999994,
        oursOffensive: 0,
        oursTotal: 1,
      }),
    );
    expect(summarizeCalculations(subHalf).findings).toBe(0);
    expect(stageById(subHalf, 'bv.baseBV.rounded').expected).toBe(0);
  });

  test('reports local-only comparable details separately from unrelated local metadata', () => {
    // Modeled on meks/Jihad Final Reckoning/Revenant UBM-1A.mtf:
    // weapon.4.UNALLOCATED.smartroboticcontrolsystem: 0 folds to weapon.UNALLOCATED.*
    const withUnexpected = auditBattleValue(
      makeDeltaRow({
        family: 'battlemechs',
        concreteFamily: 'BipedMek',
        runtimeTotal: 100,
        oursTerms: {
          ...BASE_TERMS,
          // Unrelated local metadata from numericTerms(breakdown)
          pilotMultiplier: 1,
          heatEfficiency: 14,
          gyroBV: 10,
          defensiveBV: 70,
          offensiveBV: 30,
          final: 100,
          // Local-only comparable detail absent from Java
          'weapon.4.UNALLOCATED.smartroboticcontrolsystem': 0,
          'ammo.available.SRM:2': 0,
        },
      }),
    );
    const findings = withUnexpected.filter(isCalculationFinding);
    expect(findings.map((stage) => stage.id)).toEqual([
      'bv.unexpectedDetail.ammo.available.SRM:2',
      'bv.unexpectedDetail.weapon.UNALLOCATED.#0',
      'bv.unexpectedDetail.weapon.UNALLOCATED.count',
    ]);
    expect(
      stageById(withUnexpected, 'bv.unexpectedDetail.weapon.UNALLOCATED.count'),
    ).toMatchObject({
      policy: 'integer',
      unit: 'count',
      status: 'missing',
      expected: null,
      actual: 1,
    });
    expect(
      withUnexpected.some((stage) => stage.id.includes('pilotMultiplier')),
    ).toBe(false);
    expect(
      withUnexpected.some((stage) => stage.id.includes('heatEfficiency')),
    ).toBe(false);
  });

  test('audits per-suit BattleArmor troopers, heterogeneous divergence and squad formula', () => {
    // Pinned MegaMek 48fcb2f64 BattleArmorBVCalculator.java:164-221.
    const trooper = (weaponBV: number) => ({
      ...BASE_TERMS,
      armorBV: 16,
      structureBV: 0,
      weaponBV,
      defensiveValue: 16,
      offensiveValue: weaponBV,
      baseBV: 16 + weaponBV,
    });
    const prefix = (index: number, map: Record<string, number>) =>
      Object.fromEntries(
        Object.entries(map).map(([k, v]) => [`trooper.${index}.${k}`, v]),
      );
    // 2-suit heterogeneous squad: trooper 1 = 26, trooper 2 = 30 -> avg = 28,
    // factor = (0.9 + 0.1 * 2) * 2 = 2.2, squad baseBV = 61.6 -> total 62.
    // Top-level defense/offense mirror last trooper (trooper 2: 16 + 14 = 30).
    const makeBaTerms = (trooper1Weapon: number) => {
      const t1 = trooper(trooper1Weapon);
      const t2 = trooper(14);
      const avg = (t1.baseBV + t2.baseBV) / 2;
      const factor = (0.9 + 0.1 * 2) * 2;
      const baseBV = avg * factor;
      return {
        ...BASE_TERMS,
        armorBV: 16,
        structureBV: 0,
        weaponBV: 14,
        summaryModifier: baseBV / 30,
        'squad.strength': 2,
        'squad.averageBV': avg,
        'squad.factor': factor,
        ...prefix(1, t1),
        ...prefix(2, t2),
      };
    };

    const clean = auditBattleValue(
      makeDeltaRow({
        family: 'battlearmor',
        concreteFamily: 'BattleArmor',
        javaTerms: makeBaTerms(10),
        oursTerms: makeBaTerms(10),
        javaAggregates: {
          defensiveValue: 16,
          offensiveValue: 14,
          baseBV: 61.6,
          adjustedBV: 62,
        },
        javaTotal: 62,
        oursDefensive: 16,
        oursOffensive: 14,
        oursTotal: 62,
        runtimeTotal: 62,
        handlerTotal: 62,
      }),
    );
    expect(summarizeCalculations(clean).findings).toBe(0);

    // Trooper 1 diverges while last trooper (top-level) matches: firstFinding must
    // point directly to trooper 1's weaponBV stage, not summaryModifier or total.
    const trooperBug = auditBattleValue(
      makeDeltaRow({
        family: 'battlearmor',
        concreteFamily: 'BattleArmor',
        javaTerms: makeBaTerms(10),
        oursTerms: makeBaTerms(12),
        javaAggregates: {
          defensiveValue: 16,
          offensiveValue: 14,
          baseBV: 61.6,
          adjustedBV: 62,
        },
        javaTotal: 62,
        oursDefensive: 16,
        oursOffensive: 14,
        oursTotal: 64,
        runtimeTotal: 64,
        handlerTotal: 64,
      }),
    );
    expect(summarizeCalculations(trooperBug).firstFinding).toBe(
      'bv.ba.trooper.1.stage.weaponBV',
    );

    // Missing trooper 2 fails closed on trooper 2 and squad average reconstruction.
    const missingTrooperTerms = Object.fromEntries(
      Object.entries(makeBaTerms(10)).filter(
        ([key]) => !key.startsWith('trooper.2.'),
      ),
    );
    const missingTrooper = auditBattleValue(
      makeDeltaRow({
        family: 'battlearmor',
        concreteFamily: 'BattleArmor',
        javaTerms: makeBaTerms(10),
        oursTerms: missingTrooperTerms,
        javaAggregates: {
          defensiveValue: 16,
          offensiveValue: 14,
          baseBV: 61.6,
          adjustedBV: 62,
        },
        javaTotal: 62,
        oursDefensive: 16,
        oursOffensive: 14,
        oursTotal: 62,
        runtimeTotal: 62,
        handlerTotal: 62,
      }),
    );
    expect(summarizeCalculations(missingTrooper).firstFinding).toBe(
      'bv.ba.trooper.2.stage.armorBV',
    );
    expect(
      stageById(missingTrooper, 'bv.ba.reconstruct.ours.squad.averageBV')
        .status,
    ).toBe('missing');

    // Non-positive squad strength is invalid, never treated as valid integer 0.
    const zeroStrength = auditBattleValue(
      makeDeltaRow({
        family: 'battlearmor',
        concreteFamily: 'BattleArmor',
        javaTerms: { ...makeBaTerms(10), 'squad.strength': 0 },
        oursTerms: { ...makeBaTerms(10), 'squad.strength': 0 },
        javaAggregates: {
          defensiveValue: 16,
          offensiveValue: 14,
          baseBV: 61.6,
          adjustedBV: 62,
        },
        javaTotal: 62,
        oursDefensive: 16,
        oursOffensive: 14,
        oursTotal: 62,
        runtimeTotal: 62,
        handlerTotal: 62,
      }),
    );
    expect(summarizeCalculations(zeroStrength).firstFinding).toBe(
      'bv.ba.squad.strength',
    );
    expect(stageById(zeroStrength, 'bv.ba.squad.strength').status).toBe(
      'invalid',
    );

    // 1-ULP Java squad.factor noise (modeled on Black Wolf BA Sqd5: 7.000000000000001 vs 7).
    const fiveSuitTerms = (factor: number) => {
      const suit = trooper(10);
      const suits = Object.assign(
        {},
        ...[1, 2, 3, 4, 5].map((i) => prefix(i, suit)),
      );
      return {
        ...BASE_TERMS,
        armorBV: 16,
        structureBV: 0,
        weaponBV: 10,
        summaryModifier: factor,
        'squad.strength': 5,
        'squad.averageBV': 26,
        'squad.factor': factor,
        ...suits,
      };
    };
    const ulpFactor = auditBattleValue(
      makeDeltaRow({
        family: 'battlearmor',
        concreteFamily: 'BattleArmor',
        javaTerms: fiveSuitTerms(7.000000000000001),
        oursTerms: fiveSuitTerms(7),
        javaAggregates: {
          defensiveValue: 16,
          offensiveValue: 10,
          baseBV: 26 * 7.000000000000001,
          adjustedBV: 182,
        },
        javaTotal: 182,
        oursDefensive: 16,
        oursOffensive: 10,
        oursTotal: 182,
        runtimeTotal: 182,
        handlerTotal: 182,
      }),
    );
    expect(summarizeCalculations(ulpFactor).findings).toBe(0);
    expect(stageById(ulpFactor, 'bv.ba.squad.factor').status).toBe(
      'floating-point',
    );
  });

  test('flags Java aggregate baseBV/adjustedBV divergence, defensive-only omissions and non-positive totals', () => {
    const badJavaBase = auditBattleValue(
      makeDeltaRow({
        javaAggregates: {
          defensiveValue: 70,
          offensiveValue: 30,
          baseBV: 101,
          adjustedBV: 100,
        },
      }),
    );
    expect(summarizeCalculations(badJavaBase).firstFinding).toBe(
      'bv.reconstruct.java.baseBV',
    );

    const defensiveOnlyRow = makeDeltaRow({
      family: 'capital',
      path: 'dropships/partial.blk',
      concreteFamily: 'Dropship',
    });
    const partial = auditBattleValue({
      ...defensiveOnlyRow,
      ours: {
        defensive: 70,
        calculationScope: 'defensive-only',
        terms: { ...BASE_TERMS },
      },
    });
    expect(stageById(partial, 'bv.defensiveValue').status).toBe('exact');
    expect(stageById(partial, 'bv.offensiveValue').status).toBe('missing');
    expect(stageById(partial, 'bv.total').status).toBe('missing');

    const zeroTotal = auditBattleValue(
      makeDeltaRow({
        javaTerms: { ...BASE_TERMS, armorBV: 0, structureBV: 0, weaponBV: 0 },
        oursTerms: { ...BASE_TERMS, armorBV: 0, structureBV: 0, weaponBV: 0 },
        javaAggregates: {
          defensiveValue: 0,
          offensiveValue: 0,
          baseBV: 0,
          adjustedBV: 0,
        },
        javaTotal: 0,
        oursDefensive: 0,
        oursOffensive: 0,
        oursTotal: 0,
      }),
    );
    expect(stageById(zeroTotal, 'bv.total').status).toBe('invalid');
  });

  test('checks auxiliary runtimeTotal and handlerTotal only where supported or populated', () => {
    const vehicleNullAux = auditBattleValue(
      makeDeltaRow({ family: 'vehicles' }),
    );
    expect(vehicleNullAux.some((s) => s.id.startsWith('bv.auxiliary.'))).toBe(
      false,
    );

    const vehiclePopulatedAux = auditBattleValue(
      makeDeltaRow({ family: 'vehicles', runtimeTotal: 99 }),
    );
    expect(
      stageById(vehiclePopulatedAux, 'bv.auxiliary.runtimeTotal'),
    ).toMatchObject({
      policy: 'integer',
      status: 'different',
      expected: 100,
      actual: 99,
      decisionDelta: -1,
    });

    const mechMissingRuntime = auditBattleValue(
      makeDeltaRow({ family: 'battlemechs', concreteFamily: 'BipedMek' }),
    );
    expect(
      stageById(mechMissingRuntime, 'bv.auxiliary.runtimeTotal').status,
    ).toBe('missing');
    expect(
      mechMissingRuntime.some((s) => s.id === 'bv.auxiliary.handlerTotal'),
    ).toBe(false);

    const infMissingHandler = auditBattleValue(
      makeDeltaRow({
        family: 'infantry',
        concreteFamily: 'Infantry',
        runtimeTotal: 100,
      }),
    );
    expect(
      stageById(infMissingHandler, 'bv.auxiliary.runtimeTotal').status,
    ).toBe('exact');
    expect(
      stageById(infMissingHandler, 'bv.auxiliary.handlerTotal').status,
    ).toBe('missing');
  });

  test('audits real supported production paths across all seven unit families', () => {
    // Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 references from Wave 4.
    const vehicleSource = vehicleAeroFixture.units.find(
      (u) => u.path === 'vehicles/3075/Tamerlane Strike Sled (Flamer).blk',
    );
    const aeroSource = vehicleAeroFixture.units.find(
      (u) => u.path === 'fighters/Golden Century/Sabre SB-27b-EC.blk',
    );
    const capitalSource = capitalPinned.find(
      (u) => u.path === 'dropships/HBMPS/Aqueduct Liquid Carrier.blk',
    );
    const baSource = personnel.rows.find(
      (r) => r.path === 'battlearmor/3058Uu/Achileus BA (Sqd 4) [David].blk',
    );
    const infantrySource = personnel.rows.find(
      (r) => r.path === 'infantry/Clan/Clan Foot Point (Laser Marine).blk',
    );
    const protoSource = protoSources.find(
      (r) =>
        r.path.replace('data/mekfiles/', '') ===
        'protomeks/WoR/Basilisk ProtoMech (Quad).blk',
    );
    expect(vehicleSource).toBeDefined();
    expect(aeroSource).toBeDefined();
    expect(capitalSource).toBeDefined();
    expect(baSource).toBeDefined();
    expect(infantrySource).toBeDefined();
    expect(protoSource).toBeDefined();

    const cases: readonly {
      family: string;
      computed: IComputedRow;
      reference: IJavaReferenceRow;
      expectAux: readonly string[];
    }[] = [
      {
        family: 'battlemechs',
        computed: calculateRow({
          path: 'meks/3055U/Morpheus MRP-3W.mtf',
          sha256:
            'dde2f90da8638003b2a938a622ba38e5b6807029163ae17eda8de659aeb3377e',
          unit: {
            ...morpheus,
            rulesLevel: 'STANDARD',
            era: 'CLAN_INVASION',
            year: 3055,
          },
        }),
        reference: {
          path: 'meks/3055U/Morpheus MRP-3W.mtf',
          sha256:
            'dde2f90da8638003b2a938a622ba38e5b6807029163ae17eda8de659aeb3377e',
          concreteFamily: 'BipedMek',
          battleValue: {
            total: 1299,
            aggregates: {
              defensiveValue: 885.95,
              offensiveValue: 413.4375,
              baseBV: 1299.3875,
              adjustedBV: 1299,
            },
            terms: {
              adjustment: 0,
              'ammo.available.MAGSHOT:0': 2,
              'ammo.cap.MAGSHOT:0': 15,
              ammoBV: 2,
              armorBV: 495,
              defensiveEquipmentBV: 78,
              defensiveFactor: 1.3,
              explosivePenalty: 2,
              offensiveEquipmentBV: 12.75,
              offensiveTypeModifier: 1,
              speedFactor: 1.89,
              structureBV: 110.5,
              summaryModifier: 1,
              typeModifier: 1,
              'weapon.14.CT.ISMagshotGR': 15,
              'weapon.4.LA.ISERMediumLaser': 62,
              'weapon.7.RA.ISERMediumLaser': 62,
              weaponBV: 139,
              weightBV: 65,
            },
          },
        },
        expectAux: ['bv.auxiliary.runtimeTotal'],
      },
      {
        family: 'vehicles',
        computed: calculateRow({
          ...vehicleSource,
          sha256:
            '5ceb9843137d2eadd33866de3484c8f9f9f4570da60e134a2a088c8d4b7f83d3',
        }),
        reference: {
          path: 'vehicles/3075/Tamerlane Strike Sled (Flamer).blk',
          sha256:
            '5ceb9843137d2eadd33866de3484c8f9f9f4570da60e134a2a088c8d4b7f83d3',
          concreteFamily: 'Tank',
          battleValue: {
            total: 436,
            aggregates: {
              defensiveValue: 141.75,
              offensiveValue: 293.76000000000005,
              baseBV: 435.51000000000005,
              adjustedBV: 436,
            },
            terms: {
              adjustment: 0,
              ammoBV: 0,
              armorBV: 120,
              defensiveEquipmentBV: 0,
              defensiveFactor: 1.5,
              explosivePenalty: 0,
              offensiveEquipmentBV: 0,
              offensiveTypeModifier: 1,
              speedFactor: 2.72,
              structureBV: 15,
              summaryModifier: 1,
              typeModifier: 0.7,
              'weapon.0.FR.Flamer': 6,
              'weapon.1.TU.Medium Laser': 46,
              'weapon.2.TU.Medium Laser': 46,
              weaponBV: 98,
              weightBV: 10,
            },
          },
        },
        expectAux: [],
      },
      {
        family: 'aerospace',
        computed: calculateRow({
          ...aeroSource,
          sha256:
            '8ff41dfab47cd35fa670f5d4e260bcba81e4d0ba34ee82b413bd84f3324e2f6e',
        }),
        reference: {
          path: 'fighters/Golden Century/Sabre SB-27b-EC.blk',
          sha256:
            '8ff41dfab47cd35fa670f5d4e260bcba81e4d0ba34ee82b413bd84f3324e2f6e',
          concreteFamily: 'AeroSpaceFighter',
          battleValue: {
            total: 987,
            aggregates: {
              defensiveValue: 347.4,
              offensiveValue: 639.84,
              baseBV: 987.24,
              adjustedBV: 987,
            },
            terms: {
              adjustment: 0,
              ammoBV: 0,
              armorBV: 267.5,
              defensiveEquipmentBV: 0,
              defensiveFactor: 1,
              explosivePenalty: 0,
              offensiveEquipmentBV: 0,
              offensiveTypeModifier: 1,
              speedFactor: 2.58,
              structureBV: 22,
              summaryModifier: 1,
              typeModifier: 1.2,
              'weapon.0.LWG.CLERMediumLaserPrototype': 62,
              'weapon.1.LWG.CLERMediumLaserPrototype': 62,
              'weapon.2.RWG.CLERMediumLaserPrototype': 62,
              'weapon.3.RWG.CLERMediumLaserPrototype': 62,
              weaponBV: 248,
              weightBV: 0,
            },
          },
        },
        expectAux: [],
      },
      {
        family: 'capital',
        computed: calculateRow({
          path: capitalSource!.path,
          sha256: capitalSource!.sha256,
          unit: capitalSource!.unit,
        }),
        reference: {
          path: capitalSource!.path,
          sha256: capitalSource!.sha256,
          concreteFamily: 'Dropship',
          battleValue: {
            total: 919,
            aggregates: {
              defensiveValue: 685,
              offensiveValue: 233.75,
              baseBV: 918.75,
              adjustedBV: 919,
            },
            terms: {
              adjustment: 0,
              'ammo.arc.Aft': 1,
              'ammo.arc.Left Side': 0,
              'ammo.arc.Left Side (R)': 0,
              'ammo.arc.Nose': 0,
              'ammo.arc.Right Side': 0,
              'ammo.arc.Right Side (R)': 0,
              'ammo.available.3:MG:2': 1,
              'ammo.cap.3:MG:2': 10,
              ammoBV: 1,
              armorBV: 625,
              defensiveEquipmentBV: 0,
              defensiveFactor: 1,
              explosivePenalty: 0,
              offensiveEquipmentBV: 0,
              offensiveTypeModifier: 1,
              speedFactor: 1,
              structureBV: 60,
              summaryModifier: 1,
              typeModifier: 1,
              'weapon.0.NOS.Large Laser': 30.75,
              'weapon.2.LS.Medium Laser': 46,
              'weapon.4.RS.Medium Laser': 23,
              'weapon.6.AFT.Large Laser': 123,
              'weapon.8.AFT.Machine Gun': 10,
              weaponBV: 232.75,
              weightBV: 0,
            },
          },
        },
        expectAux: [],
      },
      {
        family: 'battlearmor',
        computed: calculateRow({
          path: baSource!.path,
          sha256: baSource!.sha256,
          unit: null,
          sourceText: baSource!.content,
        }),
        reference: {
          path: baSource!.path,
          sha256: baSource!.sha256,
          concreteFamily: 'BattleArmor',
          battleValue: {
            total: 189,
            aggregates: {
              defensiveValue: 25.6,
              offensiveValue: 10.780000000000001,
              baseBV: 189.17600000000002,
              adjustedBV: 189,
            },
            terms: (() => {
              const suit = {
                ammoBV: 0,
                armorBV: 16,
                baseBV: 36.38,
                defensiveEquipmentBV: 0,
                defensiveFactor: 1.6,
                defensiveValue: 25.6,
                'equipment.native.-1.BAJumpJet': 0,
                'equipment.native.0.BAAPMount': 0,
                'equipment.native.0.BABasicManipulator': 0,
                'equipment.native.0.IS BA Stealth (Improved)': 0,
                explosivePenalty: 0,
                offensiveEquipmentBV: 0,
                offensiveTypeModifier: 1,
                offensiveValue: 10.780000000000001,
                'section.Anti-Mek:': 7,
                'section.Squad Support:': 0,
                'section.Weapons:': 7,
                speedFactor: 0.77,
                structureBV: 0,
                summaryModifier: 1,
                typeModifier: 1,
                'weapon.0.Squad.BADavidLightGaussRifle': 14,
                weaponBV: 14,
                weightBV: 0,
              };
              const troopers: Record<string, number> = {};
              for (const i of [1, 2, 3, 4]) {
                for (const [k, v] of Object.entries(suit)) {
                  troopers[`trooper.${i}.${k}`] = v;
                }
              }
              return {
                adjustment: 0,
                ammoBV: 0,
                armorBV: 16,
                defensiveEquipmentBV: 0,
                defensiveFactor: 1.6,
                'equipment.native.-1.BAJumpJet': 0,
                'equipment.native.0.BAAPMount': 0,
                'equipment.native.0.BABasicManipulator': 0,
                'equipment.native.0.IS BA Stealth (Improved)': 0,
                explosivePenalty: 0,
                offensiveEquipmentBV: 0,
                offensiveTypeModifier: 1,
                'section.Anti-Mek:': 7,
                'section.Squad Support:': 0,
                'section.Weapons:': 7,
                speedFactor: 0.77,
                'squad.averageBV': 36.38,
                'squad.factor': 5.2,
                'squad.strength': 4,
                structureBV: 0,
                summaryModifier: 5.2,
                typeModifier: 1,
                'weapon.0.Squad.BADavidLightGaussRifle': 14,
                weaponBV: 14,
                weightBV: 0,
                ...troopers,
              };
            })(),
          },
        },
        expectAux: ['bv.auxiliary.runtimeTotal', 'bv.auxiliary.handlerTotal'],
      },
      {
        family: 'infantry',
        computed: calculateRow({
          path: infantrySource!.path,
          sha256: infantrySource!.sha256,
          unit: null,
          sourceText: infantrySource!.content,
        }),
        reference: {
          path: infantrySource!.path,
          sha256: infantrySource!.sha256,
          concreteFamily: 'Infantry',
          battleValue: {
            total: 148,
            aggregates: {
              defensiveValue: 75,
              offensiveValue: 38.61,
              baseBV: 147.693,
              adjustedBV: 148,
            },
            terms: {
              adjustment: 0,
              ammoBV: 0,
              armorBV: 0,
              defensiveEquipmentBV: 0,
              defensiveFactor: 1,
              explosivePenalty: 0,
              fieldGunWeaponBV: 0,
              'infantry.antiMekWeaponBV': 35.75,
              'infantry.primaryWeaponBV': 35.75,
              'infantry.weaponRemainderBV': 0,
              offensiveEquipmentBV: 0,
              offensiveTypeModifier: 1,
              primaryBV: 1.43,
              secondaryBV: 0,
              speedFactor: 0.54,
              structureBV: 75,
              summaryModifier: 1.3,
              typeModifier: 1,
              'weapon.-1.TPRS.Laser Rifle': 71.5,
              weaponBV: 71.5,
              weightBV: 0,
            },
          },
        },
        expectAux: ['bv.auxiliary.runtimeTotal', 'bv.auxiliary.handlerTotal'],
      },
      {
        family: 'protomeks',
        computed: calculateRow({
          path: protoSource!.path.replace('data/mekfiles/', ''),
          sha256: protoSource!.sha256,
          unit: null,
          sourceText: protoSource!.content,
        }),
        reference: {
          path: protoSource!.path.replace('data/mekfiles/', ''),
          sha256: protoSource!.sha256,
          concreteFamily: 'ProtoMek',
          battleValue: {
            total: 255,
            aggregates: {
              defensiveValue: 147.70000000000002,
              offensiveValue: 106.86000000000001,
              baseBV: 254.56000000000003,
              adjustedBV: 255,
            },
            terms: {
              adjustment: 0,
              'ammo.available.SRM:4': 2,
              'ammo.cap.SRM:4': 39,
              ammoBV: 2,
              armorBV: 80,
              defensiveEquipmentBV: 0,
              defensiveFactor: 1.4000000000000001,
              'equipment.native.0.EIInterface': 0,
              'equipment.native.2.Clan Electric Discharge ProtoMech': 32,
              'equipment.native.2.ProtoQuadMeleeSystem': 5,
              explosivePenalty: 0,
              offensiveEquipmentBV: 37,
              offensiveTypeModifier: 1,
              speedFactor: 1.37,
              structureBV: 25.5,
              summaryModifier: 1,
              typeModifier: 1,
              'weapon.2.T.CLSRM4': 39,
              weaponBV: 39,
              weightBV: 0,
            },
          },
        },
        expectAux: [],
      },
    ];

    for (const item of cases) {
      expect(item.computed.reason).toBeUndefined();
      const report = buildDeltaReport(
        [item.computed],
        [item.reference],
        [item.family],
        true,
      );
      expect(report.ok).toBe(true);
      const stages = auditBattleValue(report.rows[0]);
      const summary = summarizeCalculations(stages);
      expect(summary.findings).toBe(0);
      expect(stages.every((stage) => stage.id.startsWith('bv.'))).toBe(true);
      expect(
        stages
          .filter((stage) => stage.id.startsWith('bv.auxiliary.'))
          .map((stage) => stage.id),
      ).toEqual(item.expectAux);
    }
  });
});
