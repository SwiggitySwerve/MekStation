/** Reads the workflow files for the tests that check how the CI jobs fit together. */
import fs from 'node:fs';
import path from 'node:path';
import picomatch from 'picomatch';
import { parseDocument } from 'yaml';

function parseWorkflowSource(text) {
  if (typeof text !== 'string')
    throw new TypeError('Workflow source must be text');
  const document = parseDocument(text, { uniqueKeys: true });
  if (document.errors.length) throw document.errors[0];
  const workflow = document.toJS();
  if (!workflow?.jobs || !Object.keys(workflow.jobs).length)
    throw new Error('Workflow jobs missing');
  return workflow;
}

export function readWorkflow(root) {
  return parseWorkflowSource(
    fs.readFileSync(path.join(root, '.github/workflows/pr-checks.yml'), 'utf8'),
  );
}

function readAllWorkflows(root) {
  return fs
    .readdirSync(path.join(root, '.github/workflows'))
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((file) => {
      const value = parseWorkflowSource(
        fs.readFileSync(path.join(root, '.github/workflows', file), 'utf8'),
      );
      if (
        typeof value.name !== 'string' ||
        !value.on ||
        typeof value.on !== 'object' ||
        Array.isArray(value.on) ||
        !value.jobs
      )
        throw new Error(`Unknown workflow shape: ${file}`);
      return { file, ...value };
    });
}

function matchesPaths(trigger, paths) {
  if (trigger === null || trigger === undefined) return true;
  if (typeof trigger !== 'object' || Array.isArray(trigger))
    throw new Error('Unknown PR trigger');
  if (trigger.paths && trigger['paths-ignore'])
    throw new Error('Mixed path filters unsupported');
  if (trigger.paths) {
    if (
      !Array.isArray(trigger.paths) ||
      trigger.paths.some((p) => typeof p !== 'string' || p.startsWith('!'))
    )
      throw new Error('Unknown paths filter');
    return paths.some((p) =>
      trigger.paths.some((pattern) =>
        picomatch.isMatch(p, pattern, { dot: true }),
      ),
    );
  }
  if (trigger['paths-ignore'])
    return paths.some(
      (p) =>
        !trigger['paths-ignore'].some((pattern) =>
          picomatch.isMatch(p, pattern, { dot: true }),
        ),
    );
  return true;
}

// Draft-to-ready is part of the ordinary PR lifecycle in this repository.
const TYPICAL_PR_TYPES = [
  'opened',
  'synchronize',
  'reopened',
  'ready_for_review',
];

function hasTypicalPrEvent(trigger) {
  if (trigger?.types === undefined) return true;
  if (
    !Array.isArray(trigger.types) ||
    !trigger.types.length ||
    trigger.types.some((type) => typeof type !== 'string')
  )
    throw new Error('Unknown PR event types');
  return trigger.types.some((type) => TYPICAL_PR_TYPES.includes(type));
}

/** Includes ALL induced workflow_run jobs. Unknown job conditions count active. */
export function inducedWorkflowCensus(root, paths) {
  const workflows = readAllWorkflows(root),
    included = new Set(),
    active = [];
  function include(workflow, chain) {
    if (chain.includes(workflow.name))
      throw new Error('Cyclic workflow_run graph');
    if (included.has(workflow.file)) return;
    included.add(workflow.file);
    if (workflow.file !== 'pr-checks.yml') {
      for (const [id, job] of Object.entries(workflow.jobs))
        active.push(
          ...expandJob(id, job).map((entry) => ({
            workflow: workflow.name,
            file: workflow.file,
            ...entry,
            condition: job.if ?? null,
            active: true,
          })),
        );
    }
    for (const candidate of workflows) {
      const trigger = candidate.on.workflow_run;
      if (!trigger) continue;
      if (!Array.isArray(trigger.workflows) || !Array.isArray(trigger.types))
        throw new Error(`Unknown workflow_run: ${candidate.file}`);
      if (trigger.workflows.includes(workflow.name))
        include(candidate, [...chain, workflow.name]);
    }
  }
  for (const workflow of workflows) {
    for (const event of ['pull_request', 'pull_request_target']) {
      if (
        Object.hasOwn(workflow.on, event) &&
        matchesPaths(workflow.on[event], paths) &&
        hasTypicalPrEvent(workflow.on[event])
      )
        include(workflow, []);
    }
  }
  return {
    jobs: active,
    files: [...included].sort(),
    otherEvents: workflows
      .filter((w) => !included.has(w.file))
      .map((w) => ({
        file: w.file,
        name: w.name,
        events: Object.keys(w.on),
        types: Object.fromEntries(
          Object.entries(w.on).map(([event, trigger]) => [
            event,
            trigger?.types ?? null,
          ]),
        ),
      })),
  };
}

// The aggregator reports as the required check except on a draft, whose partial
// run gets a name branch protection does not know.
export const AGGREGATOR = 'Lint and Test';
export const AGGREGATOR_NAME = `\${{ github.event_name == 'pull_request' && github.event.pull_request.draft && 'Draft checks (mark ready to run the rest)' || '${AGGREGATOR}' }}`;

// GitHub reports a matrix job whose leg was never acquired as `abandoned`.
const RETRY_IF =
  /^!cancelled\(\) && (.+) && \(needs\.([\w-]+)\.result == 'cancelled' \|\| needs\.\2\.result == 'abandoned'\)$/;

/**
 * A retry job's `if:` is `!cancelled() && <detect-changes gates> &&
 * (needs.<job>.result == 'cancelled' || needs.<job>.result == 'abandoned')`;
 * returns that job id, else null.
 */
export function jobRetryOf(job) {
  if (typeof job.if !== 'string') return null;
  const match = RETRY_IF.exec(job.if);
  if (!match) return null;
  const needs = Array.isArray(job.needs) ? job.needs : [job.needs];
  if (!needs.includes(match[2]))
    throw new Error(`Retry does not need its job: ${job.if}`);
  return match[2];
}

/**
 * A job-level `if:` is null or a conjunction
 * of detect-changes gates; a retry job's gates are those inside its retry condition (it counts as
 * running wherever they hold, the worst case).
 */
export function jobGate(job) {
  if (job.if === undefined || job.if === 'always()') return null;
  if (typeof job.if !== 'string')
    throw new Error(`Unknown job condition: ${job.if}`);
  const condition = jobRetryOf(job) ? RETRY_IF.exec(job.if)[1] : job.if;
  return condition.split(' && ').map((term) => {
    const match = /^needs\.detect-changes\.outputs\.([\w-]+) == 'true'$/.exec(
      term,
    );
    if (!match) throw new Error(`Unknown job condition: ${job.if}`);
    return match[1];
  });
}

export function expandJob(id, job) {
  if (!job || typeof job !== 'object' || job.uses)
    throw new Error(`${id}: unknown job shape`);
  if (!job.strategy) return [{ id, matrix: {} }];
  const matrix = job.strategy.matrix;
  if (
    !matrix ||
    typeof matrix !== 'object' ||
    Array.isArray(matrix) ||
    matrix.exclude
  )
    throw new Error(`${id}: unsupported matrix`);
  const axes = Object.keys(matrix).filter((key) => key !== 'include');
  if (matrix.include && axes.length)
    throw new Error(`${id}: mixed include matrix is unsupported`);
  if (matrix.include) {
    if (!Array.isArray(matrix.include) || !matrix.include.length)
      throw new Error(`${id}: empty include matrix`);
    return matrix.include.map((values) => ({ id, matrix: values }));
  }
  let rows = [{}];
  for (const axis of axes) {
    if (!Array.isArray(matrix[axis]) || !matrix[axis].length)
      throw new Error(`${id}: dynamic/empty matrix`);
    rows = rows.flatMap((row) =>
      matrix[axis].map((value) => ({ ...row, [axis]: value })),
    );
  }
  if (!axes.length) throw new Error(`${id}: empty matrix`);
  return rows.map((values) => ({ id, matrix: values }));
}
