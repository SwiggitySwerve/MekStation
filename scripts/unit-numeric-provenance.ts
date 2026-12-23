/**
 * Single owner of stage provenance classification and sum-to-total accounting
 * invariants for the Phase 2 numerical audit (`scripts/unit-numeric-audit.ts`).
 *
 * Clearly separates live-production comparisons against pinned Java references
 * from audit-only/script-synthesized comparisons, reference-only Java
 * self-checks, verbatim projection/copy identities, and audit-script
 * reconstructions so self-checks never inflate independent coverage.
 *
 * @spec openspec/changes/harden-unit-and-combat-rules/specs/construction-rules-core/spec.md
 */
import {
  type CalculationStatus,
  emptyCalculationCounts,
  type ICalculationStage,
  isCalculationFinding,
} from '../packages/engine/src/utils/validation/calculationAudit';
import { FAMILIES } from './unit-bv-parity';
import { STAGE_KEYS } from './unit-numeric-bv-stages';

export const STAGE_PROVENANCE_KINDS = [
  'independent-production',
  'audit-only-comparison',
  'reference-only-java',
  'projection-copy-identity',
  'audit-only-reconstruction',
  'unclassified',
] as const;

export type StageProvenanceKind = (typeof STAGE_PROVENANCE_KINDS)[number];

const CALCULATION_STATUSES: readonly CalculationStatus[] = [
  'exact',
  'floating-point',
  'rounding',
  'different',
  'missing',
  'invalid',
];

/** Pinned MegaMek construction verifier classes mapped to live local owners. */
export const KNOWN_CONSTRUCTION_VERIFIERS: ReadonlySet<string> = new Set([
  'TestMek',
  'TestTank',
  'TestSupportVehicle',
  'TestAero',
  'TestSmallCraft',
  'TestAdvancedAerospace',
  'TestBattleArmor',
  'TestProtoMek',
  'TestInfantry',
]);

export const KNOWN_BV_FAMILIES: ReadonlySet<string> = new Set(FAMILIES);

/**
 * Families where `scripts/vehicle-aero-bv-delta.ts:124,140` assigns
 * `runtimeTotal: result.breakdown.final` verbatim from the same breakdown
 * already compared in `bv.total`, rather than invoking a distinct runtime adapter.
 */
export const COPY_RUNTIME_TOTAL_FAMILIES: ReadonlySet<string> = new Set([
  'battlearmor',
  'infantry',
]);

const CONSTRUCTION_JAVA_STAGES: ReadonlySet<string> = new Set([
  'mass.java.sum',
  'mass.java.weightExact',
  'mass.java.rounding',
  'mass.java.design',
]);

const BV_JAVA_STAGES: ReadonlySet<string> = new Set([
  'bv.reconstruct.java.defensiveValue',
  'bv.reconstruct.java.offensiveValue',
  'bv.reconstruct.java.baseBV',
  'bv.reconstruct.java.adjustedBV',
  'bv.reconstruct.java.total',
  'bv.ba.reconstruct.java.squad.averageBV',
  'bv.ba.reconstruct.java.squad.factor',
  'bv.ba.reconstruct.java.squad.baseBV',
]);

const BV_AUDIT_RECONSTRUCTION_STAGES: ReadonlySet<string> = new Set([
  'bv.join',
  'bv.reconstruct.ours.defensiveValue',
  'bv.reconstruct.ours.offensiveValue',
  'bv.reconstruct.ours.total',
  'bv.baseBV',
  'bv.baseBV.rounded',
  'bv.adjustedBV',
  'bv.ba.reconstruct.ours.squad.averageBV',
  'bv.ba.reconstruct.ours.squad.factor',
  'bv.ba.reconstruct.ours.squad.baseBV',
]);

const BV_PRODUCTION_EXACT_STAGES: ReadonlySet<string> = new Set([
  'bv.defensiveValue',
  'bv.offensiveValue',
  'bv.total',
  'bv.auxiliary.handlerTotal',
  'bv.ba.squad.strength',
  'bv.ba.squad.averageBV',
  'bv.ba.squad.factor',
]);

const BA_TROOPER_JAVA_RECONSTRUCT =
  /^bv\.ba\.trooper\.\d+\.reconstruct\.java\.(defensiveValue|offensiveValue|baseBV)$/;
const BA_TROOPER_OURS_RECONSTRUCT =
  /^bv\.ba\.trooper\.\d+\.reconstruct\.ours\.(defensiveValue|offensiveValue|baseBV)$/;
const BA_TROOPER_STAGE = /^bv\.ba\.trooper\.\d+\.stage\.(.+)$/;
const BA_TROOPER_AGGREGATE =
  /^bv\.ba\.trooper\.\d+\.(defensiveValue|offensiveValue|baseBV)$/;

export interface IProvenanceStats {
  stages: number;
  findings: number;
  counts: Record<CalculationStatus, number>;
}

export type ProvenanceBreakdown = Record<StageProvenanceKind, IProvenanceStats>;
export type ProvenanceCountMap = Record<StageProvenanceKind, number>;

export function emptyProvenanceStats(): IProvenanceStats {
  return { stages: 0, findings: 0, counts: emptyCalculationCounts() };
}

export function emptyProvenanceBreakdown(): ProvenanceBreakdown {
  return {
    'independent-production': emptyProvenanceStats(),
    'audit-only-comparison': emptyProvenanceStats(),
    'reference-only-java': emptyProvenanceStats(),
    'projection-copy-identity': emptyProvenanceStats(),
    'audit-only-reconstruction': emptyProvenanceStats(),
    unclassified: emptyProvenanceStats(),
  };
}

export function emptyProvenanceCountMap(): ProvenanceCountMap {
  return {
    'independent-production': 0,
    'audit-only-comparison': 0,
    'reference-only-java': 0,
    'projection-copy-identity': 0,
    'audit-only-reconstruction': 0,
    unclassified: 0,
  };
}

export function copyIndependentCoverage(
  byProvenance: Readonly<ProvenanceBreakdown>,
): IProvenanceStats {
  const source = byProvenance['independent-production'];
  return {
    stages: source.stages,
    findings: source.findings,
    counts: { ...source.counts },
  };
}

export function recordStageProvenance(
  byProvenance: ProvenanceBreakdown,
  stage: ICalculationStage,
  kind: StageProvenanceKind,
): void {
  const bucket = byProvenance[kind];
  bucket.stages++;
  bucket.counts[stage.status]++;
  if (isCalculationFinding(stage)) bucket.findings++;
}

export function mergeProvenanceBreakdown(
  target: ProvenanceBreakdown,
  source: Readonly<ProvenanceBreakdown>,
): void {
  for (const kind of STAGE_PROVENANCE_KINDS) {
    const dest = target[kind];
    const src = source[kind];
    dest.stages += src.stages;
    dest.findings += src.findings;
    for (const status of CALCULATION_STATUSES) {
      dest.counts[status] += src.counts[status];
    }
  }
}

/**
 * Classify one construction stage emitted by `scripts/unit-numeric-construction.ts`.
 * Never counts a self-check, verbatim copy, or audit-only helper as
 * `independent-production`.
 */
export function classifyConstructionStageProvenance(
  stageId: string,
  verifierClass: string,
): StageProvenanceKind {
  if (CONSTRUCTION_JAVA_STAGES.has(stageId)) return 'reference-only-java';

  if (
    stageId === 'mass.local.weightExact' ||
    stageId === 'mass.local.weightRounded'
  ) {
    return 'projection-copy-identity';
  }

  if (stageId === 'mass.verifierStructure') return 'audit-only-comparison';
  if (stageId === 'quantity.criticalSlots') return 'audit-only-comparison';

  if (
    stageId === 'mass.local.sum' ||
    stageId === 'mass.local.charge' ||
    stageId === 'mass.local.design' ||
    (stageId.startsWith('mass.subtotal.') &&
      stageId.length > 'mass.subtotal.'.length)
  ) {
    return 'audit-only-reconstruction';
  }

  // The local rounding check reapplies a formula to the local total. Only
  // the cross-reference quantity compares a production figure with Java.
  if (stageId === 'mass.local.rounding') {
    return KNOWN_CONSTRUCTION_VERIFIERS.has(verifierClass)
      ? 'audit-only-reconstruction'
      : 'unclassified';
  }

  if (
    (stageId.startsWith('mass.term.') &&
      stageId.length > 'mass.term.'.length) ||
    stageId === 'quantity.weightRounded' ||
    stageId === 'mass.total' ||
    stageId === 'quantity.weightExact' ||
    stageId === 'quantity.weightDesign' ||
    stageId === 'quantity.armorPoints' ||
    (stageId.startsWith('mass.group.') && stageId.length > 'mass.group.'.length)
  ) {
    return KNOWN_CONSTRUCTION_VERIFIERS.has(verifierClass)
      ? 'independent-production'
      : 'unclassified';
  }

  return 'unclassified';
}

/**
 * Classify one Battle Value stage emitted by `scripts/unit-numeric-bv*.ts`.
 * Never counts a Java reconstruction, audit-side local reconstruction, or
 * verbatim auxiliary copy as `independent-production`.
 */
export function classifyBattleValueStageProvenance(
  stageId: string,
  family: string,
): StageProvenanceKind {
  if (
    BV_JAVA_STAGES.has(stageId) ||
    BA_TROOPER_JAVA_RECONSTRUCT.test(stageId)
  ) {
    return 'reference-only-java';
  }

  if (
    BV_AUDIT_RECONSTRUCTION_STAGES.has(stageId) ||
    BA_TROOPER_OURS_RECONSTRUCT.test(stageId)
  ) {
    return 'audit-only-reconstruction';
  }

  if (stageId === 'bv.auxiliary.runtimeTotal') {
    if (COPY_RUNTIME_TOTAL_FAMILIES.has(family)) {
      return 'projection-copy-identity';
    }
    return KNOWN_BV_FAMILIES.has(family)
      ? 'independent-production'
      : 'unclassified';
  }

  if (!KNOWN_BV_FAMILIES.has(family)) return 'unclassified';

  if (BV_PRODUCTION_EXACT_STAGES.has(stageId)) {
    return 'independent-production';
  }

  if (stageId.startsWith('bv.stage.')) {
    const key = stageId.slice('bv.stage.'.length);
    return STAGE_KEYS.has(key) ? 'independent-production' : 'unclassified';
  }

  const trooperStage = BA_TROOPER_STAGE.exec(stageId);
  if (trooperStage) {
    return STAGE_KEYS.has(trooperStage[1])
      ? 'independent-production'
      : 'unclassified';
  }

  if (BA_TROOPER_AGGREGATE.test(stageId)) {
    return 'independent-production';
  }

  if (
    (stageId.startsWith('bv.detail.') &&
      stageId.length > 'bv.detail.'.length) ||
    (stageId.startsWith('bv.unexpectedDetail.') &&
      stageId.length > 'bv.unexpectedDetail.'.length)
  ) {
    return 'independent-production';
  }

  return 'unclassified';
}

export interface IProvenanceReportShape {
  readonly rows: number;
  readonly stages: number;
  readonly findings: number;
  readonly byProvenance: Readonly<ProvenanceBreakdown>;
  readonly independentCoverage: Readonly<IProvenanceStats>;
  readonly construction: {
    readonly rows: number;
    readonly stages: number;
    readonly findings: number;
    readonly counts: Readonly<Record<CalculationStatus, number>>;
    readonly byProvenance: Readonly<ProvenanceBreakdown>;
    readonly independentCoverage: Readonly<IProvenanceStats>;
    readonly termCoverage: {
      readonly reference: number;
      readonly compared: number;
      readonly grouped: number;
      readonly unavailable: number;
      readonly fullyComparedRows: number;
      readonly comparedProduction: number;
      readonly comparedAuditOnly: number;
      readonly comparedUnclassified: number;
      readonly fullyProductionComparedRows: number;
    };
  };
  readonly battleValue: {
    readonly rows: number;
    readonly stages: number;
    readonly findings: number;
    readonly counts: Readonly<Record<CalculationStatus, number>>;
    readonly byProvenance: Readonly<ProvenanceBreakdown>;
    readonly independentCoverage: Readonly<IProvenanceStats>;
  };
  readonly byFamily: Readonly<
    Record<
      string,
      {
        readonly rows: number;
        readonly stages: number;
        readonly findings: number;
        readonly byProvenance: Readonly<ProvenanceBreakdown>;
        readonly independentCoverage: Readonly<IProvenanceStats>;
      }
    >
  >;
  readonly byStage: Readonly<
    Record<
      string,
      {
        readonly counts: Readonly<Record<CalculationStatus, number>>;
        readonly provenance: Readonly<ProvenanceCountMap>;
      }
    >
  >;
}

function assertStatsEqual(
  actual: Readonly<IProvenanceStats>,
  expected: Readonly<IProvenanceStats>,
  label: string,
): void {
  if (
    actual.stages !== expected.stages ||
    actual.findings !== expected.findings
  ) {
    throw new Error(
      `Provenance mismatch in ${label}: independentCoverage (${actual.stages}/${actual.findings}) != independent-production (${expected.stages}/${expected.findings})`,
    );
  }
  for (const status of CALCULATION_STATUSES) {
    if (actual.counts[status] !== expected.counts[status]) {
      throw new Error(
        `Provenance status mismatch in ${label}.${status}: ${actual.counts[status]} != ${expected.counts[status]}`,
      );
    }
  }
}

function assertBreakdownSumsToTotal(
  byProvenance: Readonly<ProvenanceBreakdown>,
  independentCoverage: Readonly<IProvenanceStats>,
  expectedStages: number,
  expectedFindings: number,
  expectedCounts: Readonly<Record<CalculationStatus, number>> | null,
  label: string,
): void {
  let sumStages = 0;
  let sumFindings = 0;
  const sumCounts = emptyCalculationCounts();
  for (const kind of STAGE_PROVENANCE_KINDS) {
    const stat = byProvenance[kind];
    let statusTotal = 0;
    for (const status of CALCULATION_STATUSES) {
      statusTotal += stat.counts[status];
      sumCounts[status] += stat.counts[status];
    }
    const statusFindings =
      stat.counts.different + stat.counts.missing + stat.counts.invalid;
    if (statusTotal !== stat.stages || statusFindings !== stat.findings) {
      throw new Error(
        `Provenance internal sum mismatch in ${label}.${kind}: stages=${stat.stages} vs statusSum=${statusTotal}, findings=${stat.findings} vs statusFindings=${statusFindings}`,
      );
    }
    sumStages += stat.stages;
    sumFindings += stat.findings;
  }
  if (sumStages !== expectedStages || sumFindings !== expectedFindings) {
    throw new Error(
      `Provenance sum mismatch in ${label}: sum(byProvenance)=(${sumStages}/${sumFindings}) != total=(${expectedStages}/${expectedFindings})`,
    );
  }
  if (expectedCounts) {
    for (const status of CALCULATION_STATUSES) {
      if (sumCounts[status] !== expectedCounts[status]) {
        throw new Error(
          `Provenance status sum mismatch in ${label}.${status}: ${sumCounts[status]} != ${expectedCounts[status]}`,
        );
      }
    }
  }
  assertStatsEqual(
    independentCoverage,
    byProvenance['independent-production'],
    `${label}.independentCoverage`,
  );
}

/**
 * Internal accounting assertion verifying that provenance splits partition
 * every observed stage and finding cleanly across report, domains, families,
 * stages, and term coverage without double-counting or omitting any observation.
 */
export function assertReportProvenanceInvariants(
  report: IProvenanceReportShape,
): void {
  assertBreakdownSumsToTotal(
    report.construction.byProvenance,
    report.construction.independentCoverage,
    report.construction.stages,
    report.construction.findings,
    report.construction.counts,
    'construction',
  );
  assertBreakdownSumsToTotal(
    report.battleValue.byProvenance,
    report.battleValue.independentCoverage,
    report.battleValue.stages,
    report.battleValue.findings,
    report.battleValue.counts,
    'battleValue',
  );

  const combinedCounts = emptyCalculationCounts();
  for (const status of CALCULATION_STATUSES) {
    combinedCounts[status] =
      report.construction.counts[status] + report.battleValue.counts[status];
  }
  assertBreakdownSumsToTotal(
    report.byProvenance,
    report.independentCoverage,
    report.stages,
    report.findings,
    combinedCounts,
    'report',
  );

  if (
    report.construction.stages + report.battleValue.stages !==
    report.stages
  ) {
    throw new Error(
      `Domain stage sum mismatch: ${report.construction.stages} + ${report.battleValue.stages} != ${report.stages}`,
    );
  }
  if (
    report.construction.findings + report.battleValue.findings !==
    report.findings
  ) {
    throw new Error(
      `Domain finding sum mismatch: ${report.construction.findings} + ${report.battleValue.findings} != ${report.findings}`,
    );
  }
  for (const kind of STAGE_PROVENANCE_KINDS) {
    const expectedKindStages =
      report.construction.byProvenance[kind].stages +
      report.battleValue.byProvenance[kind].stages;
    const expectedKindFindings =
      report.construction.byProvenance[kind].findings +
      report.battleValue.byProvenance[kind].findings;
    if (
      report.byProvenance[kind].stages !== expectedKindStages ||
      report.byProvenance[kind].findings !== expectedKindFindings
    ) {
      throw new Error(
        `Domain provenance sum mismatch for ${kind}: ${report.byProvenance[kind].stages}/${report.byProvenance[kind].findings} != ${expectedKindStages}/${expectedKindFindings}`,
      );
    }
  }

  const familyKindStages = emptyProvenanceCountMap();
  let familyStages = 0;
  let familyFindings = 0;
  for (const [family, stats] of Object.entries(report.byFamily)) {
    assertBreakdownSumsToTotal(
      stats.byProvenance,
      stats.independentCoverage,
      stats.stages,
      stats.findings,
      null,
      `byFamily.${family}`,
    );
    familyStages += stats.stages;
    familyFindings += stats.findings;
    for (const kind of STAGE_PROVENANCE_KINDS) {
      familyKindStages[kind] += stats.byProvenance[kind].stages;
    }
  }
  if (familyStages !== report.stages || familyFindings !== report.findings) {
    throw new Error(
      `Family sum mismatch: (${familyStages}/${familyFindings}) != (${report.stages}/${report.findings})`,
    );
  }
  for (const kind of STAGE_PROVENANCE_KINDS) {
    if (familyKindStages[kind] !== report.byProvenance[kind].stages) {
      throw new Error(
        `Family provenance sum mismatch for ${kind}: ${familyKindStages[kind]} != ${report.byProvenance[kind].stages}`,
      );
    }
  }

  const stageKindTotals = emptyProvenanceCountMap();
  for (const [stageId, stat] of Object.entries(report.byStage)) {
    let statusSum = 0;
    for (const status of CALCULATION_STATUSES) {
      statusSum += stat.counts[status];
    }
    let provenanceSum = 0;
    for (const kind of STAGE_PROVENANCE_KINDS) {
      provenanceSum += stat.provenance[kind];
      stageKindTotals[kind] += stat.provenance[kind];
    }
    if (provenanceSum !== statusSum) {
      throw new Error(
        `byStage provenance sum mismatch for ${stageId}: ${provenanceSum} != ${statusSum}`,
      );
    }
  }
  for (const kind of STAGE_PROVENANCE_KINDS) {
    if (stageKindTotals[kind] !== report.byProvenance[kind].stages) {
      throw new Error(
        `byStage provenance total mismatch for ${kind}: ${stageKindTotals[kind]} != ${report.byProvenance[kind].stages}`,
      );
    }
  }

  const tc = report.construction.termCoverage;
  if (tc.compared + tc.grouped + tc.unavailable !== tc.reference) {
    throw new Error(
      `termCoverage sum mismatch: ${tc.compared} + ${tc.grouped} + ${tc.unavailable} != ${tc.reference}`,
    );
  }
  if (
    tc.comparedProduction + tc.comparedAuditOnly + tc.comparedUnclassified !==
    tc.compared
  ) {
    throw new Error(
      `termCoverage provenance sum mismatch: ${tc.comparedProduction} + ${tc.comparedAuditOnly} + ${tc.comparedUnclassified} != ${tc.compared}`,
    );
  }
  if (
    tc.fullyProductionComparedRows < 0 ||
    tc.fullyProductionComparedRows > tc.fullyComparedRows ||
    tc.fullyComparedRows > report.construction.rows
  ) {
    throw new Error(
      `termCoverage row bound mismatch: fullyProductionComparedRows=${tc.fullyProductionComparedRows}, fullyComparedRows=${tc.fullyComparedRows}, rows=${report.construction.rows}`,
    );
  }
}
