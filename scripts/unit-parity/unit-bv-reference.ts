/** Reference evidence is independent of converted-input receipts and BV parity. */
import { z } from 'zod';

import type { JsonValue } from '../unit-conversion/json';

import { compareText, Float, jsonEntries } from '../unit-conversion/json';
import { sourceKey } from './unit-bv-parity';

export const ReferenceTrustMode = z
  .enum(['report-only', 'blocking'])
  .default('report-only');
export type IReferenceTrustMode = z.infer<typeof ReferenceTrustMode>;

const Setting = z.union([z.string(), z.number().finite(), z.boolean()]);
const Settings = z
  .record(z.string().min(1), Setting)
  .refine(
    (values) => Object.keys(values).length > 0,
    'Settings evidence is empty',
  );
const commit = z.string().regex(/^[a-f0-9]{40}$/);
const Runtime = z
  .object({
    megamekCommit: commit,
    megameklabCommit: commit,
    mmDataCommit: commit,
    javaVersion: z.string().min(1),
    dependencyManifestSha256: sourceKey.sha256,
    compiledRuntimeManifestSha256: sourceKey.sha256,
    exporterSha256: sourceKey.sha256,
    verifierConfigSha256: sourceKey.sha256,
  })
  .catchall(z.string().min(1));
const Configuration = z.object({
  version: z.literal(1),
  runtime: Runtime,
  crew: Settings,
  network: Settings,
  bvOverrides: Settings,
});

/** Text of one settings block; neither key order nor a `Float` wrapper changes it. */
function blockKey(block: JsonValue): string {
  return JSON.stringify(
    [...(jsonEntries(block) ?? [])]
      .sort(([left], [right]) => compareText(left, right))
      .map(([key, value]) => [
        key,
        value instanceof Float ? value.value : value,
      ]),
  );
}

/**
 * The stored form of the per-source settings: `settings` holds each distinct
 * block once, in first-use order over the sorted paths, and `units` maps each
 * path to its index in that list.
 */
export function compactVerifierSettings(
  perPath: ReadonlyMap<string, JsonValue>,
): { settings: JsonValue[]; units: Map<string, number> } {
  const settings: JsonValue[] = [];
  const units = new Map<string, number>();
  const indexes = new Map<string, number>();
  for (const [path, block] of [...perPath].sort(([left], [right]) =>
    compareText(left, right),
  )) {
    const key = blockKey(block);
    let index = indexes.get(key);
    if (index === undefined) {
      index = settings.push(block) - 1;
      indexes.set(key, index);
    }
    units.set(path, index);
  }
  return { settings, units };
}

/** Gives each path its settings block again. The caller validates the indexes. */
export function expandVerifierSettings<T>(
  settings: readonly T[],
  units: Readonly<Record<string, number>>,
): Record<string, T | undefined> {
  return Object.fromEntries(
    Object.entries(units).map(([path, index]) => [path, settings[index]]),
  );
}

/** Refuses unknown keys, an index outside the list and unused or repeated blocks. */
const Policy = Configuration.extend({
  battleValueMode: z.string().min(1),
  settings: z.array(Settings),
  units: z.record(sourceKey.path, z.number().int().nonnegative()),
})
  .strict()
  .superRefine(({ settings, units }, context) => {
    const reject = (path: (string | number)[], message: string): void =>
      context.addIssue({ code: 'custom', path, message });
    const used = new Set<number>();
    for (const [path, index] of Object.entries(units)) {
      if (index >= settings.length)
        reject(['units', path], 'No settings block has this index');
      used.add(index);
    }
    const seen = new Set<string>();
    for (const [index, block] of settings.entries()) {
      const key = blockKey(block);
      if (!used.has(index))
        reject(['settings', index], 'Settings block is used by no source');
      if (seen.has(key))
        reject(['settings', index], 'Settings block is repeated');
      seen.add(key);
    }
  });
const Receipt = Configuration.extend({ referenceSha256: sourceKey.sha256 });
const ReferenceSettings = z.object({
  ...sourceKey,
  battleValue: z.object({ mode: z.string().min(1) }),
  construction: z.object({ settings: Settings }),
});

export interface IReferenceMismatch {
  field: string;
  expected: unknown;
  actual: unknown;
  reason: string;
}
export interface IReferenceTrustReport {
  ok: boolean;
  referenceSha256: string;
  mismatches: IReferenceMismatch[];
}

function atPath(value: unknown, keys: readonly PropertyKey[]): unknown {
  for (const key of keys) {
    if (typeof value !== 'object' || value === null || !(key in value))
      return null;
    const next: unknown = Reflect.get(value, key);
    value = next;
  }
  return value;
}

export function buildReferenceTrustReport(
  references: readonly unknown[],
  expected: unknown,
  actual: unknown,
  referenceSha256: string,
): IReferenceTrustReport {
  const mismatches: IReferenceMismatch[] = [];
  const policy = Policy.safeParse(expected);
  const receipt = Receipt.safeParse(actual);
  for (const [name, result, input] of [
    ['expectedReference', policy, expected],
    ['referenceProvenance', receipt, actual],
  ] as const) {
    if (!result.success)
      for (const issue of result.error.issues)
        mismatches.push({
          field: [name, ...issue.path].join('.'),
          expected: 'valid evidence',
          actual: atPath(input, issue.path),
          reason: issue.message,
        });
  }
  if (!policy.success || !receipt.success)
    return { ok: false, referenceSha256, mismatches };

  const compare = (field: string, want: unknown, got: unknown): void => {
    if (want !== got)
      mismatches.push({
        field,
        expected: want ?? null,
        actual: got ?? null,
        reason:
          want === undefined
            ? 'missingExpected'
            : got === undefined
              ? 'missingActual'
              : 'different',
      });
  };
  const compareFields = (
    field: string,
    want: Record<string, unknown>,
    got: Record<string, unknown>,
  ): void => {
    for (const key of [
      ...new Set([...Object.keys(want), ...Object.keys(got)]),
    ].sort())
      compare(`${field}.${key}`, want[key], got[key]);
  };
  compare('referenceSha256', receipt.data.referenceSha256, referenceSha256);
  for (const field of ['runtime', 'crew', 'network', 'bvOverrides'] as const)
    compareFields(field, policy.data[field], receipt.data[field]);

  const expectedSettings = expandVerifierSettings(
    policy.data.settings,
    policy.data.units,
  );
  const paths = new Set<string>();
  for (const [index, raw] of references.entries()) {
    const parsed = ReferenceSettings.safeParse(raw);
    const identity = z.object({ path: z.string() }).safeParse(raw);
    const label = `reference[${identity.success ? identity.data.path : index}]`;
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        mismatches.push({
          field: [label, ...issue.path].join('.'),
          expected: 'recorded reference settings',
          actual: atPath(raw, issue.path),
          reason: issue.message,
        });
      continue;
    }
    const row = parsed.data;
    paths.add(row.path);
    compare(
      `${label}.battleValue.mode`,
      policy.data.battleValueMode,
      row.battleValue.mode,
    );
    const settings = expectedSettings[row.path];
    if (settings === undefined)
      mismatches.push({
        field: `${label}.construction.settings`,
        expected: null,
        actual: row.construction.settings,
        reason: 'missingExpected',
      });
    else
      compareFields(
        `${label}.construction.settings`,
        settings,
        row.construction.settings,
      );
  }
  for (const path of Object.keys(expectedSettings).sort())
    if (!paths.has(path))
      mismatches.push({
        field: `reference[${path}]`,
        expected: 'source with recorded settings',
        actual: null,
        reason: 'missingActual',
      });
  if (references.length === 0)
    mismatches.push({
      field: 'reference',
      expected: 'nonempty reference',
      actual: [],
      reason: 'missingActual',
    });
  return { ok: mismatches.length === 0, referenceSha256, mismatches };
}
