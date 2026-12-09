#!/usr/bin/env node
// Runner toolchain drift sentinel. A hosted image bump (windows-latest moving
// to Git 2.56.1.windows.1, run 47782103043) left CAMP-01 red on main for days
// because nothing read the non-gating run. Each Desktop Packs leg runs both
// halves, on each main push and on its daily schedule:
//   check - compares the runner's facts with config/ci/runner-drift.json,
//           leaves a "Runner drift" warning per mismatch (else one "Runner
//           drift clean" notice) and records the result in RUNNER_TEMP. It
//           never fails the leg.
//   issue - on trusted main events only, keeps this leg's own
//           "Runner image drift: <label>" issue: opens or updates it while
//           the leg drifts, closes it when the leg is clean. Its own errors
//           become a warning; it never fails the leg either.
// CAMP-01 itself still fails closed on an unknown Git: this only names the
// drift, it never widens CAMP01_GIT_VERSIONS (scripts/qc/camp01-git-trust.mjs).
// Usage: runner-drift.mjs check --label <runs-on label>
//        runner-drift.mjs issue --label <runs-on label> [--dry-run]
//        (issue needs GH_TOKEN with issues:write and GITHUB_REPOSITORY)

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DRIFT_TITLE = 'Runner drift';
export const CLEAN_TITLE = 'Runner drift clean';
export const ISSUE_ERROR_TITLE = 'Runner drift issue';
export const issueTitle = (label) => `Runner image drift: ${label}`;
const EXPECTED = new URL('../../config/ci/runner-drift.json', import.meta.url);
// Pull requests never reach the issue half, even if a later trigger adds them.
const TRUSTED_EVENTS = ['push', 'schedule', 'workflow_dispatch'];

export function loadExpected(file = EXPECTED) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Fail closed: a fact that is missing, unknown or unexpected is drift. */
export function compareRunnerFacts({ label, expected, facts, gitAllowList }) {
  const want = Object.hasOwn(expected, label) ? expected[label] : undefined;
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
  if (process.env.RUNNER_TEMP) {
    try {
      fs.writeFileSync(
        resultFile(label, process.env.RUNNER_TEMP),
        JSON.stringify({ label, facts, drift }),
      );
    } catch (error) {
      console.log(
        `::warning title=${DRIFT_TITLE}::${escapeData(`[${label}] could not write drift result: ${error.message}`)}`,
      );
    }
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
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
    } catch (error) {
      console.log(
        `::warning title=${DRIFT_TITLE}::${escapeData(`[${label}] could not write step summary: ${error.message}`)}`,
      );
    }
  }
}

export const resultFile = (label, dir) =>
  path.join(dir, `runner-drift-${label}.json`);

export const trustedEvent = (env) =>
  TRUSTED_EVENTS.includes(env.GITHUB_EVENT_NAME) &&
  env.GITHUB_REF === 'refs/heads/main';

/** This leg's drift lines; a missing or unreadable check result is drift. */
export function readDrift(label, dir) {
  const unverified = [
    `the check step left no drift result for ${label}, so this leg's runner is unverified`,
  ];
  if (!dir) return unverified;
  try {
    const result = JSON.parse(fs.readFileSync(resultFile(label, dir), 'utf8'));
    if (result.label === label && Array.isArray(result.drift))
      return result.drift;
  } catch {
    // Falls through: no usable result is itself a problem (fail closed).
  }
  return unverified;
}

/** Dedupe: the oldest open bot-authored issue with this leg's exact title, if any. */
export function findOpenIssue(issues, label) {
  return issues
    .filter(
      (issue) =>
        !issue.pull_request &&
        issue.user?.type === 'Bot' &&
        issue.user?.login === 'github-actions[bot]' &&
        issue.title === issueTitle(label),
    )
    .sort((a, b) => a.number - b.number)[0];
}

const normalizeProblem = (line) =>
  String(line)
    .replace(/[\r\n]+/g, ' ')
    .trim();

const problemLines = (body) =>
  (body ?? '')
    .split(/\r?\n/)
    .filter((line) => line.startsWith('- '))
    .map((line) => normalizeProblem(line.slice(2)));

export function issueBody(label, problems, evidenceUrl) {
  return [
    `The runner drift sentinel (\`scripts/ci/runner-drift.mjs\`) in the Desktop Packs \`${label}\` leg found a runner that differs from \`config/ci/runner-drift.json\`.`,
    '',
    ...problems.map((problem) => `- ${normalizeProblem(problem)}`),
    '',
    `Latest evidence: ${evidenceUrl}`,
    '',
    'A Git build outside `CAMP01_GIT_VERSIONS` turns CAMP-01 red on its next main run: measure the new build, then extend the allow-list deliberately. Update `config/ci/runner-drift.json` once an image change is accepted. This issue closes itself when this leg reports clean.',
  ].join('\n');
}

/** Only a new or changed problem set notifies (create or comment). */
export function planIssue({ label, problems, openIssue, evidenceUrl }) {
  const normalized = problems.map(normalizeProblem);
  if (!normalized.length)
    return openIssue
      ? { action: 'close', number: openIssue.number }
      : { action: 'none' };
  const body = issueBody(label, normalized, evidenceUrl);
  if (!openIssue) return { action: 'create', body };
  const before = problemLines(openIssue.body);
  const same =
    before.length === normalized.length &&
    normalized.every((p, i) => p === before[i]);
  return same
    ? { action: 'none', number: openIssue.number }
    : { action: 'update', number: openIssue.number, body };
}

function ghCli(args) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    timeout: 60000,
    maxBuffer: 16 * 1024 * 1024,
  });
}

/** The issue half. It never throws: its own errors become one warning. */
export function upkeepIssue(
  { label, dryRun = false },
  { env = process.env, gh = ghCli, log = console.log } = {},
) {
  if (!trustedEvent(env)) {
    log(
      `Runner drift issue skipped: ${env.GITHUB_EVENT_NAME ?? 'no event'} on ${env.GITHUB_REF ?? 'no ref'} is not a trusted main event.`,
    );
    return { action: 'skip' };
  }
  try {
    const repo = env.GITHUB_REPOSITORY;
    if (!repo) throw new Error('GITHUB_REPOSITORY is not set');
    const evidenceUrl = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repo}/actions/runs/${env.GITHUB_RUN_ID}`;
    const problems = readDrift(label, env.RUNNER_TEMP ?? '');
    // Paginated REST listing filtered to github-actions[bot], not search
    // (search lags) and not unpaginated issue list (silently truncates or
    // mixes external authors). --slurp wraps pages as arrays; flat() merges.
    const issues = JSON.parse(
      gh([
        'api',
        '--paginate',
        '--slurp',
        `repos/${repo}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100`,
      ]),
    ).flat();
    const plan = planIssue({
      label,
      problems,
      openIssue: findOpenIssue(issues, label),
      evidenceUrl,
    });
    log(
      JSON.stringify({
        label,
        problems,
        plan: { action: plan.action, number: plan.number },
      }),
    );
    if (dryRun || plan.action === 'none') return plan;
    const title = issueTitle(label);
    if (plan.action === 'create')
      gh([
        'issue',
        'create',
        '--repo',
        repo,
        '--title',
        title,
        '--body',
        plan.body,
      ]);
    else if (plan.action === 'update') {
      const number = String(plan.number);
      gh(['issue', 'edit', number, '--repo', repo, '--body', plan.body]);
      gh([
        'issue',
        'comment',
        number,
        '--repo',
        repo,
        '--body',
        `The drift changed in ${evidenceUrl}; the issue body lists the current set.`,
      ]);
    } else
      gh([
        'issue',
        'close',
        String(plan.number),
        '--repo',
        repo,
        '--comment',
        `The ${label} leg reports clean in ${evidenceUrl}.`,
      ]);
    return plan;
  } catch (error) {
    log(
      `::warning title=${ISSUE_ERROR_TITLE}::${escapeData(`[${label}] could not keep the drift issue: ${error.message}`)}`,
    );
    return { action: 'error', message: error.message };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const index = process.argv.indexOf(`--${name}`);
    return index === -1 ? undefined : process.argv[index + 1];
  };
  const mode = process.argv[2];
  if (mode === 'check' && arg('label')) await check(arg('label'));
  else if (mode === 'issue' && arg('label'))
    upkeepIssue({
      label: arg('label'),
      dryRun: process.argv.includes('--dry-run'),
    });
  else {
    console.error(
      'usage: check --label <runs-on label> | issue --label <runs-on label> [--dry-run]',
    );
    process.exit(2);
  }
}
