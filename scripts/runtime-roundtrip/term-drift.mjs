#!/usr/bin/env node
// Per-mount BV term drift across save and reopen: equal totals can hide a re-partition (an MG array
// is 0.67 x its linked guns, so re-linking the same guns keeps the sum), so this compares each mount's
// term. A mount is `weapon.<n>.<LOC>`; the id after it is a label, not identity, because reopen
// relabels generic catalog ids to tech-specific ones (`er-medium-laser` -> `clan-er-medium-laser`,
// `light-machine-gun-array` -> `lmga`). An id change with an equal value is a relabel (listed, not
// drift); an id change with a different value is a changed mount. Values use the shared runtime term
// comparison (scripts/lib/runtime-parity/compare.mjs). Diagnostic only: nothing here is gated.
//
//   node scripts/runtime-roundtrip/term-drift.mjs --rows <rows.ndjson> [--all]
//
// Prints {summary, units} as JSON (units: drifted units; --all also lists relabels per unit).
// Exit 1 when any unit drifted, 0 otherwise. Reads the rows file only.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { closeEnough, diffTerms } from '../lib/runtime-parity/compare.mjs';

const WEAPON = /^(weapon\.[^.]+\.[^.]+)\.(.+)$/;

function splitTerms(terms, side, ambiguous) {
  const mounts = new Map();
  const other = {};
  const keysByMount = new Map();
  for (const [key, value] of Object.entries(terms ?? {})) {
    const match = WEAPON.exec(key);
    if (!match) {
      other[key] = value;
      continue;
    }
    const [, mount, id] = match;
    keysByMount.set(mount, [...(keysByMount.get(mount) ?? []), key]);
    mounts.set(mount, { id, value });
  }
  for (const [mount, keys] of keysByMount)
    if (keys.length > 1) {
      ambiguous.push({ side, mount, keys: keys.sort() });
      mounts.delete(mount);
    }
  return { mounts, other };
}

const byMount = (a, b) => (a.mount < b.mount ? -1 : a.mount > b.mount ? 1 : 0);

/** One unit's before/after term maps -> per-mount and non-weapon drift. */
export function bvTermDrift(beforeTerms, afterTerms) {
  const ambiguous = [];
  const before = splitTerms(beforeTerms, 'before', ambiguous);
  const after = splitTerms(afterTerms, 'after', ambiguous);
  const mounts = { changed: [], lost: [], added: [], relabelled: [] };
  for (const [mount, was] of before.mounts) {
    const now = after.mounts.get(mount);
    if (!now) {
      if (!ambiguous.some((a) => a.mount === mount))
        mounts.lost.push({ mount, ...was });
    } else if (!closeEnough(now.value, was.value))
      mounts.changed.push({ mount, before: was, after: now });
    else if (now.id !== was.id)
      mounts.relabelled.push({
        mount,
        from: was.id,
        to: now.id,
        value: was.value,
      });
  }
  for (const [mount, now] of after.mounts)
    if (!before.mounts.has(mount) && !ambiguous.some((a) => a.mount === mount))
      mounts.added.push({ mount, ...now });
  for (const list of Object.values(mounts)) list.sort(byMount);
  const otherTerms = diffTerms(before.other, after.other).map(
    ({ key, a, b }) => ({ key, before: a, after: b }),
  );
  const drifted =
    mounts.changed.length +
      mounts.lost.length +
      mounts.added.length +
      otherTerms.length +
      ambiguous.length >
    0;
  return { mounts, otherTerms, ambiguous, drifted };
}

/** Rows (reopen measure) -> counts plus the drifted units. Error rows are counted and skipped. */
export function summarizeTermDrift(rows, { includeRelabels = false } = {}) {
  const summary = {
    units: rows.length,
    compared: 0,
    skippedErrorRows: 0,
    unitsWithDrift: 0,
    mounts: { changed: 0, lost: 0, added: 0, relabelled: 0, ambiguous: 0 },
    unitsWithMountDrift: 0,
    otherTerms: 0,
    unitsWithOtherTermDrift: 0,
    unitsWithRelabels: 0,
    relabelPairs: {},
  };
  const units = [];
  for (const row of rows) {
    if (row.status !== 'ok') {
      summary.skippedErrorRows++;
      continue;
    }
    summary.compared++;
    const drift = bvTermDrift(row.reopen.before.terms, row.reopen.after.terms);
    const { changed, lost, added, relabelled } = drift.mounts;
    summary.mounts.changed += changed.length;
    summary.mounts.lost += lost.length;
    summary.mounts.added += added.length;
    summary.mounts.relabelled += relabelled.length;
    summary.mounts.ambiguous += drift.ambiguous.length;
    summary.otherTerms += drift.otherTerms.length;
    if (changed.length + lost.length + added.length + drift.ambiguous.length)
      summary.unitsWithMountDrift++;
    if (drift.otherTerms.length) summary.unitsWithOtherTermDrift++;
    if (relabelled.length) summary.unitsWithRelabels++;
    for (const { from, to } of relabelled) {
      const pair = `${from} -> ${to}`;
      summary.relabelPairs[pair] = (summary.relabelPairs[pair] ?? 0) + 1;
    }
    if (drift.drifted) summary.unitsWithDrift++;
    if (drift.drifted || (includeRelabels && relabelled.length)) {
      const mounts = { changed, lost, added };
      if (includeRelabels) mounts.relabelled = relabelled;
      units.push({
        family: row.family,
        unitId: row.unitId,
        path: row.path,
        mounts,
        otherTerms: drift.otherTerms,
        ambiguous: drift.ambiguous,
      });
    }
  }
  summary.relabelPairs = Object.fromEntries(
    Object.entries(summary.relabelPairs).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    ),
  );
  return { summary, units };
}

export async function main(
  argv = process.argv.slice(2),
  { log = console.log } = {},
) {
  const { values } = parseArgs({
    args: argv,
    options: { rows: { type: 'string' }, all: { type: 'boolean' } },
  });
  if (!values.rows) throw new Error('--rows <rows.ndjson> is required');
  const rows = fs
    .readFileSync(values.rows, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const result = summarizeTermDrift(rows, { includeRelabels: values.all });
  log(JSON.stringify(result, null, 2));
  return result.summary.unitsWithDrift ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
