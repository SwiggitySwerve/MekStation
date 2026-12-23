import { createHash } from 'node:crypto';
import fs from 'node:fs';

import { median } from '../lib/statistics.mjs';

export const BUDGET_SCHEMA = 'mekstation/ci-budgets/v1';
export const METRICS_SCHEMA = 'mekstation/ci-budget-metrics/v1';
export const PACKAGE_METRICS_SCHEMA = 'mekstation/ci-package-metrics/v1';
export const WORKFLOW_INPUT_SCHEMA = 'mekstation/ci-producer-inputs/v1';
export const LIMIT_UNITS = Object.freeze({
  typicalPrJobs: 'jobs',
  unkeyableTests: 'files',
  repoWideKeys: 'files',
});
export const PACKAGE_METRIC_IDS = Object.freeze({
  web: ['standaloneStaticBytes', 'webZipBytes'],
  installers: ['installerBytes'],
});

/** Measurement validity only; package magnitude never controls acceptance. */
export function packageMetricValues(metrics) {
  if (metrics?.schema !== PACKAGE_METRICS_SCHEMA || metrics.unit !== 'bytes')
    throw new Error('Unknown package projection');
  const ids = PACKAGE_METRIC_IDS[metrics.kind ?? 'web'];
  if (!ids) throw new Error('Unknown package kind');
  return Object.fromEntries(
    ids.map((id) => {
      integer(metrics[id], `package ${id}`, 1);
      return [id, metrics[id]];
    }),
  );
}
/**
 * A timeout is a safety stop, not a target. The test jobs usually skip tests
 * whose saved result still holds, so their median says nothing about a run that
 * finds none (new Jest config, the daily run); that run must still finish.
 */
const MINIMUM_TIMEOUT_MINUTES = Object.freeze({
  'engine-tests': 20,
  'play-tests': 20,
  'server-tests': 20,
  'web-tests': 20,
  'catalog-and-model-tests': 20,
});

/** The one allowed `timeout-minutes` of a job with this measured median. */
export function timeoutMinutes(id, medianSeconds) {
  return Math.max(
    MINIMUM_TIMEOUT_MINUTES[id] ?? 1,
    Math.ceil((2 * medianSeconds) / 60),
  );
}

export const REPORTING_UNITS = Object.freeze({
  jobMinutes: 'minutes',
  criticalPathMs: 'ms',
});

/**
 * Count budgets are report-only (PARITY-PLAN §193.2): the job, cache-census
 * and dependency counts, their targets and the job-time reporting caps. Over
 * one is reported, never red, and raising one needs no approval. Timeouts,
 * profiles and any unknown ID are not counts.
 */
export function isReportOnlyBudgetId(id) {
  const parts = String(id).split('.');
  const [group, name, field] = parts;
  if (parts.length === 2 && (group === 'limits' || group === 'targets'))
    return Object.hasOwn(LIMIT_UNITS, name);
  if (parts.length === 2 && group === 'reporting')
    return Object.hasOwn(REPORTING_UNITS, name);
  return (
    parts.length === 3 &&
    group === 'dependencies' &&
    ['root', 'desktop'].includes(name) &&
    ['lockEntries', 'directDependencies'].includes(field)
  );
}

export function exactKeys(value, keys, context) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join('|') !== [...keys].sort().join('|')
  )
    throw new Error(`${context}: missing or unknown fields`);
}

function integer(value, context, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum)
    throw new Error(`${context}: expected integer >= ${minimum}`);
}

function positive(value, context) {
  if (!Number.isFinite(value) || value <= 0)
    throw new Error(`${context}: expected finite positive value`);
}

export function validateBudgets(config) {
  exactKeys(
    config,
    [
      'schema',
      'limits',
      'targets',
      'dependencies',
      'profiles',
      'timeouts',
      ...(Object.hasOwn(config ?? {}, 'reporting') ? ['reporting'] : []),
    ],
    'budget',
  );
  if (config.schema !== BUDGET_SCHEMA) throw new Error('Unknown budget schema');
  if (Object.hasOwn(config, 'reporting')) {
    exactKeys(config.reporting, Object.keys(REPORTING_UNITS), 'reporting');
    for (const [id, value] of Object.entries(config.reporting))
      positive(value, `reporting.${id}`);
  }
  // Legacy size limits are ignored on both sides (PARITY-PLAN §24).
  const legacyIds = Object.values(PACKAGE_METRIC_IDS).flat();
  exactKeys(
    config.limits,
    [
      ...Object.keys(LIMIT_UNITS),
      ...legacyIds.filter((id) => Object.hasOwn(config.limits ?? {}, id)),
    ],
    'limits',
  );
  for (const id of Object.keys(LIMIT_UNITS)) integer(config.limits[id], id);
  exactKeys(
    config.targets,
    ['typicalPrJobs', 'unkeyableTests', 'repoWideKeys'],
    'targets',
  );
  for (const [id, value] of Object.entries(config.targets)) {
    integer(value, `target ${id}`);
  }
  exactKeys(config.dependencies, ['root', 'desktop'], 'dependencies');
  for (const [scope, values] of Object.entries(config.dependencies)) {
    exactKeys(values, ['lockEntries', 'directDependencies'], scope);
    for (const [id, value] of Object.entries(values))
      integer(value, `${scope}.${id}`);
  }
  if (!Array.isArray(config.profiles) || config.profiles.length < 3)
    throw new Error('Representative path profiles missing');
  const names = new Set();
  for (const profile of config.profiles) {
    exactKeys(profile, ['id', 'paths', 'typical', 'reason'], 'profile');
    if (
      typeof profile.id !== 'string' ||
      !profile.id ||
      names.has(profile.id) ||
      typeof profile.typical !== 'boolean' ||
      typeof profile.reason !== 'string' ||
      !profile.reason ||
      !Array.isArray(profile.paths) ||
      !profile.paths.length ||
      profile.paths.some(
        (p) =>
          typeof p !== 'string' || !p || p.startsWith('/') || p.includes('..'),
      )
    )
      throw new Error('Invalid representative profile');
    names.add(profile.id);
  }
  if (!config.profiles.some((p) => p.typical))
    throw new Error('No typical PR profiles');
  if (!config.timeouts || !Object.keys(config.timeouts).length)
    throw new Error('Timeout budgets missing');
  for (const [id, timeout] of Object.entries(config.timeouts)) {
    exactKeys(
      timeout,
      ['minutes', 'medianSeconds', 'samples'],
      `timeout ${id}`,
    );
    integer(timeout.minutes, id, 1);
    if (!Number.isFinite(timeout.medianSeconds) || timeout.medianSeconds <= 0)
      throw new Error(`${id}: measured median missing`);
    if (!Array.isArray(timeout.samples) || !timeout.samples.length)
      throw new Error(`${id}: median samples missing`);
    for (const sample of timeout.samples) {
      exactKeys(sample, ['runId', 'job', 'seconds'], 'timeout sample');
      integer(sample.runId, 'runId', 1);
      integer(sample.seconds, 'seconds', 1);
      if (typeof sample.job !== 'string' || !sample.job)
        throw new Error('Sample job missing');
    }
    if (
      timeout.medianSeconds !==
      median(timeout.samples.map((sample) => sample.seconds))
    )
      throw new Error(`${id}: declared median differs from measured samples`);
    const minutes = timeoutMinutes(id, timeout.medianSeconds);
    if (timeout.minutes !== minutes)
      throw new Error(
        `${id}: timeout must be ${minutes}, from ceil(2 * recorded median / 60) and the job's minimum`,
      );
  }
  return config;
}

export function loadBudgets(file = 'config/ci/budgets.json') {
  return validateBudgets(
    JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')),
  );
}

/** PR Checks validates the merge tree; stale PR heads remain readable above. */
export function loadBudgetTree(file = 'config/ci/budgets.json') {
  const config = loadBudgets(file);
  if (Object.keys(config.limits).some((id) => id.endsWith('Bytes')))
    throw new Error(
      'Byte limits are forbidden in the budget tree (PARITY-PLAN §24)',
    );
  return config;
}

export function budgetConfigHash(file = 'config/ci/budgets.json') {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function budgetDescriptors(config) {
  return Object.entries(budgetValues(config)).map(([id, value]) => ({
    id,
    value,
    unit: id.startsWith('limits.')
      ? LIMIT_UNITS[id.slice(7)]
      : id.startsWith('reporting.')
        ? REPORTING_UNITS[id.slice(10)]
        : id.startsWith('timeouts.')
          ? 'minutes'
          : 'entries',
    ratchet: !id.startsWith('timeouts.') && !id.startsWith('reporting.'),
  }));
}

/** Optional advisory display caps; never a default or a hard runtime gate. */
export function reportingLimits(config) {
  validateBudgets(config);
  return { ...(config.reporting ?? {}) };
}

/** Policy gaps remain visible even when observed telemetry is unavailable. */
export function budgetTargetGaps(config, observedValues = null) {
  validateBudgets(config);
  if (
    observedValues !== null &&
    (typeof observedValues !== 'object' || Array.isArray(observedValues))
  )
    throw new Error('Observed budget values must be an object or null');
  return Object.entries(config.targets).map(([key, target]) => {
    const id = `limits.${key}`,
      observed = observedValues?.[id] ?? null;
    if (observed !== null && (!Number.isFinite(observed) || observed < 0))
      throw new Error(`Invalid observed budget value: ${id}`);
    return {
      id,
      unit: LIMIT_UNITS[key],
      enforced: config.limits[key],
      target,
      observed,
      gapToTarget: observed === null ? null : Math.max(0, observed - target),
      configuredGap: config.limits[key] - target,
    };
  });
}

/** Canonical numeric IDs consumed by approval and ratchet adapters. */
export function budgetValues(config) {
  validateBudgets(config);
  return Object.fromEntries([
    ...Object.keys(LIMIT_UNITS).map((id) => [
      `limits.${id}`,
      config.limits[id],
    ]),
    ...Object.entries(config.dependencies).flatMap(([scope, values]) =>
      Object.entries(values).map(([id, value]) => [
        `dependencies.${scope}.${id}`,
        value,
      ]),
    ),
    ...Object.entries(config.timeouts).map(([id, value]) => [
      `timeouts.${id}.minutes`,
      value.minutes,
    ]),
    ...Object.entries(config.reporting ?? {}).map(([id, value]) => [
      `reporting.${id}`,
      value,
    ]),
  ]);
}

/** Invalid additions/removals fail closed rather than disappearing from a delta. */
export function budgetRaises(base, head) {
  if (base === null) {
    if (head !== null) validateBudgets(head);
    return []; // Initial baseline: no previously enforced cap exists.
  }
  const before = budgetValues(base),
    after = budgetValues(head);
  const raises = [];
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    // A first finite reporting cap constrains a previously unconstrained metric.
    if (id.startsWith('reporting.') && !(id in before) && id in after) continue;
    if (!(id in after) || !(id in before) || after[id] > before[id])
      raises.push({ id, before: before[id] ?? null, after: after[id] ?? null });
  }
  for (const [id, value] of Object.entries(head.targets)) {
    if (value > base.targets[id])
      raises.push({
        id: `targets.${id}`,
        before: base.targets[id],
        after: value,
      });
  }
  // Dropping a typical profile is also a budget bypass requiring approval.
  for (const profile of base.profiles.filter((p) => p.typical)) {
    if (
      !head.profiles.some(
        (p) =>
          p.typical &&
          JSON.stringify(p.paths) === JSON.stringify(profile.paths),
      )
    )
      raises.push({ id: `profiles.${profile.id}`, before: 1, after: null });
  }
  return raises;
}

/** Lower only; timeout proposals carry their replacement measured samples. */
export function ratchetBudgets(config, proposals) {
  const values = budgetValues(config),
    next = structuredClone(config),
    seen = new Set();
  if (!Array.isArray(proposals)) throw new Error('Ratchet proposals missing');
  for (const proposal of proposals) {
    const timeout = proposal?.id?.startsWith('timeouts.');
    exactKeys(
      proposal,
      timeout ? ['id', 'value', 'medianSeconds', 'samples'] : ['id', 'value'],
      'ratchet',
    );
    const { id, value } = proposal;
    if (id.startsWith('reporting.')) {
      positive(value, id);
    } else integer(value, id);
    if (!(id in values) || seen.has(id) || value > values[id])
      throw new Error(`Not a lowering: ${id}`);
    seen.add(id);
    const parts = id.split('.');
    let target = next;
    for (const part of parts.slice(0, -1)) target = target[part];
    target[parts.at(-1)] = value;
    if (timeout) {
      target.samples = proposal.samples;
      target.medianSeconds = proposal.medianSeconds;
    }
  }
  return validateBudgets(next);
}

export function serializeBudgets(config) {
  return `${JSON.stringify(validateBudgets(config), null, 2)}\n`;
}
