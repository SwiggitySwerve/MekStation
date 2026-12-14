import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import definitions from '../megameklab-conversion/java-reference/bv-stages.json';
import { buildDeltaReport, type IComputedRow } from '../unit-bv-parity';
import { buildQuantityReport } from '../unit-construction-quantities';
import { buildWeightReport } from '../unit-construction-weights';
import {
  writeNumericAudit,
  type INumericAuditInput,
} from '../unit-numeric-audit';

const digest = 'a'.repeat(64);
const expectedFamilies = ['vehicles'];
function data(
  displace = false,
  {
    exact = 20,
    rounded = 20,
    design = 20,
    allowance = 0,
    verifierClass = 'TestTank',
    chargedTotal = undefined as number | undefined,
  } = {},
): INumericAuditInput {
  const model = { path: 'vehicles/specimen.blk', sha256: digest };
  const terms = {
    ...Object.fromEntries(
      Object.entries(definitions).map(([key, [, , op]]) => [
        key,
        op === '*' ? 1 : 0,
      ]),
    ),
    armorBV: 60,
    weaponBV: 40,
  };
  const components = {
    getWeightEngine: exact * 0.75,
    getWeightArmor: exact * 0.25,
  };
  const local: IComputedRow = {
    ...model,
    figure: {
      total: 100,
      defensive: 60,
      offensive: 40,
      terms: displace ? { ...terms, armorBV: 59, structureBV: 1 } : terms,
    },
    constructionWeights: {
      terms: displace
        ? { getWeightEngine: 14.99, getWeightArmor: 5.01 }
        : components,
      total: exact,
      roundedTotal: rounded,
      chargedTotal,
    },
    constructionQuantities: {
      values: {
        weightExact: exact,
        weightDesign: design,
        weightRounded: rounded,
        armorPoints: 80,
        criticalSlots: 30,
      },
      gaps: {},
      probes: { overweightTolerance: allowance },
    },
  };
  const reference = {
    ...model,
    concreteFamily: 'Tank',
    battleValue: {
      terms,
      total: 100,
      aggregates: {
        defensiveValue: 60,
        offensiveValue: 40,
        baseBV: 100,
        adjustedBV: 100,
      },
    },
    construction: {
      valid: true,
      verifierClass,
      weightTerms: components,
      weightTotal: exact,
      verifierQuantities: {
        weightExact: { unit: 't', value: exact },
        weightRounded: { unit: 't', value: rounded },
        weightDesign: { unit: 't', value: design },
        armorPoints: { unit: 'points', value: 80 },
        criticalSlots: { unit: 'slots', value: 30 },
      },
    },
  };
  return {
    expectedFamilies,
    provenance: {
      referenceSha256: digest,
      extraInputSha256: null,
      convertedSha256: 'b'.repeat(64),
      referenceIdentity: {
        megamekCommit: 'c'.repeat(40),
        verifierConfigSha256: 'd'.repeat(64),
      },
    },
    battleValues: buildDeltaReport([local], [reference], expectedFamilies, true)
      .rows,
    weights: buildWeightReport([local], [reference], expectedFamilies).rows,
    quantities: buildQuantityReport([local], [reference], expectedFamilies)
      .rows,
  };
}

let temp: string;
beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'numeric-design-'));
});
afterEach(() => {
  fs.rmSync(temp, { recursive: true, force: true });
});
function read(file: string) {
  return JSON.parse(fs.readFileSync(path.join(temp, file), 'utf8'));
}

test('writes both domains for each verified path and records origins and stage counts', () => {
  const input = data();
  const summary = writeNumericAudit(input, temp);
  expect(summary).toMatchObject({
    ok: true,
    rows: 1,
    tonnageIncrement: 0.01,
    kilogramIncrementTons: 0.001,
    provenance: input.provenance,
    byFamily: { vehicles: { rows: 1, findings: 0 } },
  });
  expect(summary.byStage['mass.local.sum'].counts.exact).toBe(1);
  expect(summary.byStage['bv.total'].counts.exact).toBe(1);
  expect(read('numeric-audit-report.json')).toEqual(summary);
  const row = read('numeric-audit-rows.jsonl');
  expect(row).toMatchObject({
    path: input.weights[0].path,
    sha256: digest,
    family: 'vehicles',
    verifierClass: 'TestTank',
    referenceSource: 'primary',
    construction: { summary: { findings: 0, firstFinding: null } },
    battleValue: { summary: { findings: 0, firstFinding: null } },
  });
  expect(row.construction.stages).toContainEqual(
    expect.objectContaining({
      id: 'mass.local.sum',
      inputs: { getWeightEngine: 15, getWeightArmor: 5 },
    }),
  );
  expect(row.battleValue.stages).toContainEqual(
    expect.objectContaining({ id: 'bv.total', expected: 100, actual: 100 }),
  );
});

test.each([
  // MegaMek 48fcb2f64 TestEntity.java:993–1003,1078–1087. A fixed
  // allowance isolates the rounding effect from a settings difference.
  [49.75, 50, 0, 49.75, 0.25, false, false],
  [50.0004, 50, 0, 50, 0, false, false],
  [50.004, 50.5, 0, 50, 0, true, false],
  [50.005, 50.5, 0, 50.01, -0.01, true, true],
  [50.25, 50.5, 0.25, 50.25, -0.25, true, false],
])(
  'isolates rounding on %s tons at a fixed allowance',
  (
    exact,
    rounded,
    allowance,
    allocated,
    remaining,
    nativeOverweight,
    localOverweight,
  ) => {
    const input = data(false, { exact, rounded, design: 50, allowance });
    const report = writeNumericAudit(input, temp);
    expect(report.ok).toBe(true);
    const changed = Number(nativeOverweight !== localOverweight);
    expect(report).toMatchObject({
      rounding: { compared: 1, changedVerdicts: changed, unavailable: 0 },
    });
    expect(
      read('numeric-audit-rows.jsonl').construction.rounding,
    ).toMatchObject({
      status: 'compared',
      incrementTons: 0.01,
      allowance,
      design: 50,
      nativeWeight: rounded,
      allocated,
      remaining,
      nativeOverweight,
      localOverweight,
    });
  },
);

test('compares the small support kg charge against its original design before display rounding', () => {
  const input = data(false, {
    verifierClass: 'TestSupportVehicle',
    design: 4.999,
    exact: 4.999001,
    rounded: 5,
    chargedTotal: 5,
  });
  const report = writeNumericAudit(input, temp);
  expect(report.rounding).toMatchObject({
    compared: 1,
    changedVerdicts: 0,
    firstChangedPath: null,
  });
  expect(read('numeric-audit-rows.jsonl').construction.rounding).toMatchObject({
    design: 4.999,
    incrementTons: 0.001,
    nativeWeight: 5,
    allocated: 5,
    remaining: -0.001,
    nativeOverweight: true,
    localOverweight: true,
  });
});

test('a light combat vehicle does not acquire the small support exception', () => {
  const input = data(false, {
    verifierClass: 'TestTank',
    design: 4.999,
    exact: 5,
    rounded: 5,
  });
  const report = writeNumericAudit(input, temp);
  expect(report.rounding).toMatchObject({
    compared: 1,
    changedVerdicts: 1,
    firstChangedPath: 'vehicles/specimen.blk',
  });
  expect(read('numeric-audit-rows.jsonl').construction.rounding).toMatchObject({
    incrementTons: 0.01,
    remaining: 0,
    nativeOverweight: true,
    localOverweight: false,
  });
});

test('does not claim a comparison without a measured allowance or for infantry', () => {
  const input = data();
  const q = input.quantities[0];
  if (!q.local) throw Error('Missing control');
  delete q.local.probes;
  expect(writeNumericAudit(input, temp)).toMatchObject({
    rounding: { unavailable: 1, compared: 0 },
  });
  q.verifierClass = 'TestInfantry';
  expect(writeNumericAudit(input, temp)).toMatchObject({
    rounding: { inapplicable: 1, unavailable: 0, compared: 0 },
  });
});

test('separates individually compared terms from group-only coverage and missing observations', () => {
  const input = data();
  const weight = input.weights[0];
  expect(writeNumericAudit(input, temp).construction).toMatchObject({
    termCoverage: {
      reference: 2,
      compared: 2,
      grouped: 0,
      unavailable: 0,
      fullyComparedRows: 1,
    },
  });
  weight.local = {
    terms: {},
    total: 20,
    roundedTotal: 20,
    groups: {
      installed: { members: weight.terms.map((t) => t.key), ours: 20 },
    },
  };
  expect(writeNumericAudit(input, temp).construction).toMatchObject({
    termCoverage: {
      reference: 2,
      compared: 0,
      grouped: 2,
      unavailable: 0,
      fullyComparedRows: 0,
    },
  });
  weight.local = {
    terms: { getWeightEngine: 15 },
    total: 20,
    roundedTotal: 20,
  };
  weight.terms[1] = { ...weight.terms[1], ours: null, status: 'missing-local' };
  expect(writeNumericAudit(input, temp).construction).toMatchObject({
    termCoverage: {
      reference: 2,
      compared: 1,
      grouped: 0,
      unavailable: 1,
      fullyComparedRows: 0,
    },
  });
});

test('calls out a matching final mass and BV when earlier stages differ', () => {
  const input = data(true);
  const summary = writeNumericAudit(input, temp);
  expect(summary).toMatchObject({
    ok: false,
    rows: 1,
    rowsWithFindings: 1,
    byFamily: { vehicles: { rowsWithFindings: 1 } },
    construction: {
      matchingTotalWithFindings: 1,
      termCoverage: { compared: 2, fullyComparedRows: 1 },
    },
    battleValue: { matchingTotalWithFindings: 1 },
  });
  expect(summary.byStage['mass.term.getWeightEngine'].firstFinding?.path).toBe(
    input.weights[0].path,
  );
  const row = read('numeric-audit-rows.jsonl');
  expect(row.construction.summary).toMatchObject({
    firstFinding: 'mass.term.getWeightEngine',
    findings: 2,
  });
  expect(row.battleValue.summary.firstFinding).toContain('armorBV');
  expect(row.battleValue.totalMatched).toBe(true);
});

test('joins by path independent of row ordering and never reuses one design for another', () => {
  const first = data();
  const second = data(true);
  const extra = {
    path: 'vehicles/another.blk',
    sha256: 'e'.repeat(64),
    sourceSha256: 'e'.repeat(64),
  };
  const report = writeNumericAudit(
    {
      ...first,
      battleValues: [
        ...first.battleValues,
        { ...second.battleValues[0], ...extra },
      ],
      weights: [{ ...second.weights[0], ...extra }, ...first.weights],
      quantities: [{ ...second.quantities[0], ...extra }, ...first.quantities],
    },
    temp,
  );
  expect(report.rows).toBe(2);
  expect(report.rowsWithFindings).toBe(1);
  expect(report.byStage['mass.term.getWeightArmor'].firstFinding?.path).toBe(
    extra.path,
  );
  expect(
    fs
      .readFileSync(path.join(temp, 'numeric-audit-rows.jsonl'), 'utf8')
      .trim()
      .split('\n'),
  ).toHaveLength(2);
});

test.each(['weights', 'quantities', 'battleValues'] as const)(
  'refuses unjoined, duplicate, missing or conflicting %s evidence before emitting traces',
  (key) => {
    const input = data();
    const rows = input[key];
    for (const changed of [
      [],
      [...rows, ...rows],
      ...[
        { sha256: 'b'.repeat(64) },
        { sourceSha256: null },
        { joined: false },
        { family: 'infantry' },
        { path: 'vehicles/b.blk' },
      ].map((change) => [{ ...rows[0], ...change }]),
    ]) {
      expect(() =>
        writeNumericAudit({ ...input, [key]: changed }, temp),
      ).toThrow(/identity|duplicate|coverage/i);
    }
    expect(fs.readdirSync(temp)).toEqual([]);
  },
);

test('refuses to claim success for omitted families or an empty input', () => {
  const input = data();
  expect(() =>
    writeNumericAudit({ ...input, expectedFamilies: undefined }, temp),
  ).toThrow(/coverage/);
  expect(() =>
    writeNumericAudit(
      {
        ...input,
        weights: [],
        quantities: [],
        battleValues: [],
        expectedFamilies: [],
      },
      temp,
    ),
  ).toThrow(/coverage/);
});

test('splits provenance counts across report, domains, families, stages, and rows without counting self-checks as independent coverage', () => {
  // The rounded vehicle mass is a separate production measurement.
  const tankInput = data(false, {
    verifierClass: 'TestTank',
    exact: 20,
    rounded: 20,
    design: 20,
  });
  const tankSummary = writeNumericAudit(tankInput, temp);
  expect(tankSummary.ok).toBe(true);

  const sumStages = (
    byProv: Record<string, { readonly stages: number }>,
  ): number =>
    Object.values(byProv).reduce((acc, item) => acc + item.stages, 0);

  expect(sumStages(tankSummary.byProvenance)).toBe(tankSummary.stages);
  expect(sumStages(tankSummary.construction.byProvenance)).toBe(
    tankSummary.construction.stages,
  );
  expect(sumStages(tankSummary.battleValue.byProvenance)).toBe(
    tankSummary.battleValue.stages,
  );
  expect(tankSummary.independentCoverage).toEqual(
    tankSummary.byProvenance['independent-production'],
  );
  expect(tankSummary.construction.independentCoverage).toEqual(
    tankSummary.construction.byProvenance['independent-production'],
  );
  expect(tankSummary.battleValue.independentCoverage).toEqual(
    tankSummary.battleValue.byProvenance['independent-production'],
  );

  // Construction breakdown for 1 TestTank row with 2 live terms:
  // The two terms, total, exact, rounded, design and armor are compared
  // against production. Only the slot count comes from the audit adapter.
  // Both sums and rounding reconstructions remain separate from comparisons.
  // total = 15
  expect(tankSummary.construction.stages).toBe(15);
  expect(
    tankSummary.construction.byProvenance['independent-production'].stages,
  ).toBe(7);
  expect(
    tankSummary.construction.byProvenance['audit-only-comparison'].stages,
  ).toBe(1);
  expect(
    tankSummary.construction.byProvenance['reference-only-java'].stages,
  ).toBe(3);
  expect(
    tankSummary.construction.byProvenance['projection-copy-identity'].stages,
  ).toBe(2);
  expect(
    tankSummary.construction.byProvenance['audit-only-reconstruction'].stages,
  ).toBe(2);
  expect(tankSummary.construction.byProvenance.unclassified.stages).toBe(0);
  expect(tankSummary.construction.termCoverage).toMatchObject({
    reference: 2,
    compared: 2,
    comparedProduction: 2,
    comparedAuditOnly: 0,
    comparedUnclassified: 0,
    fullyComparedRows: 1,
    fullyProductionComparedRows: 1,
  });

  // BV breakdown for 1 vehicle row (no BA, no auxiliary totals, no detail terms):
  // independent-production: 14 bv.stage.* + defensiveValue + offensiveValue + total = 17
  // reference-only-java: 5 bv.reconstruct.java.* = 5
  // audit-only-reconstruction: 3 bv.reconstruct.ours.* + baseBV + baseBV.rounded + adjustedBV = 6
  // total = 28
  expect(tankSummary.battleValue.stages).toBe(28);
  expect(
    tankSummary.battleValue.byProvenance['independent-production'].stages,
  ).toBe(17);
  expect(
    tankSummary.battleValue.byProvenance['reference-only-java'].stages,
  ).toBe(5);
  expect(
    tankSummary.battleValue.byProvenance['audit-only-reconstruction'].stages,
  ).toBe(6);
  expect(
    tankSummary.battleValue.byProvenance['projection-copy-identity'].stages,
  ).toBe(0);
  expect(
    tankSummary.battleValue.byProvenance['audit-only-comparison'].stages,
  ).toBe(0);
  expect(tankSummary.battleValue.byProvenance.unclassified.stages).toBe(0);

  // Per-stage provenance sums match per-stage status counts.
  expect(
    tankSummary.byStage['mass.java.sum'].provenance['reference-only-java'],
  ).toBe(1);
  expect(
    tankSummary.byStage['mass.local.weightExact'].provenance[
      'projection-copy-identity'
    ],
  ).toBe(1);
  expect(
    tankSummary.byStage['mass.local.rounding'].provenance[
      'audit-only-reconstruction'
    ],
  ).toBe(1);
  expect(
    tankSummary.byStage['quantity.weightRounded'].provenance[
      'independent-production'
    ],
  ).toBe(1);
  expect(
    tankSummary.byStage['quantity.criticalSlots'].provenance[
      'audit-only-comparison'
    ],
  ).toBe(1);
  expect(
    tankSummary.byStage['bv.reconstruct.java.total'].provenance[
      'reference-only-java'
    ],
  ).toBe(1);
  expect(
    tankSummary.byStage['bv.baseBV'].provenance['audit-only-reconstruction'],
  ).toBe(1);

  // Row JSONL retains per-row provenance splits.
  const row = read('numeric-audit-rows.jsonl');
  expect(row.construction.byProvenance['independent-production'].stages).toBe(
    7,
  );
  expect(row.construction.independentCoverage.stages).toBe(7);
  expect(row.battleValue.byProvenance['independent-production'].stages).toBe(
    17,
  );
  expect(row.battleValue.independentCoverage.stages).toBe(17);
});

test('reports a live Mech mass disagreement separately from a failed Java self-check and audit structure comparison', () => {
  const model = { path: 'meks/probe.mtf', sha256: digest };
  const bvTerms = {
    ...Object.fromEntries(
      Object.entries(definitions).map(([key, [, , op]]) => [
        key,
        op === '*' ? 1 : 0,
      ]),
    ),
    armorBV: 60,
    weaponBV: 40,
  };
  const mechTerms = {
    getWeightEngine: 15,
    getWeightWeapon: 5,
  };
  const mechLocal: IComputedRow = {
    ...model,
    runtimeTotal: 100,
    figure: { total: 100, defensive: 60, offensive: 40, terms: bvTerms },
    constructionWeights: {
      terms: mechTerms,
      total: 20,
      roundedTotal: 20,
      verifierStructure: 99,
    },
    constructionQuantities: {
      values: {
        weightExact: 20,
        weightDesign: 20,
        weightRounded: 20,
        armorPoints: 80,
        criticalSlots: 78,
      },
      gaps: {},
      probes: { overweightTolerance: 0 },
    },
  };
  const mechRef = {
    ...model,
    concreteFamily: 'BipedMek',
    battleValue: {
      terms: bvTerms,
      total: 100,
      aggregates: {
        defensiveValue: 60,
        offensiveValue: 40,
        baseBV: 100,
        adjustedBV: 100,
      },
    },
    construction: {
      valid: true,
      verifierClass: 'TestMek',
      weightTerms: mechTerms,
      weightTotal: 20,
      verifierQuantities: {
        weightExact: { value: 20, unit: 't' },
        // Corrupt Java weightRounded to force a Java-only self-check failure (mass.java.rounding)
        // and an independent-production failure (quantity.weightRounded).
        weightRounded: { value: 20.5, unit: 't' },
        weightDesign: { value: 20, unit: 't' },
        armorPoints: { value: 80, unit: 'points' },
        criticalSlots: { value: 78, unit: 'slots' },
      },
    },
  };
  // Pair with a clean TestSupportVehicle row whose rounding IS live production.
  const supportInput = data(false, {
    verifierClass: 'TestSupportVehicle',
    exact: 4.999,
    rounded: 4.999,
    design: 4.999,
    chargedTotal: 4.999,
  });
  const combined: INumericAuditInput = {
    expectedFamilies: ['battlemechs', 'vehicles'],
    provenance: supportInput.provenance,
    battleValues: [
      ...buildDeltaReport([mechLocal], [mechRef], ['battlemechs'], true).rows,
      ...supportInput.battleValues,
    ],
    weights: [
      ...buildWeightReport([mechLocal], [mechRef], ['battlemechs']).rows,
      ...supportInput.weights,
    ],
    quantities: [
      ...buildQuantityReport([mechLocal], [mechRef], ['battlemechs']).rows,
      ...supportInput.quantities,
    ],
  };

  const summary = writeNumericAudit(combined, temp);
  // Existing measured failures are strictly preserved.
  expect(summary.ok).toBe(false);
  expect(summary.rowsWithFindings).toBe(1);
  expect(
    summary.construction.byProvenance['reference-only-java'].findings,
  ).toBe(1);
  expect(
    summary.construction.byProvenance['audit-only-comparison'].findings,
  ).toBe(1);
  expect(summary.independentCoverage.findings).toBe(1);
  expect(summary.construction.independentCoverage.findings).toBe(1);
  expect(summary.byStage['quantity.weightRounded'].provenance).toMatchObject({
    'audit-only-comparison': 0,
    'independent-production': 2,
  });
  expect(summary.byStage['mass.local.rounding'].provenance).toMatchObject({
    'projection-copy-identity': 0,
    'audit-only-reconstruction': 2,
  });
  // battlemechs runtimeTotal is independent-production (distinct bvAdapter.calculateUnitBV)
  expect(summary.byStage['bv.auxiliary.runtimeTotal'].provenance).toMatchObject(
    {
      'independent-production': 1,
      'projection-copy-identity': 0,
    },
  );
  // Both the BattleMech and support vehicle owners now publish all four terms.
  expect(summary.construction.termCoverage).toMatchObject({
    reference: 4,
    compared: 4,
    comparedProduction: 4,
    comparedAuditOnly: 0,
    comparedUnclassified: 0,
    fullyComparedRows: 2,
    fullyProductionComparedRows: 2,
  });
});

test('marks unknown verifierClass stages as unclassified without adding a new gate or inflating independentCoverage', () => {
  const input = data(false, { verifierClass: 'UnknownVerifier' });
  const summary = writeNumericAudit(input, temp);
  expect(summary.construction.byProvenance.unclassified.stages).toBeGreaterThan(
    0,
  );
  expect(summary.construction.independentCoverage.stages).toBe(0);
  expect(summary.construction.termCoverage).toMatchObject({
    reference: 2,
    compared: 2,
    comparedProduction: 0,
    comparedAuditOnly: 0,
    comparedUnclassified: 2,
    fullyComparedRows: 1,
    fullyProductionComparedRows: 0,
  });
});

test('separates BV auxiliary runtimeTotal copy identity on infantry from distinct runtimeTotal on battlemechs', () => {
  const bvTerms = {
    ...Object.fromEntries(
      Object.entries(definitions).map(([key, [, , op]]) => [
        key,
        op === '*' ? 1 : 0,
      ]),
    ),
    armorBV: 60,
    weaponBV: 40,
  };
  const mechModel = { path: 'meks/runtime-probe.mtf', sha256: digest };
  const infModel = {
    path: 'infantry/runtime-probe.blk',
    sha256: 'e'.repeat(64),
  };

  const mechLocal: IComputedRow = {
    ...mechModel,
    runtimeTotal: 100,
    figure: { total: 100, defensive: 60, offensive: 40, terms: bvTerms },
    constructionWeights: {
      terms: { getWeightEngine: 20 },
      total: 20,
      roundedTotal: 20,
    },
    constructionQuantities: {
      values: {
        weightExact: 20,
        weightDesign: 20,
        weightRounded: 20,
        armorPoints: 40,
        criticalSlots: 78,
      },
      gaps: {},
      probes: { overweightTolerance: 0 },
    },
  };
  const mechRef = {
    ...mechModel,
    concreteFamily: 'BipedMek',
    battleValue: {
      terms: bvTerms,
      total: 100,
      aggregates: {
        defensiveValue: 60,
        offensiveValue: 40,
        baseBV: 100,
        adjustedBV: 100,
      },
    },
    construction: {
      valid: true,
      verifierClass: 'TestMek',
      weightTerms: { getWeightEngine: 20 },
      weightTotal: 20,
      verifierQuantities: {
        weightExact: { value: 20, unit: 't' },
        weightRounded: { value: 20, unit: 't' },
        weightDesign: { value: 20, unit: 't' },
        armorPoints: { value: 40, unit: 'points' },
        criticalSlots: { value: 78, unit: 'slots' },
      },
    },
  };

  const infLocal: IComputedRow = {
    ...infModel,
    runtimeTotal: 100,
    handlerTotal: 100,
    figure: { total: 100, defensive: 60, offensive: 40, terms: bvTerms },
    constructionWeights: {
      terms: { 'trooper.base': 1.5 },
      total: 1.5,
      roundedTotal: 1.5,
      chargedTotal: 1.5,
    },
    constructionQuantities: {
      values: {
        weightExact: 1.5,
        weightDesign: 1.5,
        weightRounded: 1.5,
        armorPoints: 0,
        criticalSlots: 40,
      },
      gaps: {},
    },
  };
  const infRef = {
    ...infModel,
    concreteFamily: 'Infantry',
    battleValue: {
      terms: bvTerms,
      total: 100,
      aggregates: {
        defensiveValue: 60,
        offensiveValue: 40,
        baseBV: 100,
        adjustedBV: 100,
      },
    },
    construction: {
      valid: true,
      verifierClass: 'TestInfantry',
      weightTerms: { 'trooper.base': 1.5 },
      weightTotal: 1.5,
      verifierQuantities: {
        weightExact: { value: 1.5, unit: 't' },
        weightRounded: { value: 1.5, unit: 't' },
        weightDesign: { value: 1.5, unit: 't' },
        armorPoints: { value: 0, unit: 'points' },
        criticalSlots: { value: 40, unit: 'slots' },
      },
    },
  };

  const base = data();
  const summary = writeNumericAudit(
    {
      expectedFamilies: ['battlemechs', 'infantry'],
      provenance: base.provenance,
      battleValues: buildDeltaReport(
        [mechLocal, infLocal],
        [mechRef, infRef],
        ['battlemechs', 'infantry'],
        true,
      ).rows,
      weights: buildWeightReport(
        [mechLocal, infLocal],
        [mechRef, infRef],
        ['battlemechs', 'infantry'],
      ).rows,
      quantities: buildQuantityReport(
        [mechLocal, infLocal],
        [mechRef, infRef],
        ['battlemechs', 'infantry'],
      ).rows,
    },
    temp,
  );

  expect(summary.ok).toBe(true);
  expect(summary.byStage['bv.auxiliary.runtimeTotal'].provenance).toMatchObject(
    {
      'independent-production': 1,
      'projection-copy-identity': 1,
    },
  );
  expect(summary.byStage['bv.auxiliary.handlerTotal'].provenance).toMatchObject(
    {
      'independent-production': 1,
      'projection-copy-identity': 0,
    },
  );
  expect(
    summary.byStage['mass.java.design'].provenance['reference-only-java'],
  ).toBe(1);
  expect(
    summary.byStage['mass.local.design'].provenance[
      'audit-only-reconstruction'
    ],
  ).toBe(1);
  expect(
    summary.byStage['mass.local.charge'].provenance[
      'audit-only-reconstruction'
    ],
  ).toBe(1);
});
