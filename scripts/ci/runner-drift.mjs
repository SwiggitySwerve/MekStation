#!/usr/bin/env node
// Runner toolchain drift sentinel. A hosted image bump (windows-latest moving
// to Git 2.56.1.windows.1, run 47782103043) left CAMP-01 red on main for days
// because nothing read the non-gating run. Two halves:
//   check  - Desktop Packs runs it in every leg, on each main push and on its
//            daily schedule. It compares the runner's facts with
//            config/ci/runner-drift.json and leaves one annotation per leg:
//            a "Runner drift" warning per mismatch, else a "Runner drift clean"
//            notice. It never fails the leg.
//   report - the Lint and Test Guard runs it after each non-PR PR Checks run.
//            It reads those annotations from the latest completed Desktop
//            Packs runs on main and keeps one "Runner image drift" issue open
//            while any drift, or any missing report, stands.
// CAMP-01 itself still fails closed on an unknown Git: this only names the
// drift, it never widens CAMP01_GIT_VERSIONS (scripts/qc/camp01-git-trust.mjs).
// Usage: runner-drift.mjs check --label <runs-on label>
//        runner-drift.mjs report --repo <owner/name> [--dry-run]
//        (report needs GH_TOKEN with actions:read, checks:read, issues:write)

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DRIFT_TITLE = 'Runner drift';
export const CLEAN_TITLE = 'Runner drift clean';
export const ISSUE_TITLE = 'Runner image drift';
const EXPECTED = new URL('../../config/ci/runner-drift.json', import.meta.url);
const LOOKBACK_RUNS = 5;

export function loadExpected(file = EXPECTED) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Fail closed: a fact that is missing, unknown or unexpected is drift. */
export function compareRunnerFacts({ label, expected, facts, gitAllowList }) {
  const want = expected[label];
  if (!want)
    return [
      `no expectation for runner label ${label} in config/ci/runner-drift.json`,
    ];
  const drift = [];
  if (facts.imageOS !== want.imageOS)
    drift.push(
      `ImageOS ${facts.imageOS ?? 'missing'}, expected ${want.imageOS}`,
    );
  if (want.git === 'camp01' && !gitAllowList.includes(facts.git))
    drift.push(
      `Git ${facts.git ?? 'missing'} is not in CAMP01_GIT_VERSIONS (scripts/qc/camp01-git-trust.mjs); CAMP-01 fails closed on it`,
    );
  return drift;
}

export function collectFacts(env = process.env, gitVersion = readGitVersion) {
  let git = null;
  try {
    git =
      gitVersion()
        .trim()
        .replace(/^git version\s+/, '') || null;
  } catch {
    // Left null: the comparison reports a missing Git as drift.
  }
  return {
    os: env.RUNNER_OS || null,
    imageOS: env.ImageOS || null,
    imageVersion: env.ImageVersion || null,
    git,
    node: process.version,
  };
}

function readGitVersion() {
  return execFileSync('git', ['--version'], { encoding: 'utf8' });
}

const escapeData = (text) =>
  String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/** Annotation lines for one leg; the report half parses the `[label] ` prefix. */
export function annotationLines(label, facts, drift) {
  if (!drift.length)
    return [
      `::notice title=${CLEAN_TITLE}::${escapeData(`[${label}] ${facts.imageOS} ${facts.imageVersion}, Git ${facts.git}`)}`,
    ];
  return drift.map(
    (line) =>
      `::warning title=${DRIFT_TITLE}::${escapeData(`[${label}] ${line}`)}`,
  );
}

async function check(label) {
  const facts = collectFacts();
  let drift;
  try {
    const { CAMP01_GIT_VERSIONS } = await import('../qc/camp01-git-trust.mjs');
    drift = compareRunnerFacts({
      label,
      expected: loadExpected(),
      facts,
      gitAllowList: CAMP01_GIT_VERSIONS,
    });
  } catch (error) {
    drift = [`sentinel could not compare: ${error.message}`];
  }
  for (const line of annotationLines(label, facts, drift)) console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      [
        `### Runner toolchain (${label})`,
        '',
        '| Fact | Value |',
        '| --- | --- |',
        ...Object.entries(facts).map(
          ([key, value]) => `| ${key} | ${value ?? 'missing'} |`,
        ),
        '',
        drift.length
          ? drift.map((line) => `- Drift: ${line}`).join('\n')
          : 'No drift from config/ci/runner-drift.json.',
        '',
      ].join('\n'),
    );
}

const labelOf = (message) => /^\[([^\]]+)\] /.exec(message ?? '')?.[1];
const reportsFor = (run, label) =>
  run.annotations.filter(
    (a) =>
      [DRIFT_TITLE, CLEAN_TITLE].includes(a.title) &&
      labelOf(a.message) === label,
  );

/**
 * runs: newest first, each { url, annotations: [{ title, message }] }.
 * Each label is judged by the newest run in which it reported; a label with no
 * report in any run is itself a problem (fail closed).
 */
export function assessReports(labels, runs) {
  const problems = [];
  for (const label of labels) {
    const run = runs.find((candidate) => reportsFor(candidate, label).length);
    if (!run) {
      problems.push(
        `[${label}] no drift report in the last ${runs.length} completed Desktop Packs runs on main`,
      );
      continue;
    }
    for (const a of reportsFor(run, label))
      if (a.title === DRIFT_TITLE) problems.push(a.message);
  }
  return problems;
}

const problemLines = (body) =>
  (body ?? '')
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2));

export function issueBody(problems, evidenceUrl) {
  return [
    'The runner drift sentinel (`scripts/ci/runner-drift.mjs`, run by Desktop Packs) found runner images that differ from `config/ci/runner-drift.json`.',
    '',
    ...problems.map((problem) => `- ${problem}`),
    '',
    `Latest evidence: ${evidenceUrl}`,
    '',
    'A Git build outside `CAMP01_GIT_VERSIONS` turns CAMP-01 red on its next main run: measure the new build, then extend the allow-list deliberately. Update `config/ci/runner-drift.json` once an image change is accepted. This issue closes itself when every leg reports clean.',
  ].join('\n');
}

/** Only a new or changed problem set notifies (create or comment). */
export function planIssue({ problems, openIssue, evidenceUrl }) {
  if (!problems.length)
    return openIssue
      ? { action: 'close', number: openIssue.number }
      : { action: 'none' };
  const body = issueBody(problems, evidenceUrl);
  if (!openIssue) return { action: 'create', body };
  const before = problemLines(openIssue.body);
  const same =
    before.length === problems.length &&
    problems.every((p, i) => p === before[i]);
  return same
    ? { action: 'none' }
    : { action: 'update', number: openIssue.number, body };
}

function ghCli(args) {
  return execFileSync('gh', args, { encoding: 'utf8', timeout: 60000 });
}

export async function report(
  { repo, dryRun = false },
  { gh = ghCli, log = console.log } = {},
) {
  const api = (endpoint) => JSON.parse(gh(['api', endpoint]));
  const labels = Object.keys(loadExpected());
  const { workflow_runs: listed } = api(
    `repos/${repo}/actions/workflows/desktop-packs.yml/runs?branch=main&status=completed&per_page=${LOOKBACK_RUNS}`,
  );
  const runs = [];
  for (const run of listed) {
    const { jobs } = api(
      `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`,
    );
    const annotations = jobs.flatMap((job) =>
      api(`repos/${repo}/check-runs/${job.id}/annotations?per_page=100`),
    );
    runs.push({ url: run.html_url, annotations });
    if (labels.every((label) => runs.some((r) => reportsFor(r, label).length)))
      break;
  }
  const problems = assessReports(labels, runs);
  const open = JSON.parse(
    gh([
      'issue',
      'list',
      '--repo',
      repo,
      '--state',
      'open',
      '--search',
      `"${ISSUE_TITLE}" in:title`,
      '--json',
      'number,title,body',
    ]),
  ).find((issue) => issue.title === ISSUE_TITLE);
  const plan = planIssue({
    problems,
    openIssue: open,
    evidenceUrl:
      runs[0]?.url ??
      `https://github.com/${repo}/actions/workflows/desktop-packs.yml`,
  });
  log(
    JSON.stringify({
      problems,
      plan: { action: plan.action, number: plan.number },
    }),
  );
  if (dryRun || plan.action === 'none') return plan;
  if (plan.action === 'create')
    gh([
      'issue',
      'create',
      '--repo',
      repo,
      '--title',
      ISSUE_TITLE,
      '--body',
      plan.body,
    ]);
  else if (plan.action === 'update') {
    gh([
      'issue',
      'edit',
      String(plan.number),
      '--repo',
      repo,
      '--body',
      plan.body,
    ]);
    gh([
      'issue',
      'comment',
      String(plan.number),
      '--repo',
      repo,
      '--body',
      'The drift changed; the issue body lists the current set.',
    ]);
  } else
    gh([
      'issue',
      'close',
      String(plan.number),
      '--repo',
      repo,
      '--comment',
      `Every leg reports clean in ${runs[0].url}.`,
    ]);
  return plan;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const index = process.argv.indexOf(`--${name}`);
    return index === -1 ? undefined : process.argv[index + 1];
  };
  const mode = process.argv[2];
  if (mode === 'check' && arg('label')) await check(arg('label'));
  else if (mode === 'report' && arg('repo'))
    await report({
      repo: arg('repo'),
      dryRun: process.argv.includes('--dry-run'),
    });
  else {
    console.error(
      'usage: check --label <runs-on label> | report --repo <owner/name> [--dry-run]',
    );
    process.exit(2);
  }
}
