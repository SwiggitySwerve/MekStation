#!/usr/bin/env node
// Wait, inside a running workflow, for an artifact that another job of the
// same run uploads part-way through.
//
//   node scripts/ci/wait-for-artifact.mjs <artifact> <producer job name>
//
// `needs:` waits for the producer's whole job; Build Test needs only the
// web-build upload, which Simulation Checks makes right after its build and
// minutes before its timing budgets and Linux pack end. An upload is listed by
// the REST API as soon as it finishes (artifacts v4). This exits 0 once an
// artifact with that name, uploaded since the producer's latest attempt
// started, is listed, and exits 1 once the producer has completed without one.
// The job's timeout-minutes bounds the wait.

import { fileURLToPath } from 'node:url';

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Resolves with the artifact once it is listed; rejects when the producer
 * job completed without uploading it. `api(path)` returns parsed JSON for a
 * path under /repos/{owner}/{repo}/actions/runs/{run_id}/.
 */
export async function waitForArtifact({
  api,
  artifact,
  job,
  intervalMs = 5000,
  sleep = sleepMs,
  log = console.log,
}) {
  for (let attempt = 1; ; attempt++) {
    try {
      // The job is read before the artifacts: an upload that lands between
      // the two reads is then still seen, never mistaken for a missing one.
      const { jobs } = await api('jobs?filter=latest&per_page=100');
      const producer = jobs.find((entry) => entry.name === job);
      const { artifacts } = await api(
        `artifacts?name=${encodeURIComponent(artifact)}&per_page=100`,
      );
      // A re-run lists the earlier attempt's upload too; only one made
      // since the producer's latest attempt started counts.
      const found = producer?.started_at
        ? artifacts.find(
            (entry) =>
              entry.name === artifact &&
              !entry.expired &&
              Date.parse(entry.created_at) >= Date.parse(producer.started_at),
          )
        : undefined;
      if (found) {
        log(`${artifact} is listed (id ${found.id}, poll ${attempt})`);
        return found;
      }
      if (producer?.status === 'completed')
        throw Object.assign(
          new Error(
            `${job} completed (${producer.conclusion}) without uploading ${artifact}`,
          ),
          { final: true },
        );
      log(
        `waiting for ${artifact} from ${job} (${producer?.status ?? 'not listed'})`,
      );
    } catch (error) {
      if (error.final) throw error;
      // A failed API call is retried on the next poll.
      log(`poll ${attempt} failed: ${error.message}`);
    }
    await sleep(intervalMs);
  }
}

function githubApi(env) {
  const base = `${env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}/`;
  return async (path) => {
    const response = await fetch(base + path, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${env.GH_TOKEN}`,
        'x-github-api-version': '2022-11-28',
      },
    });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.json();
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [artifact, job] = process.argv.slice(2);
  if (!artifact || !job) {
    console.error(
      'usage: wait-for-artifact.mjs <artifact> <producer job name>',
    );
    process.exit(2);
  }
  waitForArtifact({ api: githubApi(process.env), artifact, job }).catch(
    (error) => {
      console.error(`::error::${error.message}`);
      process.exit(1);
    },
  );
}
