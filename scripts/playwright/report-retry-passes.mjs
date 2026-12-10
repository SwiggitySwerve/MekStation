// Surface E2E tests that passed only on retry (Playwright status `flaky`): one
// GitHub `::warning` annotation each, at the spec and test line, plus a table
// in $GITHUB_STEP_SUMMARY. Never fails: a missing report is skipped (a suite
// with nothing on this shard writes none) and an unreadable one is a notice.
// Usage: node report-retry-passes.mjs <report.json>...
// The suite name is the report's basename (e2e-timings/<suite>.json).
import fs from 'node:fs';
import path from 'node:path';

const ANSI = /\u001b\[[0-9;]*m/g;

/** Workflow-command data escaping; properties also escape `:` and `,`. */
const escapeData = (text) =>
  text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (text) =>
  escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C');
// The table is echoed to the log too, where a line break would start a new
// (possibly command) line.
const cell = (text) => text.replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ');

function firstError(results) {
  const failed = results.find(({ status }) => status !== 'passed');
  const message = failed?.error?.message ?? failed?.errors?.[0]?.message ?? '';
  const line = message
    .replace(ANSI, '')
    .split('\n')
    .map((part) => part.trim())
    .find(Boolean);
  return (line ?? failed?.status ?? 'unknown').slice(0, 200);
}

function retryPasses(report, suite) {
  // spec.file is relative to rootDir (<workspace>/e2e); annotations want the
  // workspace-relative path.
  const base = process.env.GITHUB_WORKSPACE || process.cwd();
  const dir = report.config?.rootDir
    ? path.relative(base, report.config.rootDir)
    : '';
  const rows = [];
  function visit(node, titles) {
    for (const spec of node.specs ?? [])
      for (const test of spec.tests ?? []) {
        if (test.status !== 'flaky') continue;
        const results = [...test.results].sort((a, b) => a.retry - b.retry);
        rows.push({
          suite,
          file: path.join(dir, spec.file).replaceAll('\\', '/'),
          line: spec.line,
          title: [...titles, spec.title].join(' › '),
          attempts: results.length,
          failures: results.filter(
            ({ status }) =>
              status !== test.expectedStatus && status !== 'skipped',
          ).length,
          error: firstError(results),
        });
      }
    for (const child of node.suites ?? [])
      visit(child, [...titles, child.title]);
  }
  // Top-level suites are files; their titles are not part of the test name.
  for (const file of report.suites ?? []) visit(file, []);
  return rows;
}

const rows = [];
const suites = [];
for (const file of process.argv.slice(2)) {
  const suite = path.basename(file, '.json');
  if (!fs.existsSync(file)) {
    console.log(`No Playwright report at ${file}; skipped.`);
    continue;
  }
  try {
    rows.push(...retryPasses(JSON.parse(fs.readFileSync(file, 'utf8')), suite));
    suites.push(suite);
  } catch (error) {
    console.log(
      `::notice title=E2E retry-pass report::${escapeData(`Cannot read ${file}: ${error.message}`)}`,
    );
  }
}

for (const row of rows)
  console.log(
    `::warning file=${escapeProperty(row.file)},line=${row.line},title=${escapeProperty(`E2E retry-pass (${row.suite})`)}::${escapeData(`${row.title} failed ${row.failures} time(s) before passing: ${row.error}`)}`,
  );

const summary = rows.length
  ? [
      `### E2E retry-passes (${rows.length})`,
      '',
      '| Suite | Spec:line | Test | Attempts | First failure |',
      '| --- | --- | --- | --- | --- |',
      ...rows.map(
        (row) =>
          `| ${row.suite} | \`${row.file}:${row.line}\` | ${cell(row.title)} | ${row.attempts} | ${cell(row.error)} |`,
      ),
    ].join('\n')
  : `No E2E retry-passes (${suites.join(', ') || 'no reports'}).`;
console.log(summary);
// The E2E job contract forbids continue-on-error, so the one write that can
// still throw reports a notice instead.
try {
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n\n`);
} catch (error) {
  console.log(
    `::notice title=E2E retry-pass report::${escapeData(`Cannot write the step summary: ${error.message}`)}`,
  );
}
