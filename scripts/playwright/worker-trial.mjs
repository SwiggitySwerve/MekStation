// Throwaway: times one PR suite at several worker counts on one runner.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { CI_SUITES, suitesForDataSpecs } from './ci-e2e-plan.mjs';

const [name, ...counts] = process.argv.slice(2);
const fixed = new Set(CI_SUITES.flatMap(({ files }) => files));
const map = JSON.parse(
  fs.readFileSync('config/playwright/shared-flows.json', 'utf8'),
);
const specs = [
  ...new Set(
    map.flows.filter(({ tier }) => tier === 'pr').flatMap((f) => f.specs),
  ),
].filter((file) => !fixed.has(file.slice(4)));
const suite = suitesForDataSpecs(specs).find((s) => s.name === name);
const cpu = () =>
  fs
    .readFileSync('/proc/stat', 'utf8')
    .split('\n')[0]
    .trim()
    .split(/\s+/)
    .slice(1)
    .map(Number);
fs.mkdirSync('trial', { recursive: true });
counts.forEach((workers, index) => {
  const id = `${name}-${index}-w${workers}`;
  const before = cpu();
  const started = Date.now();
  const run = spawnSync(
    process.execPath,
    [
      'node_modules/@playwright/test/cli.js',
      'test',
      ...suite.files.map((file) => `e2e/${file}`),
      '--project=chromium',
      `--workers=${workers}`,
      ...suite.options,
      '--ignore-snapshots',
      '--grep-invert',
      '@E2E-19|@E2E-25',
      `--output=test-results/${id}`,
    ],
    {
      stdio: ['ignore', fs.openSync(`trial/${id}.log`, 'w'), 'inherit'],
      env: {
        ...process.env,
        PLAYWRIGHT_JSON_OUTPUT_FILE: path.resolve(`trial/${id}.json`),
        PLAYWRIGHT_HTML_OUTPUT_DIR: `trial-html/${id}`,
      },
    },
  );
  const delta = cpu().map((value, i) => value - before[i]);
  const total = delta.slice(0, 8).reduce((sum, value) => sum + value, 0);
  const { stats } = JSON.parse(fs.readFileSync(`trial/${id}.json`, 'utf8'));
  const line = JSON.stringify({
    id,
    exit: run.status,
    wallSeconds: (Date.now() - started) / 1000,
    idlePercent: Math.round((100 * (delta[3] + delta[4])) / total),
    ...stats,
  });
  console.log(line);
  fs.appendFileSync('trial/summary.jsonl', line + '\n');
});
