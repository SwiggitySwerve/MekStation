import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  coreDeriverSha,
  familyDeriverSha,
  parseFactsMeta,
} from '../lib/runtime-parity/facts-provenance.mjs';
import { parseFacts } from '../lib/runtime-parity/facts.mjs';
import {
  main as gateMain,
  parseBaseline,
} from '../lib/runtime-parity/gate.mjs';
import { saveDrift, viewDrift } from '../lib/runtime-parity/lens-laws.cjs';
import {
  parseRows,
  serializeRows,
  validateReceipt,
} from '../lib/runtime-parity/rows.mjs';
import { checkLawControl } from './law-control.cjs';
import { capturedToRow, summarize } from './report.mjs';
import { main } from './run.mjs';

const hex = (c, n = 64) => c.repeat(n);
const cell = (slot, text = 'Foo') => ({ location: 'Center Torso', slot, text });
const observation = (bv, extra = {}) => ({
  observed: {
    bv,
    validity: 'valid',
    weight: 50,
    allocatedWeight: 50,
    mp: { walk: 4, run: 6, jump: 0 },
    ...extra,
  },
  terms: { armorBV: 360 },
  issues: [],
});
/** What the capture records from the diagnostics hook: the store's entries with attribution, and armor. */
const lossOf = (
  residual,
  { settled = true, unknown = false, armor = null } = {},
) => ({
  settled,
  lossTrackingUnknown: unknown,
  noticeBefore: unknown
    ? null
    : residual.map((c) => ({
        ...c,
        bucket: 'o3a',
        effectId: 'effect-1',
        kind: 'armor_structure',
        responsibility: 'o3a',
      })),
  armorSaveLoss: armor !== null,
  armorSaveLossSourceType: armor,
});
/** The reopened store's facts: `entries` cells, under noticeAfter. */
const lossAfterOf = ({
  entries = 0,
  settled = true,
  unknown = false,
  armor = null,
} = {}) => ({
  settled,
  lossTrackingUnknown: unknown,
  noticeAfter: unknown
    ? null
    : Array.from({ length: entries }, (_, i) => ({
        ...cell(20 + i),
        bucket: 'o3b',
        effectId: 'effect-2',
        kind: 'electronics',
        responsibility: 'o3b',
      })),
  armorSaveLoss: armor !== null,
  armorSaveLossSourceType: armor,
});
const record = (
  id,
  {
    before = 1000,
    after = 1000,
    beforeExtra,
    afterExtra,
    lost = [],
    equal = true,
    mounts = {},
    loss = {},
    saveLoss,
    lossAfter = {},
  } = {},
) => ({
  unitId: id,
  family: 'battlemechs',
  path: `meks/${id}.mtf`,
  sha256: hex('a'),
  catalog: {
    path: `public/data/units/battlemechs/x/${id}.json`,
    blob: hex('1', 40),
  },
  error: null,
  infrastructure: false,
  before: observation(before, beforeExtra),
  after: observation(after, afterExtra),
  lostCells: lost,
  tokenChanges: [],
  rawIdentityLosses: lost.map(({ location, slot, text }) => ({
    location,
    slot,
    text,
  })),
  noticeResidual: {
    residual: equal
      ? lost
          .filter((c) => c.identity === 'non-system')
          .map(({ location, slot, text }) => ({ location, slot, text }))
      : [],
    noticeOnly: [],
    roundTripOnly: equal
      ? []
      : lost
          .filter((c) => c.identity === 'non-system')
          .map(({ location, slot, text }) => ({ location, slot, text })),
    equal,
    reopenedResidualCells: lossAfter.unknown ? 0 : (lossAfter.entries ?? 0),
  },
  saveLossAfter: lossAfterOf(lossAfter),
  loadedMountLosses: [],
  changedLoadedMounts: [],
  addedLoadedMounts: [],
  documentLosses: [],
  saveDrift: [],
  viewDrift: [],
  saveLoss:
    saveLoss ??
    lossOf(
      equal
        ? lost
            .filter((c) => c.identity === 'non-system')
            .map(({ location, slot, text }) => ({ location, slot, text }))
        : [],
      loss,
    ),
  ...mounts,
});
const lostCell = (slot, bucket = 'o3a') => ({
  ...cell(slot),
  identity: 'non-system',
  bucket,
  kind: 'armor_structure',
});
const systemCell = (slot) => ({
  ...cell(slot, 'Engine'),
  identity: 'system',
  bucket: null,
  kind: null,
});
const failed = (id, stage = 'sqlite-write') => ({
  ...record(id),
  before: null,
  after: null,
  error: { stage, name: 'Error', message: 'boom' },
});

test('capturedToRow maps ok and error records to valid reopen rows', () => {
  const ok = capturedToRow(record('a', { lost: [lostCell(3), systemCell(4)] }));
  assert.equal(ok.measure, 'reopen');
  assert.equal(ok.reopen.before.occupancy, null);
  assert.deepEqual(ok.reopen.before.terms, { armorBV: 360 });
  const noBv = capturedToRow({
    ...record('b'),
    before: { ...observation(null), terms: null },
  });
  assert.deepEqual(noBv.reopen.before.terms, {});
  const bad = capturedToRow(failed('c'));
  assert.deepEqual(bad.error, {
    stage: 'sqlite-write',
    name: 'Error',
    message: 'boom',
  });
  assert.equal(parseRows(serializeRows([ok, noBv, bad])).length, 3);
});

const refRow = (id, total) => [`meks/${id}.mtf`, { battleValue: { total } }];
const scope = (populationCount, unitIds = null) => ({
  families: ['battlemechs'],
  populationCount,
  unitIds,
});

test('summarize counts reopen = load, reopen = Java and load = Java, and every miss', () => {
  const rows = [
    capturedToRow(record('same')),
    capturedToRow(
      record('lost', {
        after: 900,
        lost: [lostCell(3), lostCell(5, 'PR-D'), systemCell(6)],
      }),
    ),
    capturedToRow(record('javaOff', { before: 999, after: 999 })),
    capturedToRow({
      ...record('nobv'),
      after: { ...observation(null), terms: null },
    }),
    capturedToRow(failed('broken')),
  ];
  const referenceByPath = new Map(
    ['same', 'lost', 'javaOff', 'nobv', 'broken'].map((id) => refRow(id, 1000)),
  );
  const { summary, differences } = summarize({
    rows,
    referenceByPath,
    scope: scope(5),
    deterministic: true,
  });
  assert.deepEqual(summary.reopenLoad, { equal: 2, different: 1, missing: 2 });
  assert.deepEqual(summary.loadJava, { equal: 3, different: 1, missing: 1 });
  assert.deepEqual(summary.reopenJava, { equal: 1, different: 2, missing: 2 });
  assert.deepEqual(summary.cells.byBucket, {
    'PR-D': { lostCells: 1, units: 1 },
    o3a: { lostCells: 1, units: 1 },
  });
  assert.deepEqual(
    [
      summary.cells.unitsWithLoss,
      summary.cells.lostCells,
      summary.cells.systemCellsLost,
    ],
    [1, 2, 1],
  );
  assert.deepEqual(summary.errorsByStage, { 'sqlite-write': 1 });
  assert.equal(
    summary.headline,
    'reopen=load 2/5 · reopen=Java 1/5 · load=Java 3/5 · no loss confirmation (before save) 3/5 · notice residual equal 4/5 · weight owners 4/5',
  );
  assert.deepEqual(
    differences
      .filter((d) => d.measure === 'reopen=load')
      .map((d) => [d.unitId, d.loadBV, d.reopenBV, d.why]),
    [
      ['lost', 1000, 900, 'different'],
      ['nobv', 1000, null, 'no-calculator-result'],
      ['broken', null, null, 'error:sqlite-write'],
    ],
  );
});

test('summarize reports a notice mismatch, a weight owner split at either end, and refuses a wrong population', () => {
  const rows = [
    capturedToRow(record('notice', { lost: [lostCell(3)], equal: false })),
    capturedToRow(
      record('beforeSplit', { beforeExtra: { allocatedWeight: 49.5 } }),
    ),
    capturedToRow(
      record('afterSplit', { afterExtra: { allocatedWeight: 49.5 } }),
    ),
  ];
  const referenceByPath = new Map(
    ['notice', 'beforeSplit', 'afterSplit'].map((id) => refRow(id, 1000)),
  );
  const { summary, differences } = summarize({
    rows,
    referenceByPath,
    scope: scope(3),
    deterministic: true,
  });
  assert.deepEqual(summary.noticeResidual, {
    equal: 2,
    different: 1,
    missing: 0,
  });
  assert.deepEqual(summary.weightOwners, { agree: 1, mismatch: 2, missing: 0 });
  assert.match(summary.headline, /weight owners 1\/3 \(DIFFER 2\)/);
  assert.deepEqual(
    differences
      .filter((d) => d.measure === 'weight-owner')
      .map((d) => d.unitId),
    ['beforeSplit', 'afterSplit'],
  );
  assert.throws(
    () =>
      summarize({
        rows,
        referenceByPath,
        scope: scope(4),
        deterministic: true,
      }),
    /Population mismatch/,
  );
  assert.throws(
    () =>
      summarize({
        rows: [rows[0], rows[0]],
        referenceByPath,
        scope: scope(2),
        deterministic: true,
      }),
    /more than one row/,
  );
});

test('summarize reports per-mount BV term drift that equal totals hide, and relabels without calling them drift', () => {
  const withTerms = (id, before, after) => {
    const r = record(id, { before: 2154, after: 2154 });
    return capturedToRow({
      ...r,
      before: { ...r.before, terms: before },
      after: { ...r.after, terms: after },
    });
  };
  // reopen-working-41 black-lanner-f LA: the arrays re-linked 3+3 -> 4+2 with the same sum.
  const rows = [
    withTerms(
      'black-lanner-f',
      {
        armorBV: 382.5,
        'weapon.6.LA.light-machine-gun-array': 10.05,
        'weapon.7.LA.light-machine-gun-array': 10.05,
      },
      { armorBV: 382.5, 'weapon.6.LA.lmga': 13.4, 'weapon.7.LA.lmga': 6.7 },
    ),
    withTerms(
      'relabel',
      { 'weapon.0.LA.er-medium-laser': 108 },
      { 'weapon.0.LA.clan-er-medium-laser': 108 },
    ),
    withTerms('defensive', { defEquipBV: 7 }, { defEquipBV: 0 }),
  ];
  const { summary, differences } = summarize({
    rows,
    referenceByPath: new Map(
      ['black-lanner-f', 'relabel', 'defensive'].map((id) => refRow(id, 2154)),
    ),
    scope: scope(3),
    deterministic: true,
  });
  assert.deepEqual(summary.reopenLoad, { equal: 3, different: 0, missing: 0 });
  assert.equal(summary.termDrift.unitsWithDrift, 2);
  assert.deepEqual(summary.termDrift.mounts, {
    changed: 2,
    lost: 0,
    added: 0,
    relabelled: 1,
    ambiguous: 0,
  });
  assert.equal(summary.termDrift.unitsWithOtherTermDrift, 1);
  assert.deepEqual(summary.termDrift.relabelPairs, {
    'er-medium-laser -> clan-er-medium-laser': 1,
  });
  assert.equal('termDrift' in summary.gates, false);
  assert.doesNotMatch(summary.headline, /drift/);
  const drift = differences.filter((d) => d.measure === 'bv-term-drift');
  assert.deepEqual(
    drift.map((d) => d.unitId),
    ['black-lanner-f', 'defensive'],
  );
  assert.deepEqual(
    drift[0].mounts.changed.map((m) => [
      m.mount,
      m.before.value,
      m.after.value,
    ]),
    [
      ['weapon.6.LA', 10.05, 13.4],
      ['weapon.7.LA', 10.05, 6.7],
    ],
  );
  assert.deepEqual(drift[1].otherTerms, [
    { key: 'defEquipBV', before: 7, after: 0 },
  ]);
  assert.equal(
    differences.some((d) => d.measure === 'reopen=load'),
    false,
  );
});

test('capturedToRow carries the dialog inputs with attribution and derives the confirmation from them', () => {
  const row = capturedToRow(
    record('a', { lost: [lostCell(3), lostCell(5, 'PR-D'), systemCell(6)] }),
  );
  const loss = row.reopen.saveLoss;
  assert.deepEqual(
    loss.noticeBefore.map((e) => [
      e.slot,
      e.text,
      e.bucket,
      e.effectId,
      e.kind,
      e.responsibility,
    ]),
    [
      [3, 'Foo', 'o3a', 'effect-1', 'armor_structure', 'o3a'],
      [5, 'Foo', 'o3a', 'effect-1', 'armor_structure', 'o3a'],
    ],
  );
  assert.deepEqual(
    [
      loss.settled,
      loss.lossTrackingUnknown,
      loss.armorSaveLoss,
      loss.armorSaveLossSourceType,
      loss.confirmation,
    ],
    [true, false, false, null, true],
  );
  // No entries and no armor loss: no confirmation. Armor loss alone: confirmation, with its source type.
  assert.equal(capturedToRow(record('b')).reopen.saveLoss.confirmation, false);
  const armor = capturedToRow(record('c', { loss: { armor: 'PATCHWORK' } }))
    .reopen.saveLoss;
  assert.deepEqual(
    [armor.armorSaveLoss, armor.armorSaveLossSourceType, armor.confirmation],
    [true, 'PATCHWORK', true],
  );
  // Unknown tracking is null, not an empty list, and asks for a confirmation.
  const unknown = capturedToRow(record('d', { loss: { unknown: true } })).reopen
    .saveLoss;
  assert.deepEqual(
    [unknown.noticeBefore, unknown.lossTrackingUnknown, unknown.confirmation],
    [null, true, true],
  );
});

test('capturedToRow carries the reopened store facts and derives the AFTER confirmation with the same predicate', () => {
  const clean = capturedToRow(record('a')).reopen.saveLossAfter;
  assert.deepEqual(
    [
      clean.noticeAfter,
      clean.confirmation,
      clean.settled,
      clean.lossTrackingUnknown,
    ],
    [[], false, true, false],
  );
  const entries = capturedToRow(record('b', { lossAfter: { entries: 2 } }))
    .reopen.saveLossAfter;
  assert.deepEqual(
    [
      entries.noticeAfter.map((e) => e.slot),
      entries.confirmation,
      entries.noticeAfter[0].effectId,
    ],
    [[20, 21], true, 'effect-2'],
  );
  const armor = capturedToRow(
    record('c', { lossAfter: { armor: 'PATCHWORK' } }),
  ).reopen.saveLossAfter;
  assert.deepEqual(
    [armor.armorSaveLoss, armor.armorSaveLossSourceType, armor.confirmation],
    [true, 'PATCHWORK', true],
  );
  const unknown = capturedToRow(record('d', { lossAfter: { unknown: true } }))
    .reopen.saveLossAfter;
  assert.deepEqual([unknown.noticeAfter, unknown.confirmation], [null, true]);
});

test('summarize counts the reopened store separately from the loaded one', () => {
  const rows = [
    capturedToRow(record('clean')),
    // Needs a confirmation when loaded, and none once reopened.
    capturedToRow(record('beforeOnly', { lost: [lostCell(3)] })),
    // Clean when loaded; the reopened unit would ask.
    capturedToRow(record('afterOnly', { lossAfter: { entries: 1 } })),
    capturedToRow(record('afterArmor', { lossAfter: { armor: 'PATCHWORK' } })),
    capturedToRow(record('afterUnsettled', { lossAfter: { settled: false } })),
    capturedToRow(failed('broken')),
  ];
  const referenceByPath = new Map(
    rows.map((r) => [r.path, { battleValue: { total: 1000 } }]),
  );
  const { summary } = summarize({
    rows,
    referenceByPath,
    scope: scope(6),
    deterministic: true,
  });
  // Loaded: every row but beforeOnly (has an entry) and the error row (never counted).
  assert.equal(summary.noLossConfirmation.before, 4);
  assert.equal(summary.noLossConfirmation.after, 2);
  assert.deepEqual(summary.saveLossDetail.after, {
    confirmation: 2,
    unsettled: 1,
    unknown: 0,
    noticeEntries: 1,
    armorSaveLoss: 1,
  });
  assert.equal(summary.saveLossDetail.before.errorRows, 1);
});

test('summarize counts "saves with no loss confirmation" over settled complete rows and keeps the rest in the denominator', () => {
  const rows = [
    capturedToRow(record('clear1')),
    capturedToRow(record('clear2')),
    capturedToRow(record('notice', { lost: [lostCell(3)] })),
    capturedToRow(record('armor', { loss: { armor: 'PATCHWORK' } })),
    capturedToRow(record('unknown', { loss: { unknown: true } })),
    capturedToRow(record('unsettled', { loss: { settled: false } })),
    capturedToRow(failed('broken')),
  ];
  const referenceByPath = new Map(
    rows.map((r) => [r.path, { battleValue: { total: 1000 } }]),
  );
  const { summary } = summarize({
    rows,
    referenceByPath,
    scope: scope(7),
    deterministic: true,
  });
  assert.deepEqual(summary.saveLossDetail.before, {
    confirmation: 3,
    unsettled: 1,
    unknown: 1,
    noticeEntries: 1,
    armorSaveLoss: 1,
    errorRows: 1,
  });
  assert.deepEqual(summary.saveLossDetail.after, {
    confirmation: 0,
    unsettled: 0,
    unknown: 0,
    noticeEntries: 0,
    armorSaveLoss: 0,
  });
  assert.equal(summary.noLossConfirmation.before, 2);
  assert.equal(summary.noLossConfirmation.after, 6);
  assert.match(summary.headline, /no loss confirmation \(before save\) 2\/7/);
  // An error row is not "no confirmation", and neither is a settled-looking row whose tracking is unknown.
  const before = summary.saveLossDetail.before;
  assert.equal(
    summary.noLossConfirmation.before +
      before.confirmation +
      before.unsettled +
      before.errorRows,
    7,
  );
});

test('every gated summary key has a direction and resolves to a count, and .after is ungated', () => {
  const rows = [
    capturedToRow(record('clean')),
    capturedToRow(record('beforeOnly', { lost: [lostCell(3)] })),
  ];
  const referenceByPath = new Map(
    rows.map((r) => [r.path, { battleValue: { total: 1000 } }]),
  );
  const { summary } = summarize({
    rows,
    referenceByPath,
    scope: scope(2),
    deterministic: true,
  });
  assert.deepEqual(Object.keys(summary.gates).sort(), [
    'noLossConfirmation.after',
    'noLossConfirmation.before',
    'noticeResidual.equal',
    'reopenJava.equal',
    'reopenLoad.equal',
  ]);
  for (const [path, gate] of Object.entries(summary.gates)) {
    const [group, key] = path.split('.');
    assert.equal(typeof summary[group][key], 'number', path);
    if (path === 'noLossConfirmation.after') continue;
    assert.equal(gate.gated, true, path);
    assert.equal(gate.direction, 'higher-is-better', path);
  }
  assert.deepEqual(summary.gates['noLossConfirmation.after'], { gated: false });
  assert.equal('direction' in summary.gates['noLossConfirmation.after'], false);
});

test('the summary publishes noLossConfirmation.before (the number) and .after (not a progress measure), with no old names left', () => {
  const rows = [
    capturedToRow(record('clean')),
    capturedToRow(record('beforeOnly', { lost: [lostCell(3)] })),
  ];
  const referenceByPath = new Map(
    rows.map((r) => [r.path, { battleValue: { total: 1000 } }]),
  );
  const { summary } = summarize({
    rows,
    referenceByPath,
    scope: scope(2),
    deterministic: true,
  });
  assert.deepEqual(Object.keys(summary.noLossConfirmation), [
    'before',
    'after',
    'afterNote',
  ]);
  // before: the loaded store of 'beforeOnly' would make the dialog ask, 'clean' would not.
  assert.equal(summary.noLossConfirmation.before, 1);
  // after: both reopened stores would not ask, because the save wrote the loss into the file.
  assert.equal(summary.noLossConfirmation.after, 2);
  assert.match(
    summary.noLossConfirmation.afterNote,
    /loss already written to file; not a progress measure/,
  );
  assert.equal(
    summary.saveLossDetail.afterNote,
    summary.noLossConfirmation.afterNote,
  );
  assert.equal('saveLoss' in summary, false);
  assert.equal(
    JSON.stringify(summary).includes('noSaveLossConfirmation'),
    false,
  );
  // the headline carries the BEFORE number only
  assert.match(summary.headline, /no loss confirmation \(before save\) 1\/2/);
  assert.equal(summary.headline.includes('after'), false);
});

// --- main(): the whole flow through the shared orchestrator, with an injected capture ----------
const ids = ['alpha', 'beta', 'gamma'];
const emitterOutput = () => ({
  rows: ids.map((id) => ({
    path: `meks/${id}.mtf`,
    sha256: hex('a'),
    unit: { id, chassis: id, model: '1' },
  })),
  manifest: {
    committedCatalog: {
      joined: ids.length,
      errors: [],
      joins: ids.map((id) => ({
        catalogFile: `public/data/units/battlemechs/x/${id}.json`,
        catalogBlob: hex('1', 40),
        path: `meks/${id}.mtf`,
        sha256: hex('a'),
        family: 'battlemechs',
        evaluation: 'committed-unit',
        alias: false,
      })),
    },
  },
});
function setup({ capture } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rprt-'));
  const sources = path.join(root, 'sources');
  fs.mkdirSync(sources);
  const { rows, manifest } = emitterOutput();
  fs.writeFileSync(
    path.join(sources, 'sources.ndjson'),
    rows.map((r) => JSON.stringify(r) + '\n').join(''),
  );
  fs.writeFileSync(
    path.join(sources, 'sources.ndjson.manifest.json'),
    JSON.stringify(manifest),
  );
  const deps = {
    repoRoot: root,
    gitHead: () => hex('c', 40),
    loadReference: () => ({
      file: '',
      rows: ids.map((id) => ({
        path: `meks/${id}.mtf`,
        sha256: hex('a'),
        battleValue: { total: 1000 },
      })),
      gzipSha256: hex('d'),
    }),
    capture:
      capture ??
      (({ plan }) => ({
        records: plan.map((p) => record(p.unitId)),
        durationSeconds: 1,
        resources: { maxRSS: 1 },
      })),
    // No start stagger between concurrent runs here; the load port's tests cover it.
    captureOffsetMs: 0,
    // CI set: the hosted default (concurrent). The load port's tests cover the local default.
    env: { CI: 'true' },
  };
  const outDir = path.join(root, 'out');
  return {
    root,
    run: (...extra) =>
      main(['--out', outDir, '--sources', sources, ...extra], deps),
    read: (name) => fs.readFileSync(path.join(outDir, name), 'utf8'),
    exists: (name) => fs.existsSync(path.join(outDir, name)),
  };
}
const quietly = async (fn) => {
  const { log, error } = console;
  console.log = console.error = () => {};
  try {
    return await fn();
  } finally {
    Object.assign(console, { log, error });
  }
};

test('main writes reopen rows, summary and a receipt that proves the population', async () => {
  const t = setup();
  assert.equal(await quietly(() => t.run()), 0);
  assert.deepEqual(
    parseRows(t.read('rows.ndjson')).map((r) => r.unitId),
    ids,
  );
  const summary = JSON.parse(t.read('summary.json'));
  assert.equal(summary.measure, 'reopen');
  assert.equal(summary.reopenLoad.equal, 3);
  const receipt = validateReceipt(JSON.parse(t.read('receipt.json')));
  assert.equal(receipt.measure, 'reopen');
  assert.deepEqual(receipt.scope, {
    families: ['battlemechs'],
    populationCount: 3,
    unitIds: null,
  });
  assert.equal(t.read('reopen-differences.ndjson'), '');
  const narrowed = setup();
  assert.equal(
    await quietly(() =>
      narrowed.run('--units', 'gamma,alpha,gamma', '--runs', '1'),
    ),
    0,
  );
  assert.deepEqual(JSON.parse(narrowed.read('receipt.json')).scope.unitIds, [
    'alpha',
    'gamma',
  ]);
});

test('main fails the run for a short capture and for two runs that differ, keeping the artifacts', async () => {
  const short = setup({
    capture: ({ plan }) => ({
      records: plan.slice(0, 2).map((p) => record(p.unitId)),
      durationSeconds: 1,
      resources: { maxRSS: 1 },
    }),
  });
  assert.equal(await quietly(() => short.run()), 1);
  assert.equal(
    JSON.parse(short.read('failure.json')).reason,
    'POPULATION_MISMATCH',
  );
  let call = 0;
  const flaky = setup({
    capture: ({ plan }) => {
      call++;
      return {
        records: plan.map((p) =>
          record(
            p.unitId,
            p.unitId === 'beta' && call === 2 ? { after: 1001 } : {},
          ),
        ),
        durationSeconds: 1,
        resources: { maxRSS: 1 },
      };
    },
  });
  assert.equal(await quietly(() => flaky.run()), 1);
  const failure = JSON.parse(flaky.read('failure.json'));
  assert.deepEqual(
    [failure.reason, failure.units],
    ['NONDETERMINISTIC_ROWS', [['battlemechs', 'meks/beta.mtf']]],
  );
  assert.equal(JSON.parse(flaky.read('receipt.json')).deterministic, false);
  assert.equal(flaky.exists('rows.ndjson'), true);
});

test('the runner can see a drop: a reopen BV that moves lowers reopen = load and names the unit', async () => {
  const t = setup({
    capture: ({ plan }) => ({
      records: plan.map((p) =>
        record(p.unitId, p.unitId === 'gamma' ? { after: 700 } : {}),
      ),
      durationSeconds: 1,
      resources: { maxRSS: 1 },
    }),
  });
  assert.equal(
    await quietly(() => t.run()),
    0,
    'a parity difference must not fail the run',
  );
  assert.equal(JSON.parse(t.read('summary.json')).reopenLoad.equal, 2);
  const diffs = t
    .read('reopen-differences.ndjson')
    .trim()
    .split('\n')
    .map(JSON.parse);
  assert.deepEqual(
    diffs.map((d) => [d.unitId, d.loadBV, d.reopenBV]),
    [['gamma', 1000, 700]],
  );
});

// --- the gate's inputs through the reopen runner: facts, both baseline files, the sidecar ---------
const lostUnit = (id) => record(id, { lost: [lostCell(3), lostCell(5)] });

test('main writes facts.ndjson and facts-meta.json: reopen facts per unit, sets as compact sorted cells', async () => {
  const t = setup({
    capture: ({ plan }) => ({
      records: plan.map((p) =>
        p.unitId === 'beta' ? lostUnit('beta') : record(p.unitId),
      ),
      durationSeconds: 1,
      resources: { maxRSS: 1 },
    }),
  });
  assert.equal(await quietly(() => t.run()), 0);
  const facts = parseFacts('reopen', t.read('facts.ndjson'));
  assert.deepEqual(
    facts.map((f) => f.unitId),
    ids,
  );
  const beta = facts.find((f) => f.unitId === 'beta').facts;
  assert.deepEqual(beta.rawIdentityLosses, ['CT:3:Foo', 'CT:5:Foo']);
  assert.deepEqual(beta.noticeResidual, ['CT:3:Foo', 'CT:5:Foo']);
  assert.deepEqual(
    [
      beta.reopenLoad,
      beta.reopenLoadDistance,
      beta.reopenJava,
      beta.noLossConfirmationBefore,
    ],
    [true, 0, true, false],
  );
  const meta = parseFactsMeta(t.read('facts-meta.json'));
  assert.deepEqual([meta.measure, meta.referenceSha256], ['reopen', hex('d')]);
  assert.equal('facts' in parseRows(t.read('rows.ndjson'))[0], false);
});

test('--write-baseline writes baseline-reopen.json and its .sets.ndjson; the gate passes on the same run and fails closed on a hand-edited member', async () => {
  const t = setup({
    capture: ({ plan }) => ({
      records: plan.map((p) =>
        p.unitId === 'beta' ? lostUnit('beta') : record(p.unitId),
      ),
      durationSeconds: 1,
      resources: { maxRSS: 1 },
    }),
  });
  const dir = path.join(t.root, 'tmp-config');
  assert.equal(
    await quietly(() =>
      t.run('--write-baseline', '--reason', 'smoke', '--baseline-dir', dir),
    ),
    0,
  );
  const mainFile = path.join(dir, 'baseline-reopen.json');
  const setsFile = path.join(dir, 'baseline-reopen.sets.ndjson');
  assert.ok(fs.existsSync(mainFile) && fs.existsSync(setsFile));
  assert.equal(
    fs.existsSync(
      path.join(t.root, 'config/parity-runtime/baseline-reopen.json'),
    ),
    false,
    'the committed dir was not touched',
  );
  const baseline = parseBaseline(
    'reopen',
    fs.readFileSync(mainFile, 'utf8'),
    fs.readFileSync(setsFile, 'utf8'),
  );
  assert.equal(baseline.populationCount, 3);
  assert.deepEqual(baseline.units['battlemechs/beta'].rawIdentityLosses, [
    'CT:3:Foo',
    'CT:5:Foo',
  ]);
  assert.equal(baseline.coreDeriverSha, coreDeriverSha());
  assert.equal(baseline.familyDeriverSha, familyDeriverSha('battlemechs'));
  const sidecar = fs
    .readFileSync(setsFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    sidecar.map((l) => l.u),
    ids.map((id) => `battlemechs/${id}`),
  );
  assert.deepEqual(
    sidecar[0],
    { u: 'battlemechs/alpha' },
    'a unit with no set members still has a line',
  );

  const gate = (extra = []) => {
    const log = console.log;
    console.log = () => {};
    try {
      return gateMain(
        [
          '--measure',
          'reopen',
          '--run-dir',
          path.join(t.root, 'out'),
          '--baseline',
          mainFile,
          '--repo',
          t.root,
          '--out',
          path.join(t.root, 'gate-out'),
          ...extra,
        ],
        { isAncestor: () => true },
      );
    } finally {
      console.log = log;
    }
  };
  assert.equal(gate(), 0);
  assert.deepEqual(
    JSON.parse(
      fs.readFileSync(path.join(t.root, 'gate-out/gate-report.json'), 'utf8'),
    ).regressions,
    [],
  );
  fs.writeFileSync(
    setsFile,
    fs.readFileSync(setsFile, 'utf8').replace('"CT:5:Foo"', '"CT:6:Foo"'),
  );
  assert.equal(gate(), 2);
  const report = JSON.parse(
    fs.readFileSync(path.join(t.root, 'gate-out/gate-report.json'), 'utf8'),
  );
  assert.equal(report.failClosed[0].reason, 'BASELINE_SIDECAR_MISMATCH');
  assert.match(report.failClosed[0].message, /battlemechs\/beta/);
});

test('--write-baseline through the reopen runner refuses a failed unit and writes nothing', async () => {
  const t = setup({
    capture: ({ plan }) => ({
      records: plan.map((p) =>
        p.unitId === 'beta' ? failed('beta') : record(p.unitId),
      ),
      durationSeconds: 1,
      resources: { maxRSS: 1 },
    }),
  });
  const dir = path.join(t.root, 'tmp-config');
  assert.equal(
    await quietly(() =>
      t.run('--write-baseline', '--reason', 'x', '--baseline-dir', dir),
    ),
    1,
  );
  assert.equal(JSON.parse(t.read('failure.json')).reason, 'BASELINE_REFUSED');
  assert.equal(fs.existsSync(dir), false);
});

test('the reopen control changes no layout and detects either self-comparison', () => {
  const state = Object.freeze({
    year: 3050,
    tonnage: 50,
    criticalSlots: ['Jump Jet'],
  });
  const item = { saved: state, view: JSON.stringify(state) };
  const compare = (source, reopened) => {
    assert.equal(reopened.tonnage, state.tonnage);
    assert.equal(reopened.criticalSlots, state.criticalSlots);
    return {
      saveDrift: saveDrift(source.saved, reopened),
      viewDrift: viewDrift(source.view, JSON.stringify(reopened)),
    };
  };
  checkLawControl(item, state, compare);
  for (const law of ['saveDrift', 'viewDrift']) {
    assert.throws(
      () =>
        checkLawControl(item, state, (source, reopened) => ({
          ...compare(source, reopened),
          [law]: compare(source, state)[law],
        })),
      new RegExp(law),
    );
  }
});
