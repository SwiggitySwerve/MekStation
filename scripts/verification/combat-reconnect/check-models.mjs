#!/usr/bin/env node
// Optional offline design aid. Checks the combat reconnect models with a local,
// already unpacked copy of tla@0.0.22. Never fetches or installs anything and
// is not part of npm scripts, Jest or CI.
// @spec openspec/specs/multiplayer-server/spec.md
// @spec openspec/changes/adopt-combat-journal-cutover-and-gm-rewind/specs/gm-combat-interventions/spec.md
//
// Usage: node --stack-size=6400 check-models.mjs <package-dir> [case-id ...]
//        node check-models.mjs --list
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { cases } from './cases.mjs';

const PACKAGE_NAME = 'tla';
const PACKAGE_VERSION = '0.0.22';

const [pkgArg, ...selection] = process.argv.slice(2);

if (pkgArg === '--list') {
  for (const c of cases) process.stdout.write(c.id + '\t' + c.note + '\n');
  process.exit(0);
}

function loadPackage(dirArg) {
  assert(
    dirArg &&
      !dirArg.startsWith('-') &&
      !/^[a-z][a-z0-9+.-]*:\/\//i.test(dirArg),
    'Pass the path of a local unpacked tla@' + PACKAGE_VERSION + ' directory.',
  );
  const dir = resolve(dirArg);
  assert(statSync(dir).isDirectory(), dir + ' is not a directory');
  const meta = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
  assert.equal(meta.name, PACKAGE_NAME, 'Unexpected package name');
  assert.equal(meta.version, PACKAGE_VERSION, 'Unexpected package version');
  const entry = resolve(dir, 'dist/index.js');
  assert(existsSync(entry), 'Missing ' + entry);
  return import(pathToFileURL(entry).href);
}

function configNames(config, keyword) {
  const pattern = new RegExp('^' + keyword + '\\s+(\\w+)\\s*$', 'gm');
  return [...config.matchAll(pattern)].map((m) => m[1]);
}

function exportCount(source) {
  return (source.match(/^export (?:async )?(?:function|const) /gm) ?? [])
    .length;
}

async function runCase(api, c) {
  const { compile, check, formatValue } = api;
  const spec = await compile({
    source: c.source,
    fileName: '/' + c.id + '.tla.ts',
    files: new Map(),
  });
  const counts = spec.exportCounts;
  assert(counts, 'No export counts: the model compiled as a script');
  assert(counts.functions > 0, 'No model exports were checked');
  assert.equal(counts.functions, exportCount(c.source), 'Exports seen');
  assert.equal(counts.called, counts.functions, 'Every export translated');
  assert.deepEqual(spec.notes, [], 'Unexpected compiler notes');
  const invariants = configNames(spec.config, 'INVARIANT');
  const properties = configNames(spec.config, 'PROPERTY');
  assert.deepEqual(invariants, c.invariants, 'Safety invariants');
  assert.deepEqual(properties, c.properties, 'Temporal properties');

  const r = await check({ ...spec, workers: 1 });
  const trace = r.violation?.trace?.map((s) => ({
    action: s.action ?? 'initial',
    state: Object.fromEntries(
      Object.entries(s.state).map(([k, v]) => [k, formatValue(v)]),
    ),
  }));
  const row = {
    model: c.id,
    called: counts.called,
    functions: counts.functions,
    invariants,
    properties,
    status: r.status,
    distinct: r.distinctStates,
    queued: r.queuedStates,
    violation: r.violation?.name,
    loopStart: r.violation?.loopStart,
    trace,
  };
  process.stdout.write(JSON.stringify(row) + '\n');

  assert.equal(r.status, c.status, r.failure?.message);
  assert.equal(r.violation?.name, c.violation, 'Violated property');
  assert.equal(r.distinctStates, c.distinct, 'Distinct states');
  if (c.status === 'success') {
    assert.equal(r.queuedStates, 0, 'Search did not exhaust the queue');
    return;
  }
  assert(trace?.length > 1, 'Counterexample has no steps');
  if (c.trace)
    assert.deepEqual(
      trace.map((s) => s.action),
      c.trace,
      'Counterexample actions',
    );
  if (c.status === 'liveness-violation') {
    assert(Number.isInteger(r.violation.loopStart), 'Lasso has no loop');
    assert(
      r.violation.loopStart >= 0 && r.violation.loopStart < trace.length,
      'Loop start out of range',
    );
    assert.equal(r.queuedStates, 0, 'Liveness search did not exhaust');
  }
  const last = trace.at(-1).state;
  for (const [k, v] of Object.entries(c.endState ?? {}))
    assert.equal(last[k], v, 'Final state ' + k);
}

const selected = cases.filter(
  (c) => !selection.length || selection.includes(c.id),
);
if (
  !selected.length ||
  (selection.length && selected.length !== selection.length)
) {
  process.stderr.write('Unknown case id. Run with --list.\n');
  process.exit(2);
}

const api = await loadPackage(pkgArg);
let failed = 0;
for (const c of selected) {
  try {
    await runCase(api, c);
  } catch (e) {
    failed += 1;
    process.stderr.write(
      'FAIL ' + c.id + ': ' + String(e?.message ?? e).slice(0, 500) + '\n',
    );
  }
}
process.stdout.write(
  JSON.stringify({ summary: true, ran: selected.length, failed }) + '\n',
);
process.exitCode = failed ? 1 : 0;
