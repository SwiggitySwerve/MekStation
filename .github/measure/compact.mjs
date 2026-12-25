// Turns every report in a folder into one small JSON file: seconds and status per file and per test.
//   <lane>.jest.json   Jest --json        <lane>.pw.json   Playwright json
//   <lane>.node.ndjson node-reporter.mjs  <lane>.exit      the exit code of the lane
import fs from 'node:fs';
import path from 'node:path';

const [dir, target, part, run] = process.argv.slice(2);
const root = `${process.cwd()}/`;
const rel = (file) => file.replace(/^file:\/\//, '').replace(root, '');
const clean = (text) =>
  String(text ?? '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6)
    .join(' | ')
    .slice(0, 600);

const out = { part, run: Number(run), runner: process.env.RUNNER_NAME, exits: {}, files: [], tests: [] };

function jest(lane, report) {
  for (const suite of report.testResults) {
    out.files.push({
      lane,
      file: rel(suite.name),
      seconds: (suite.endTime - suite.startTime) / 1000,
      status: suite.status,
      tests: suite.assertionResults.length,
      error: suite.status === 'failed' && !suite.assertionResults.some(({ status }) => status === 'failed') ? clean(suite.message) : undefined,
    });
    for (const test of suite.assertionResults)
      out.tests.push({
        lane,
        file: rel(suite.name),
        name: test.fullName,
        status: test.status,
        ms: test.duration ?? 0,
        error: test.status === 'failed' ? clean(test.failureMessages?.[0]) : undefined,
      });
  }
}

function playwright(lane, report) {
  const files = new Map();
  const visit = (suite, titles) => {
    for (const spec of suite.specs ?? [])
      for (const test of spec.tests) {
        const file = `e2e/${spec.file}`;
        const first = test.results[0];
        const ok = first && first.status === test.expectedStatus;
        const status = !first || first.status === 'skipped' ? 'skipped' : ok ? 'passed' : first.status === 'timedOut' ? 'timedOut' : 'failed';
        const failed = test.results.find(({ status: s }) => s !== test.expectedStatus && s !== 'skipped');
        out.tests.push({
          lane,
          file,
          name: [...titles, spec.title].join(' › '),
          project: test.projectName,
          status,
          attempts: test.results.map(({ status: s }) => s),
          ms: first?.duration ?? 0,
          error: failed ? clean(failed.error?.message ?? failed.errors?.[0]?.message ?? failed.status) : undefined,
        });
        const row = files.get(file) ?? { lane, file, seconds: 0, retrySeconds: 0, status: 'passed', tests: 0 };
        row.tests += 1;
        row.seconds += (first?.duration ?? 0) / 1000;
        row.retrySeconds += test.results.slice(1).reduce((sum, { duration }) => sum + duration, 0) / 1000;
        if (status === 'failed' || status === 'timedOut') row.status = 'failed';
        files.set(file, row);
      }
    for (const child of suite.suites ?? []) visit(child, [...titles, child.title]);
  };
  // The top level is the file itself.
  for (const suite of report.suites ?? []) visit(suite, []);
  out.files.push(...files.values());
  for (const error of report.errors ?? []) out.files.push({ lane, file: '(run)', seconds: 0, status: 'failed', tests: 0, error: clean(error.message) });
}

function node(lane, text) {
  const files = new Map();
  const names = new Map();
  for (const line of text.split('\n').filter(Boolean)) {
    const event = JSON.parse(line);
    if (!event.file) continue;
    const file = rel(event.file);
    const row = files.get(file) ?? { lane, file, seconds: 0, status: 'passed', tests: 0 };
    files.set(file, row);
    if (event.type === 'test:summary') row.seconds = event.ms / 1000;
    else {
      if (event.type === 'test:fail') row.status = 'failed';
      row.tests += 1;
      // Two tests of a file may share a name, so number the repeats.
      const key = `${file} ${event.nesting} ${event.name}`;
      const nth = (names.get(key) ?? 0) + 1;
      names.set(key, nth);
      out.tests.push({
        lane,
        file,
        name: nth > 1 ? `${event.name} #${nth}` : event.name,
        nesting: event.nesting,
        status: event.skip ? 'skipped' : event.type === 'test:pass' ? 'passed' : 'failed',
        ms: event.ms,
        error: event.error ? clean(event.error) : undefined,
      });
    }
  }
  out.files.push(...files.values());
}

const readers = { '.jest.json': (l, t) => jest(l, JSON.parse(t)), '.pw.json': (l, t) => playwright(l, JSON.parse(t)), '.node.ndjson': node };
for (const name of fs.readdirSync(dir).sort()) {
  const text = fs.readFileSync(path.join(dir, name), 'utf8');
  if (name.endsWith('.exit')) out.exits[name.slice(0, -5)] = Number(text);
  for (const [suffix, read] of Object.entries(readers))
    if (name.endsWith(suffix)) {
      try {
        read(name.slice(0, -suffix.length), text);
      } catch (error) {
        out.files.push({ lane: name, file: '(report)', seconds: 0, status: 'failed', tests: 0, error: `unreadable report: ${error.message}` });
      }
    }
}
fs.writeFileSync(target, JSON.stringify(out));
console.log(part, run, 'files', out.files.length, 'tests', out.tests.length, 'not passed', out.tests.filter(({ status }) => ['failed', 'timedOut'].includes(status)).length, out.exits);
