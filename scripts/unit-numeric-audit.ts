/**
 * Opt-in, read-only evidence across the BV and construction captures.
 * Each source is processed once and the full trace is streamed as JSONL.
 * @spec openspec/changes/harden-unit-and-combat-rules/specs/construction-rules-core/spec.md
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { IReferenceIdentity } from './unit-bv-provenance';

import {
  KILOGRAM_INCREMENT_TONS,
  TONNAGE_INCREMENT,
} from '../packages/engine/src/utils/physical/tonnage';
import {
  type ICalculationStage,
  emptyCalculationCounts,
  isCalculationFinding,
  summarizeCalculations,
} from '../packages/engine/src/utils/validation/calculationAudit';
import { assessWeightWithAllowance } from '../packages/engine/src/utils/validation/unitWeight';
import { FAMILIES, type IDeltaRow, sourceKey } from './unit-bv-parity';
import { auditBattleValue } from './unit-numeric-bv';
import {
  auditConstruction,
  isKilogramVerifier,
  overweightContextForVerifier,
  type QuantityRow,
  type WeightRow,
} from './unit-numeric-construction';
import {
  assertReportProvenanceInvariants,
  classifyBattleValueStageProvenance,
  classifyConstructionStageProvenance,
  copyIndependentCoverage,
  emptyProvenanceBreakdown,
  emptyProvenanceCountMap,
  mergeProvenanceBreakdown,
  recordStageProvenance,
  type ProvenanceBreakdown,
  type ProvenanceCountMap,
  type StageProvenanceKind,
} from './unit-numeric-provenance';

export interface INumericAuditInput {
  readonly battleValues: readonly IDeltaRow[];
  readonly weights: readonly WeightRow[];
  readonly quantities: readonly QuantityRow[];
  readonly expectedFamilies?: readonly string[];
  readonly provenance: {
    readonly referenceIdentity: IReferenceIdentity | null;
    readonly referenceSha256: string;
    readonly convertedSha256: string;
    readonly extraInputSha256: string | null;
  };
}

type Source = Pick<
  IDeltaRow,
  'path' | 'sha256' | 'sourceSha256' | 'family' | 'joined'
>;

function index<T extends Source>(
  rows: readonly T[],
  name: string,
): Map<string, T> {
  const result = new Map<string, T>();
  for (const row of rows) {
    if (result.has(row.path))
      throw new Error('Duplicate ' + name + ' path: ' + row.path);
    if (
      !row.joined ||
      row.sha256 !== row.sourceSha256 ||
      !sourceKey.sha256.safeParse(row.sha256).success ||
      !sourceKey.path.safeParse(row.path).success
    )
      throw new Error('Unverified ' + name + ' identity: ' + row.path);
    result.set(row.path, row);
  }
  return result;
}

/** Preflight every capture so an incomplete join cannot appear as a smaller success. */
function join(input: INumericAuditInput) {
  const values = index(input.battleValues, 'BV');
  const weights = index(input.weights, 'weight');
  const quantities = index(input.quantities, 'quantity');
  const remaining = new Set(input.expectedFamilies ?? FAMILIES);
  if (
    !values.size ||
    values.size !== weights.size ||
    values.size !== quantities.size
  )
    throw new Error(
      'Numeric audit coverage requires all three nonempty captures',
    );
  const allowed = new Set(remaining);
  for (const row of values.values()) {
    const weight = weights.get(row.path);
    const quantity = quantities.get(row.path);
    if (
      !weight ||
      !quantity ||
      weight.sha256 !== row.sha256 ||
      quantity.sha256 !== row.sha256 ||
      weight.family !== row.family ||
      quantity.family !== row.family ||
      !allowed.has(row.family)
    )
      throw new Error('Inconsistent calculation identity: ' + row.path);
    remaining.delete(row.family);
  }
  if (remaining.size)
    throw new Error(
      'Missing numeric audit coverage: ' + [...remaining].join(', '),
    );
  return { values, weights, quantities };
}

function totals() {
  const byProvenance = emptyProvenanceBreakdown();
  return {
    rows: 0,
    stages: 0,
    rowsWithFindings: 0,
    findings: 0,
    byProvenance,
    independentCoverage: copyIndependentCoverage(byProvenance),
  };
}

function domainTotals() {
  return {
    ...totals(),
    matchingTotalWithFindings: 0,
    counts: emptyCalculationCounts(),
  };
}

function emptyTermCoverage() {
  return {
    reference: 0,
    compared: 0,
    grouped: 0,
    unavailable: 0,
    fullyComparedRows: 0,
    comparedProduction: 0,
    comparedAuditOnly: 0,
    comparedUnclassified: 0,
    fullyProductionComparedRows: 0,
  };
}

/** Coverage counts observations, including differences. Exclude local-only
 * components, totals and derived stages from the Java member denominator. */
function recordTermCoverage(
  coverage: ReturnType<typeof emptyTermCoverage>,
  weight: WeightRow,
  verifierClass: string,
  stages: readonly ICalculationStage[],
) {
  const readings = new Map(stages.map((stage) => [stage.id, stage.status]));
  const grouped = new Set(
    stages
      .filter((stage) => stage.id.startsWith('mass.group.'))
      .flatMap((stage) => Object.keys(stage.inputs ?? {})),
  );
  let compared = 0;
  let comparedProduction = 0;
  coverage.reference += weight.terms.length;
  for (const { key } of weight.terms) {
    const id = 'mass.term.' + key;
    const status = readings.get(id);
    if (!status && grouped.has(key)) coverage.grouped++;
    else if (!status || status === 'missing' || status === 'invalid')
      coverage.unavailable++;
    else {
      compared++;
      const provenance = classifyConstructionStageProvenance(id, verifierClass);
      if (provenance === 'independent-production') {
        coverage.comparedProduction++;
        comparedProduction++;
      } else if (provenance === 'audit-only-comparison') {
        coverage.comparedAuditOnly++;
      } else {
        coverage.comparedUnclassified++;
      }
    }
  }
  coverage.compared += compared;
  if (compared && compared === weight.terms.length)
    coverage.fullyComparedRows++;
  if (comparedProduction && comparedProduction === weight.terms.length)
    coverage.fullyProductionComparedRows++;
}

interface IStageStats {
  counts: ReturnType<typeof emptyCalculationCounts>;
  provenance: ProvenanceCountMap;
  firstFinding: { path: string; stage: ICalculationStage } | null;
}

function record(
  tally: ReturnType<typeof totals>,
  stageCount: number,
  findings: number,
  byProvenance: Readonly<ProvenanceBreakdown>,
) {
  tally.rows++;
  tally.stages += stageCount;
  if (findings) tally.rowsWithFindings++;
  tally.findings += findings;
  mergeProvenanceBreakdown(tally.byProvenance, byProvenance);
  tally.independentCoverage = copyIndependentCoverage(tally.byProvenance);
}

interface IObserveContext {
  readonly file: string;
  readonly totalId: string;
  readonly domain: ReturnType<typeof domainTotals>;
  readonly byStage: Record<string, IStageStats>;
  readonly classify: (stageId: string) => StageProvenanceKind;
}

function observe(
  stages: readonly ICalculationStage[],
  context: IObserveContext,
) {
  const { file, totalId, domain, byStage, classify } = context;
  const summary = summarizeCalculations(stages);
  const total = stages.find((stage) => stage.id === totalId);
  if (!total)
    throw new Error('Missing total stage ' + totalId + ' for ' + file);
  const totalMatched = !isCalculationFinding(total);
  const rowProvenance = emptyProvenanceBreakdown();
  for (const stage of stages) {
    const kind = classify(stage.id);
    recordStageProvenance(rowProvenance, stage, kind);
    domain.counts[stage.status]++;
    const stat = (byStage[stage.id] ??= {
      counts: emptyCalculationCounts(),
      provenance: emptyProvenanceCountMap(),
      firstFinding: null,
    });
    stat.counts[stage.status]++;
    stat.provenance[kind]++;
    if (isCalculationFinding(stage))
      stat.firstFinding ??= { path: file, stage };
  }
  record(domain, summary.stages, summary.findings, rowProvenance);
  if (totalMatched && summary.findings) domain.matchingTotalWithFindings++;
  return {
    summary,
    totalMatched,
    byProvenance: rowProvenance,
    independentCoverage: copyIndependentCoverage(rowProvenance),
    stages,
  };
}

/**
 * Isolate the effect of rounding by holding the observed local allowance
 * fixed. This is a comparison of the whole unit's weight only. It cannot
 * certify overall legality or the separate per-suit rule. MegaMek 48fcb2f64
 * TestEntity.java:1078–1087 and TestInfantry.java:176–307.
 */
function roundingImpact(
  quantity: QuantityRow,
  construction: ReturnType<typeof observe>,
) {
  if (quantity.verifierClass === 'TestInfantry')
    return { status: 'inapplicable' } as const;
  const allowance = quantity.local?.probes?.overweightTolerance;
  if (
    typeof allowance !== 'number' ||
    !Number.isFinite(allowance) ||
    allowance < 0
  )
    return {
      status: 'unavailable',
      reason:
        quantity.local?.probes?.overweightToleranceGap ??
        'No measured overweight allowance',
    } as const;
  if (construction.summary.findings)
    return {
      status: 'unavailable',
      reason: construction.summary.firstFinding,
    } as const;

  const stage = (id: string) => construction.stages.find((s) => s.id === id);
  const design = stage('quantity.weightDesign')?.expected;
  const nativeWeight = stage('quantity.weightRounded')?.expected;
  const charge =
    stage('mass.local.charge') ??
    (quantity.verifierClass === 'TestProtoMek' ||
    quantity.verifierClass === 'TestBattleArmor'
      ? stage('mass.local.weightRounded')
      : stage('mass.local.weightExact'));
  const installed = charge?.actual;
  if (
    design == null ||
    design <= 0 ||
    nativeWeight == null ||
    nativeWeight < 0 ||
    installed == null
  )
    return {
      status: 'unavailable',
      reason: 'Incomplete or invalid mass',
    } as const;
  const local = assessWeightWithAllowance(
    installed,
    design,
    allowance,
    overweightContextForVerifier(quantity.verifierClass),
  );
  if (!Number.isFinite(local.excess))
    return {
      status: 'unavailable',
      reason: 'Invalid capacity comparison',
    } as const;
  return {
    status: 'compared',
    incrementTons: isKilogramVerifier(quantity.verifierClass, design)
      ? KILOGRAM_INCREMENT_TONS
      : TONNAGE_INCREMENT,
    allowance,
    design,
    nativeWeight,
    nativeOverweight: nativeWeight > design + allowance,
    allocated: local.allocated,
    remaining: local.remaining,
    localOverweight: local.overweight,
  } as const;
}

function emptyReport(provenance: INumericAuditInput['provenance']) {
  return {
    scope: 'unit-numeric-audit' as const,
    version: 1,
    ok: false,
    provenance,
    tonnageIncrement: TONNAGE_INCREMENT,
    kilogramIncrementTons: KILOGRAM_INCREMENT_TONS,
    ...totals(),
    construction: { ...domainTotals(), termCoverage: emptyTermCoverage() },
    rounding: {
      compared: 0,
      unavailable: 0,
      inapplicable: 0,
      changedVerdicts: 0,
      firstChangedPath: null as string | null,
    },
    battleValue: domainTotals(),
    byFamily: {} as Record<string, ReturnType<typeof totals>>,
    byStage: {} as Record<string, IStageStats>,
  };
}

function auditJoinedRow(
  row: IDeltaRow,
  weight: WeightRow,
  quantity: QuantityRow,
  summary: ReturnType<typeof emptyReport>,
) {
  const construction = observe(auditConstruction(weight, quantity), {
    file: row.path,
    totalId: 'mass.total',
    domain: summary.construction,
    byStage: summary.byStage,
    classify: (stageId) =>
      classifyConstructionStageProvenance(stageId, quantity.verifierClass),
  });
  recordTermCoverage(
    summary.construction.termCoverage,
    weight,
    quantity.verifierClass,
    construction.stages,
  );
  const rounding = roundingImpact(quantity, construction);
  summary.rounding[rounding.status]++;
  if (
    rounding.status === 'compared' &&
    rounding.localOverweight !== rounding.nativeOverweight
  ) {
    summary.rounding.changedVerdicts++;
    summary.rounding.firstChangedPath ??= row.path;
  }
  const battleValue = observe(auditBattleValue(row), {
    file: row.path,
    totalId: 'bv.total',
    domain: summary.battleValue,
    byStage: summary.byStage,
    classify: (stageId) =>
      classifyBattleValueStageProvenance(stageId, row.family),
  });
  const rowProvenance = emptyProvenanceBreakdown();
  mergeProvenanceBreakdown(rowProvenance, construction.byProvenance);
  mergeProvenanceBreakdown(rowProvenance, battleValue.byProvenance);
  const stages = construction.summary.stages + battleValue.summary.stages;
  const findings = construction.summary.findings + battleValue.summary.findings;
  record(summary, stages, findings, rowProvenance);
  record(
    (summary.byFamily[row.family] ??= totals()),
    stages,
    findings,
    rowProvenance,
  );
  return {
    path: row.path,
    sha256: row.sha256,
    sourceSha256: row.sourceSha256,
    family: row.family,
    verifierClass: quantity.verifierClass,
    referenceSource: weight.referenceSource,
    construction: { ...construction, rounding },
    battleValue,
  };
}

export function writeNumericAudit(
  input: INumericAuditInput,
  out: string,
): ReturnType<typeof emptyReport> {
  const { values, weights, quantities } = join(input);
  const summary = emptyReport(input.provenance);
  fs.mkdirSync(out, { recursive: true });
  const rows = path.join(out, 'numeric-audit-rows.jsonl');
  const report = path.join(out, 'numeric-audit-report.json');
  const suffix = '.' + randomUUID() + '.tmp';
  try {
    const fd = fs.openSync(rows + suffix, 'wx');
    try {
      for (const row of values.values()) {
        const weight = weights.get(row.path)!;
        const quantity = quantities.get(row.path)!;
        const recordRow = auditJoinedRow(row, weight, quantity, summary);
        fs.writeFileSync(fd, JSON.stringify(recordRow) + '\n');
      }
    } finally {
      fs.closeSync(fd);
    }
    summary.ok = summary.findings === 0;
    assertReportProvenanceInvariants(summary);
    fs.writeFileSync(report + suffix, JSON.stringify(summary, null, 2) + '\n', {
      flag: 'wx',
    });
    fs.renameSync(rows + suffix, rows);
    fs.renameSync(report + suffix, report);
    return summary;
  } finally {
    fs.rmSync(rows + suffix, { force: true });
    fs.rmSync(report + suffix, { force: true });
  }
}
