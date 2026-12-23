import type { IDeltaRow } from './unit-bv-parity';

/**
 * Opt-in Battle Value numeric audit adapter.
 * Builds an ordered reconstruction from scripts/java-reference/bv-stages.json
 * without duplicating stage tables or combat formulas (MegaMek 48fcb2f64
 * BVCalculator.java:161-168, 274-291, 1159-1183, 1252-1284).
 */
import {
  calculationStage,
  type ICalculationStage,
} from '../../packages/engine/src/utils/validation/calculationAudit';
import {
  auditBattleArmorTroopersAndSquad,
  isBattleArmorAudit,
} from './unit-numeric-bv-ba';
import { auditDetailTerms } from './unit-numeric-bv-details';
import {
  auditFieldStages,
  isFiniteNumber,
  maxFiniteScale,
  nearHalfCrossedReason,
  roundHalfUp,
  specsForField,
  stageUnit,
  stepValue,
  sumTwo,
} from './unit-numeric-bv-stages';

export {
  classifyLocalOnlyTerm,
  type LocalOnlyTermKind,
} from './unit-numeric-bv-details';

/** Families where vehicle-aero-bv-delta.ts populates auxiliary totals. */
const SUPPORTED_RUNTIME_FAMILIES: ReadonlySet<string> = new Set([
  'battlemechs',
  'battlearmor',
  'infantry',
]);
const SUPPORTED_HANDLER_FAMILIES: ReadonlySet<string> = new Set([
  'battlearmor',
  'infantry',
]);

function roundObservedOrReconstructed(value: number | null): number | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) return Number.NaN;
  return roundHalfUp(value);
}

function positiveTotalInputs(
  expected: number | null | undefined,
  actual: number | null | undefined,
): { inputs: { positiveTotal: number }; reason: string } | undefined {
  const nonPositive =
    (isFiniteNumber(expected) && expected <= 0) ||
    (isFiniteNumber(actual) && actual <= 0);
  if (!nonPositive) return undefined;
  return {
    inputs: { positiveTotal: Number.NaN },
    reason: 'Battle value total must be a positive integer',
  };
}

export function auditBattleValue(row: IDeltaRow): readonly ICalculationStage[] {
  const stages: ICalculationStage[] = [];
  if (!row.joined) {
    stages.push(
      calculationStage({
        id: 'bv.join',
        unit: 'count',
        rule: 'Source and Java reference rows must share path and SHA-256 (unit-bv-parity.ts:296)',
        policy: 'integer',
        expected: 1,
        actual: row.status === 'hash-mismatch' ? Number.NaN : null,
        reason: `Unjoined BV row (${row.status})`,
      }),
    );
  }

  const javaTerms = row.java?.terms;
  const oursTerms = row.ours?.terms;

  // 1. Defensive stages & aggregate (BVCalculator.java:274-281)
  const defensive = auditFieldStages({
    field: 'defensiveValue',
    idPrefix: 'bv.',
    javaTerms,
    oursTerms,
    javaObserved: row.java?.aggregates.defensiveValue,
    oursObserved: row.ours?.defensive,
  });
  stages.push(...defensive.stages);

  // 2. Offensive stages & aggregate (BVCalculator.java:283-291)
  // TraceLargeAeroBVCalculator subtracts arcAmmo from offensiveValue - old
  // (scripts/java-reference/bv-terms.ts), so weaponBV inherits the weaponBV + ammoBV scale.
  const hasArcAmmo =
    javaTerms !== undefined &&
    Object.keys(javaTerms).some((key) => key.startsWith('ammo.arc.'));
  const offensive = auditFieldStages({
    field: 'offensiveValue',
    idPrefix: 'bv.',
    javaTerms,
    oursTerms,
    javaObserved: row.java?.aggregates.offensiveValue,
    oursObserved: row.ours?.offensive,
    extraScale: (stageKey) => {
      if (stageKey !== 'weaponBV' || !hasArcAmmo) return undefined;
      const javaPool =
        isFiniteNumber(javaTerms?.weaponBV) && isFiniteNumber(javaTerms?.ammoBV)
          ? javaTerms.weaponBV + javaTerms.ammoBV
          : undefined;
      const oursPool =
        isFiniteNumber(oursTerms?.weaponBV) && isFiniteNumber(oursTerms?.ammoBV)
          ? oursTerms.weaponBV + oursTerms.ammoBV
          : undefined;
      return maxFiniteScale(javaPool, oursPool);
    },
  });
  stages.push(...offensive.stages);

  // 3. BattleArmor per-suit and squad stages (BattleArmorBVCalculator.java:164-221)
  const baAudit = isBattleArmorAudit(row.family, javaTerms, oursTerms)
    ? auditBattleArmorTroopersAndSquad(javaTerms, oursTerms)
    : null;
  if (baAudit) stages.push(...baAudit.stages);

  // 4. Summary stage -> baseBV & integer rounding barrier (BVCalculator.java:1159-1183, 1253)
  let javaReconBase = sumTwo(
    defensive.javaReconstructed,
    offensive.javaReconstructed,
  );
  let oursReconBase = sumTwo(
    defensive.oursReconstructed,
    offensive.oursReconstructed,
  );
  const javaBaseInputs: Record<string, number | null | undefined> = {
    defensiveValue: defensive.javaReconstructed,
    offensiveValue: offensive.javaReconstructed,
  };
  const oursBaseInputs: Record<string, number | null | undefined> = {
    defensiveValue: defensive.oursReconstructed,
    offensiveValue: offensive.oursReconstructed,
  };
  for (const spec of specsForField('baseBV')) {
    const javaVal = javaTerms?.[spec.key];
    const oursVal = oursTerms?.[spec.key];
    javaBaseInputs[spec.key] = javaVal;
    oursBaseInputs[spec.key] = oursVal;
    stages.push(
      calculationStage({
        id: `bv.stage.${spec.key}`,
        unit: stageUnit(spec.operation),
        rule: `Compare ${spec.method} (${spec.operation}) contribution (MegaMek 48fcb2f64 BVCalculator.java:1159-1183)`,
        policy: 'binary64',
        expected: javaVal,
        actual: oursVal,
      }),
    );
    javaReconBase = stepValue(javaReconBase, javaVal, spec.operation);
    oursReconBase = stepValue(oursReconBase, oursVal, spec.operation);
  }

  const javaObservedBase = row.java?.aggregates.baseBV;
  if (javaObservedBase !== undefined) {
    stages.push(
      calculationStage({
        id: 'bv.reconstruct.java.baseBV',
        unit: 'BV',
        rule: 'Reconstruct Java baseBV from ordered bv-stages.json stages (MegaMek 48fcb2f64 BVCalculator.java:1166-1176)',
        policy: 'binary64',
        expected: javaObservedBase,
        actual: javaReconBase,
        inputs: javaBaseInputs,
      }),
    );
  }
  const javaBaseSource =
    javaObservedBase !== undefined ? javaObservedBase : javaReconBase;
  stages.push(
    calculationStage({
      id: 'bv.baseBV',
      unit: 'BV',
      rule: 'Compare unrounded baseBV before integer rounding barrier (MegaMek 48fcb2f64 BVCalculator.java:1166-1176)',
      policy: 'binary64',
      expected: javaBaseSource,
      actual: oursReconBase,
      inputs: oursBaseInputs,
    }),
  );

  if (baAudit) {
    stages.push(...baAudit.auditSquadBase(javaBaseSource, oursReconBase));
  }

  const javaBaseRounded = roundObservedOrReconstructed(javaBaseSource);
  const oursBaseRounded = roundObservedOrReconstructed(oursReconBase);
  const baseRoundCrossed = nearHalfCrossedReason(
    javaBaseSource,
    oursReconBase,
    javaBaseRounded,
    oursBaseRounded,
  );
  stages.push(
    calculationStage({
      id: 'bv.baseBV.rounded',
      unit: 'BV',
      rule: 'Round baseBV half-toward-+inf before adjustBV (MegaMek 48fcb2f64 BVCalculator.java:1253)',
      policy: 'integer',
      expected: javaBaseRounded,
      actual: oursBaseRounded,
      inputs: { javaBaseBV: javaBaseSource, oursBaseBV: oursReconBase },
      ...(baseRoundCrossed ? { reason: baseRoundCrossed } : {}),
    }),
  );

  // 5. Adjustment & final integer total (BVCalculator.java:1252-1284, 167)
  let javaReconAdjusted = javaBaseRounded;
  let oursReconAdjusted = oursBaseRounded;
  const javaAdjInputs: Record<string, number | null | undefined> = {
    baseBVRounded: javaBaseRounded,
  };
  const oursAdjInputs: Record<string, number | null | undefined> = {
    baseBVRounded: oursBaseRounded,
  };
  for (const spec of specsForField('adjustedBV')) {
    const javaVal = javaTerms?.[spec.key];
    const oursVal = oursTerms?.[spec.key];
    javaAdjInputs[spec.key] = javaVal;
    oursAdjInputs[spec.key] = oursVal;
    const javaNext = stepValue(javaReconAdjusted, javaVal, spec.operation);
    const oursNext = stepValue(oursReconAdjusted, oursVal, spec.operation);
    const scale =
      spec.operation === '+' || spec.operation === '-'
        ? maxFiniteScale(
            javaReconAdjusted,
            javaNext,
            oursReconAdjusted,
            oursNext,
          )
        : undefined;
    stages.push(
      calculationStage({
        id: `bv.stage.${spec.key}`,
        unit: stageUnit(spec.operation),
        rule: `Compare ${spec.method} (${spec.operation}) contribution (MegaMek 48fcb2f64 BVCalculator.java:1252-1284)`,
        policy: 'binary64',
        expected: javaVal,
        actual: oursVal,
        ...(scale !== undefined ? { scale } : {}),
      }),
    );
    javaReconAdjusted = javaNext;
    oursReconAdjusted = oursNext;
  }

  const javaObservedAdjusted = row.java?.aggregates.adjustedBV;
  if (javaObservedAdjusted !== undefined) {
    stages.push(
      calculationStage({
        id: 'bv.reconstruct.java.adjustedBV',
        unit: 'BV',
        rule: 'Reconstruct Java adjustedBV from rounded baseBV and adjustment (MegaMek 48fcb2f64 BVCalculator.java:1253-1283)',
        policy: 'binary64',
        expected: javaObservedAdjusted,
        actual: javaReconAdjusted,
        inputs: javaAdjInputs,
      }),
    );
  }
  const javaAdjustedSource =
    javaObservedAdjusted !== undefined
      ? javaObservedAdjusted
      : javaReconAdjusted;
  stages.push(
    calculationStage({
      id: 'bv.adjustedBV',
      unit: 'BV',
      rule: 'Compare adjustedBV before final integer rounding (MegaMek 48fcb2f64 BVCalculator.java:1253-1283)',
      policy: 'binary64',
      expected: javaAdjustedSource,
      actual: oursReconAdjusted,
      inputs: oursAdjInputs,
    }),
  );

  const javaReconTotal = roundObservedOrReconstructed(javaAdjustedSource);
  const oursReconTotal = roundObservedOrReconstructed(oursReconAdjusted);
  stages.push(
    calculationStage({
      id: 'bv.reconstruct.java.total',
      unit: 'BV',
      rule: 'Reconstruct Java integer BV total from Math.round(adjustedBV) (MegaMek 48fcb2f64 BVCalculator.java:167)',
      policy: 'integer',
      expected: row.java?.total,
      actual: javaReconTotal,
      inputs: { adjustedBV: javaAdjustedSource },
    }),
    calculationStage({
      id: 'bv.reconstruct.ours.total',
      unit: 'BV',
      rule: 'Reconstruct local integer BV total from Math.round(adjustedBV) (MegaMek 48fcb2f64 BVCalculator.java:167)',
      policy: 'integer',
      expected: oursReconTotal,
      actual: row.ours?.total,
      inputs: { adjustedBV: oursReconAdjusted },
    }),
  );
  const totalRoundCrossed =
    nearHalfCrossedReason(
      javaAdjustedSource,
      oursReconAdjusted,
      javaReconTotal,
      oursReconTotal,
    ) ?? baseRoundCrossed;
  const totalNonPositive = positiveTotalInputs(
    row.java?.total,
    row.ours?.total,
  );
  stages.push(
    calculationStage({
      id: 'bv.total',
      unit: 'BV',
      rule: 'Compare final integer BV total (MegaMek 48fcb2f64 BVCalculator.java:167; unit-bv-parity.ts:229-234)',
      policy: 'integer',
      expected: row.java?.total,
      actual: row.ours?.total,
      ...(totalNonPositive ??
        (totalRoundCrossed ? { reason: totalRoundCrossed } : {})),
    }),
  );

  // 6. Auxiliary runtime/handler totals only where supported or populated
  if (SUPPORTED_RUNTIME_FAMILIES.has(row.family) || row.runtimeTotal != null) {
    stages.push(
      calculationStage({
        id: 'bv.auxiliary.runtimeTotal',
        unit: 'BV',
        rule: 'Compare runtime BV adapter total against Java integer BV (MegaMek 48fcb2f64 BVCalculator.java:167; unit-bv-parity.ts:379-386)',
        policy: 'integer',
        expected: row.java?.total,
        actual: row.runtimeTotal,
        ...(positiveTotalInputs(row.java?.total, row.runtimeTotal) ?? {}),
      }),
    );
  }
  if (SUPPORTED_HANDLER_FAMILIES.has(row.family) || row.handlerTotal != null) {
    stages.push(
      calculationStage({
        id: 'bv.auxiliary.handlerTotal',
        unit: 'BV',
        rule: 'Compare unit handler BV total against Java integer BV (MegaMek 48fcb2f64 BVCalculator.java:167; unit-bv-parity.ts:379-386)',
        policy: 'integer',
        expected: row.java?.total,
        actual: row.handlerTotal,
        ...(positiveTotalInputs(row.java?.total, row.handlerTotal) ?? {}),
      }),
    );
  }

  // 7. Comparable folded detail terms & local-only comparable details
  stages.push(
    ...auditDetailTerms({
      javaTerms,
      oursTerms,
      handledDetailKeys: baAudit?.handledDetailKeys ?? new Set<string>(),
    }),
  );

  return stages;
}
