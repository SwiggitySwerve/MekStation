// Throwaway: times one PR suite at several lane counts on one runner.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  CI_SUITES,
  collectTests,
  laneInvocation,
  planLanes,
  prCensusArgs,
  prTaskArgs,
  suitesForDataSpecs,
} from './ci-e2e-plan.mjs';

const [name, ...counts] = process.argv.slice(2);
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const fixed = new Set(CI_SUITES.flatMap(({ files }) => files));
const specs = read('config/playwright/shared-flows.json')
  .flows.filter(({ tier }) => tier === 'pr')
  .flatMap((flow) => flow.specs)
  .filter((file) => !fixed.has(file.slice(4)));
const suite = suitesForDataSpecs(specs).find((s) => s.name === name);
const cli = 'node_modules/@playwright/test/cli.js';
const listing = spawnSync(
  process.execPath,
  [
    cli,
    'test',
    ...prCensusArgs([suite]),
    '--project=chromium',
    '--list',
    '--reporter=json',
  ],
  { encoding: 'utf8', maxBuffer: 1 << 26 },
);
const tests = collectTests(JSON.parse(listing.stdout));
const timing = read('config/playwright/ci-durations.json');
const cpu = () =>
  fs
    .readFileSync('/proc/stat', 'utf8')
    .split('\n')[0]
    .trim()
    .split(/\s+/)
    .slice(1)
    .map(Number);
fs.mkdirSync('trial', { recursive: true });
for (const [index, count] of counts.entries()) {
  const lanes = planLanes(
    { tests },
    { ...suite, lanes: Number(count) },
    timing,
  );
  const before = cpu();
  const started = Date.now();
  const results = await Promise.all(
    lanes.map(async (rows, i) => {
      const id = `${name}-${index}-of${count}-lane${i + 1}`;
      fs.writeFileSync(
        `trial/${id}.txt`,
        rows.map(({ key }) => key).join('\n') + '\n',
      );
      const log = fs.openSync(`trial/${id}.log`, 'w');
      const child = spawn(
        process.execPath,
        [
          cli,
          'test',
          ...prTaskArgs(suite, `trial/${id}.txt`, `test-results/${id}`),
        ],
        {
          stdio: ['ignore', log, log],
          env: {
            ...process.env,
            MEKSTATION_E2E_PORT: String(
              laneInvocation(suite, i + 1, lanes.length, 3600).port,
            ),
            PLAYWRIGHT_JSON_OUTPUT_FILE: path.resolve(`trial/${id}.json`),
            PLAYWRIGHT_HTML_OUTPUT_DIR: `trial-html/${id}`,
          },
        },
      );
      const exit = await new Promise((resolve) => child.once('exit', resolve));
      const { stats } = read(`trial/${id}.json`);
      return {
        exit,
        seconds: Math.round(stats.duration / 1000),
        ok: stats.expected,
        bad: stats.unexpected,
        flaky: stats.flaky,
      };
    }),
  );
  const delta = cpu().map((value, i) => value - before[i]);
  const total = delta.slice(0, 8).reduce((sum, value) => sum + value, 0);
  const line = JSON.stringify({
    suite: name,
    lanes: Number(count),
    wallSeconds: (Date.now() - started) / 1000,
    idlePercent: Math.round((100 * (delta[3] + delta[4])) / total),
    results,
  });
  console.log(line);
  fs.appendFileSync('trial/summary.jsonl', line + '\n');
}
