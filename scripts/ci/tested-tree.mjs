#!/usr/bin/env node
// Decides whether a push to main repeats a finished pull request run.
//
// A complete PR Checks run (ready, "Lint and Test" passed) leaves an artifact
// named after the two things it tested: the tree of the merge commit and the
// main commit under it (testedName). A push to main repeats that run when
//  1. the pushed commit has the same tree on the same parent,
//  2. a successful pull request run of this repository left the artifact, and
//  3. PR Checks passed on that parent, so nothing the pull request's path
//     gates left out is still unchecked (a replaced or failed main run breaks
//     this chain, and the next push checks everything again), and
//  4. the push leaves main's saved Jest results usable. Pull requests start
//     from the results main saved last, so after a change of the lockfile or the
//     Jest config main runs once instead of every open pull request.
// Then PR Checks turns its test jobs off for the push and saves that run's Jest
// results as main's (keep-jest-results.mjs). One job counts only when that run
// really did it: Simulation Checks and Linux Pack, which pull requests mostly
// leave to main. It still runs when the push changes what the app holds. The
// daily run covers what else a pull request leaves to main. Any doubt, a missing
// answer or an API error means the push is checked in full. The daily run and
// manual runs never ask.
//
// Usage: node scripts/ci/tested-tree.mjs name    prints `name=...` (GITHUB_OUTPUT)
//        node scripts/ci/tested-tree.mjs repeat  prints `repeat=true|false`
//                                                 and, when true, `run=<run id>`
//                                                 and `pack=true|false`
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import cachedTests from '../jest/cached-tests.js';
import { isInApp } from './ci-changes.mjs';

const WORKFLOW = '.github/workflows/pr-checks.yml';
const PACK_JOB = 'Simulation Checks and Linux Pack';
const SHA = /^[0-9a-f]{40}$/;

export function testedName({ tree, parent }) {
  if (!SHA.test(tree) || !SHA.test(parent))
    throw new Error('Not a tree and its parent commit');
  return `tested-${tree}-on-${parent}`;
}

const passed = (run, event) =>
  run?.path === WORKFLOW &&
  run.event === event &&
  run.status === 'completed' &&
  run.conclusion === 'success';

/**
 * `{ repeat, reason, run, pack }`; `pack`: that run left the pack job to this
 * push. `api(path)` returns the parsed GitHub answer.
 */
export async function repeatsTestedRun(
  { event, ref, before, tree, parent, repo, changed },
  api,
) {
  const checkAll = (reason) => ({ repeat: false, reason });
  if (event !== 'push' || ref !== 'refs/heads/main')
    return checkAll('not a push to main');
  try {
    // A push of several commits has parents that no run may have checked.
    if (before !== parent) return checkAll('the push holds several commits');
    const global = changed.find(cachedTests.inEveryKey);
    if (global) return checkAll(`${global} empties the saved test results`);
    const name = testedName({ tree, parent });
    const { artifacts } = await api(
      `repos/${repo}/actions/artifacts?per_page=100&name=${name}`,
    );
    let tested;
    for (const { name: found, workflow_run: from } of artifacts) {
      // A fork's run could leave any artifact name.
      if (found !== name || from.head_repository_id !== from.repository_id)
        continue;
      const run = await api(`repos/${repo}/actions/runs/${from.id}`);
      if (passed(run, 'pull_request')) tested = run;
    }
    if (!tested) return checkAll('no complete pull request run tested it');
    const { workflow_runs: earlier } = await api(
      `repos/${repo}/actions/workflows/pr-checks.yml/runs?event=push&branch=main&per_page=100&head_sha=${parent}`,
    );
    if (!earlier.some((run) => run.head_sha === parent && passed(run, 'push')))
      return checkAll('PR Checks did not pass on the commit before it');
    const { jobs } = await api(
      `repos/${repo}/actions/runs/${tested.id}/jobs?per_page=100`,
    );
    const packed = jobs.some(
      ({ name: job, conclusion }) =>
        job === PACK_JOB && conclusion === 'success',
    );
    return {
      repeat: true,
      reason: tested.html_url,
      run: tested.id,
      pack: !packed && changed.some(isInApp),
    };
  } catch (error) {
    return checkAll(`could not tell: ${error.message}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { env } = process;
  const git = (rev) =>
    execFileSync('git', ['rev-parse', '--verify', rev], {
      encoding: 'utf8',
    }).trim();
  const checkout = () => ({ tree: git('HEAD^{tree}'), parent: git('HEAD^1') });
  let output;
  if (process.argv[2] === 'name') output = `name=${testedName(checkout())}`;
  else {
    let answer;
    try {
      answer = await repeatsTestedRun(
        {
          event: env.GITHUB_EVENT_NAME,
          ref: env.GITHUB_REF,
          before: env.BEFORE,
          repo: env.GITHUB_REPOSITORY,
          changed: execFileSync(
            'git',
            ['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD'],
            { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
          ).split('\0'),
          ...checkout(),
        },
        async (path) => {
          const response = await fetch(`https://api.github.com/${path}`, {
            headers: {
              Accept: 'application/vnd.github+json',
              Authorization: `Bearer ${env.GH_TOKEN}`,
            },
            signal: AbortSignal.timeout(8000),
          });
          if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`);
          return response.json();
        },
      );
    } catch (error) {
      answer = { repeat: false, reason: error.message };
    }
    console.log(
      answer.repeat
        ? `::notice title=Already tested::The same code passed ${answer.reason}, so the test jobs do not run again${answer.pack ? `, except ${PACK_JOB}, which it left out` : ''}.`
        : `Checking everything: ${answer.reason}`,
    );
    output = `repeat=${answer.repeat}`;
    if (answer.repeat) output += `\nrun=${answer.run}\npack=${answer.pack}`;
  }
  console.log(output);
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `${output}\n`);
}
