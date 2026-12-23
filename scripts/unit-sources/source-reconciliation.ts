/**
 * Joins immutable source entries to external Java loads; never infers a load.
 * Port of source_reconciliation.py.
 */
import type { JsonValue } from '../unit-conversion/json';

import {
  compareText,
  isJsonArray,
  jsonEntries,
  jsonNumber,
} from '../unit-conversion/json';
import { repr } from '../unit-conversion/python-values';

export const SOURCE_ROOT = 'data/mekfiles';
const ROOT = `${SOURCE_ROOT}/`;
const IDENTITY_FIELDS = ['entityClass', 'chassis', 'model'] as const;
const STATUSES = ['loaded', 'failed', 'excluded', 'pending'] as const;
const RULE_KEYS = [
  'path',
  'prefix',
  'format',
  'status',
  'reason',
  'entityClass',
];

type Status = (typeof STATUSES)[number];
type Fields = ReadonlyMap<string, JsonValue>;

export interface InventoryEntry {
  readonly path: string;
  readonly kind: string;
  readonly sha256: string;
}

/** Python's truth value of a JSON value. */
function truthy(value: JsonValue | undefined): boolean {
  const number = jsonNumber(value);
  if (number !== undefined) return number !== 0;
  if (isJsonArray(value)) return value.length > 0;
  const entries = jsonEntries(value);
  return entries ? entries.length > 0 : Boolean(value);
}

function fieldsOf(value: JsonValue | undefined): Fields | undefined {
  const entries = jsonEntries(value);
  return entries && new Map(entries);
}

function required(fields: Fields, key: string): JsonValue {
  const value = fields.get(key);
  if (value === undefined) throw new Error(repr(key));
  return value;
}

/** A path relative to the source root, without empty, dot or drive parts. */
function sourcePath(value: JsonValue | undefined): string {
  const invalid = () => new Error(`Invalid source path: ${repr(value)}`);
  if (typeof value !== 'string' || !value || value.includes('\\'))
    throw invalid();
  const relative = value.startsWith(ROOT) ? value.slice(ROOT.length) : value;
  if (
    relative.split('/').some((part) => ['', '.', '..'].includes(part)) ||
    relative.includes(':')
  )
    throw invalid();
  return relative;
}

/** Checks the owner-maintained source scope without reading any load. */
export function validateSourceExclusions(exclusions: JsonValue): Fields[] {
  if (!isJsonArray(exclusions)) throw new Error('Exclusions must be a list');
  return exclusions.map((value) => {
    const rule = fieldsOf(value);
    const status = rule?.get('status');
    if (
      !rule ||
      [...rule.keys()].some((key) => !RULE_KEYS.includes(key)) ||
      (status !== 'excluded' && status !== 'pending') ||
      !truthy(rule.get('reason')) ||
      !['path', 'prefix', 'format'].some((key) => truthy(rule.get(key)))
    )
      throw new Error(`Invalid exclusion: ${repr(value)}`);
    if (truthy(rule.get('path'))) sourcePath(rule.get('path'));
    const prefix = rule.get('prefix');
    if (truthy(prefix)) {
      const text = String(prefix);
      if (!text.endsWith('/') || text.startsWith(ROOT))
        throw new Error(
          'Exclusion prefix must be source-relative and end in /',
        );
      sourcePath(text.slice(0, -1));
    }
    return rule;
  });
}

/** The one rule of a validated scope table that covers a path, with its index. */
export function findSourceExclusion(
  value: string,
  exclusions: readonly Fields[],
): readonly [number, Fields] | undefined {
  const file = sourcePath(value);
  const format = (file.split('.').at(-1) ?? '').toLowerCase();
  const matches = [...exclusions.entries()].filter(
    ([, rule]) =>
      (!rule.has('path') || file === sourcePath(rule.get('path'))) &&
      (!rule.has('prefix') || file.startsWith(String(rule.get('prefix')))) &&
      (!rule.has('format') || format === rule.get('format')),
  );
  if (matches.length > 1) throw new Error(`Overlapping exclusions: ${file}`);
  return matches[0];
}

interface Load {
  readonly fields: Fields;
  readonly status: 'loaded' | 'failed';
  readonly sha256: string;
}

interface Row {
  readonly path: string;
  readonly family: string;
  readonly entityClass: string;
  readonly status: Status;
  readonly archiveMember: boolean;
  readonly inventoryPresent: boolean;
  readonly identity?: readonly string[];
  readonly record: Readonly<Record<string, JsonValue>>;
}

function indexLoads(loads: readonly JsonValue[]): Map<string, Load> {
  const indexed = new Map<string, Load>();
  for (const value of loads) {
    const fields = fieldsOf(value);
    if (!fields) throw new Error('Load rows must be objects');
    const file = sourcePath(required(fields, 'path'));
    if (indexed.has(file)) throw new Error(`Duplicate load row: ${file}`);
    const sha256 = fields.get('sha256');
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256))
      throw new Error(`Invalid load hash: ${file}`);
    const status = fields.get('status');
    if (status !== 'loaded' && status !== 'failed')
      throw new Error(`Invalid load status: ${file}`);
    if (
      status === 'loaded' &&
      (!truthy(fields.get('entityClass')) ||
        IDENTITY_FIELDS.some((key) => typeof fields.get(key) !== 'string'))
    )
      throw new Error(`Missing loaded identity: ${file}`);
    if (status === 'failed' && !truthy(fields.get('failure')))
      throw new Error(`Missing failure reason: ${file}`);
    indexed.set(file, { fields, status, sha256 });
  }
  return indexed;
}

function toRow(
  file: string,
  entry: InventoryEntry | undefined,
  load: Load | undefined,
  rule: Fields | undefined,
): Row {
  const sha256 = (entry ?? load)?.sha256 ?? '';
  const status = (rule ? rule.get('status') : load?.status) as Status;
  let family = file.split('/')[0] ?? '';
  const loadClass = load?.fields.get('entityClass');
  const entityClass = String(
    truthy(loadClass) ? loadClass : (rule?.get('entityClass') ?? 'unknown'),
  );
  if (rule?.get('status') === 'pending') family = 'battlefield-support-pending';
  const record: Record<string, JsonValue> = {
    path: ROOT + file,
    sha256,
    family,
    archiveMember: file.includes('!/'),
    inventoryPresent: entry !== undefined,
    entityClass,
    status,
  };
  if (rule) record.reason = required(rule, 'reason');
  let identity: string[] | undefined;
  if (load) {
    record.loadStatus = load.status;
    if (load.status === 'loaded') {
      identity = IDENTITY_FIELDS.map((key) => String(load.fields.get(key)));
      record.designIdentity = identity;
    } else {
      const failure = required(load.fields, 'failure');
      if (!rule) record.reason = failure;
      record.loadFailure = failure;
    }
    for (const key of ['stageFailure', 'failedEquipment']) {
      const value = load.fields.get(key);
      if (value !== undefined) record[key] = value;
    }
  }
  return {
    path: ROOT + file,
    family,
    entityClass,
    status,
    archiveMember: file.includes('!/'),
    inventoryPresent: entry !== undefined,
    identity: status === 'loaded' ? identity : undefined,
    record,
  };
}

/** Written to the report as it stands, so it is a `type`: an interface is no JsonObject. */
type Counts = Record<
  Status | 'sourceEntries' | 'archiveMembers' | 'uniqueDesigns',
  number
>;

function counts(rows: readonly Row[]): Counts {
  const [loaded, failed, excluded, pending] = STATUSES.map(
    (status) => rows.filter((row) => row.status === status).length,
  );
  return {
    loaded: loaded ?? 0,
    failed: failed ?? 0,
    excluded: excluded ?? 0,
    pending: pending ?? 0,
    sourceEntries: rows.filter((row) => row.inventoryPresent).length,
    archiveMembers: rows.filter((row) => row.archiveMember).length,
    uniqueDesigns: new Set(
      rows.flatMap((row) =>
        row.identity ? [JSON.stringify(row.identity)] : [],
      ),
    ).size,
  };
}

/** Counts per group, in the order of the group names. */
function grouped(
  rows: readonly Row[],
  key: 'family' | 'entityClass',
): ReadonlyMap<string, Counts> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row[key]);
    if (group) group.push(row);
    else groups.set(row[key], [row]);
  }
  return new Map(
    [...groups]
      .sort(([left], [right]) => compareText(left, right))
      .map(([name, group]) => [name, counts(group)]),
  );
}

function compareIdentity(
  left: readonly string[],
  right: readonly string[],
): number {
  for (let index = 0; index < left.length; index += 1) {
    const order = compareText(left[index] ?? '', right[index] ?? '');
    if (order !== 0) return order;
  }
  return 0;
}

type Design = {
  readonly designIdentity: readonly string[];
  readonly sourceRows: readonly string[];
};

type Reconciliation = {
  readonly totals: Counts;
  readonly byFamily: ReadonlyMap<string, Counts>;
  readonly byClass: ReadonlyMap<string, Counts>;
  readonly exclusions: readonly Fields[];
  readonly rows: readonly Row['record'][];
  readonly duplicateDesigns: readonly Design[];
};

/**
 * Counts exact [class, chassis, model] identities and keeps every source row.
 *
 * Exclusions waive absent loads only, never hash mismatches or malformed loads.
 * Pending records keep unresolved owner scope apart from exclusions. Family is
 * the source folder; concrete Java classes are counted separately.
 */
export function reconcileInventory(
  inventory: { readonly entries: readonly InventoryEntry[] },
  loads: readonly JsonValue[],
  exclusions: JsonValue = [],
): Reconciliation {
  const found = inventory.entries.filter((entry) => entry.kind === 'source');
  const sources = new Map(
    found.map((entry) => [sourcePath(entry.path), entry]),
  );
  if (sources.size !== found.length)
    throw new Error('Duplicate inventory path');
  const indexed = indexLoads(loads);
  const rules = validateSourceExclusions(exclusions);
  const used = new Set<number>();
  const rows: Row[] = [];
  const paths = [...new Set([...sources.keys(), ...indexed.keys()])];
  for (const file of paths.sort(compareText)) {
    const entry = sources.get(file);
    const load = indexed.get(file);
    const match = findSourceExclusion(file, rules);
    if (match) used.add(match[0]);
    const rule = match?.[1];
    if (!entry && !rule) throw new Error(`Extra load row: ${file}`);
    if (!load && !rule) throw new Error(`Missing load row: ${file}`);
    if (entry && load && entry.sha256 !== load.sha256)
      throw new Error(`Hash mismatch: ${file}`);
    rows.push(toRow(file, entry, load, rule));
  }
  if (used.size !== rules.length) throw new Error('Unused exclusion rule');

  const identities = new Map<
    string,
    { designIdentity: readonly string[]; sourceRows: string[] }
  >();
  for (const row of rows) {
    if (!row.identity) continue;
    const key = JSON.stringify(row.identity);
    const known = identities.get(key);
    if (known) known.sourceRows.push(row.path);
    else
      identities.set(key, {
        designIdentity: row.identity,
        sourceRows: [row.path],
      });
  }
  return {
    totals: counts(rows),
    byFamily: grouped(rows, 'family'),
    byClass: grouped(rows, 'entityClass'),
    exclusions: rules,
    rows: rows.map((row) => row.record),
    duplicateDesigns: [...identities.values()]
      .filter((design) => design.sourceRows.length > 1)
      .sort((left, right) =>
        compareIdentity(left.designIdentity, right.designIdentity),
      ),
  };
}
