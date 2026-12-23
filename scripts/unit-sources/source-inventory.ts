/**
 * Inventories the immutable mm-data Git objects; never converts or publishes a
 * catalog. Port of source_inventory.py.
 *
 * @spec unit-services: Immutable source inventory (establish-all-unit-data-parity)
 * Format discovery follows MegaMek MekFileParser.parse at
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587. An inventoried file is no evidence
 * of a loadable entity or a correct calculation.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { JsonValue } from '../unit-conversion/json';

import { readZip } from '../ci/zip.cjs';
import { compareText, parseJson, writeJson } from '../unit-conversion/json';
import { strip } from '../unit-conversion/python-values';
import { decodeUtf8 } from '../unit-conversion/source';
import { InventoryError, git, readBlobs } from './git';
import { SOURCE_ROOT, reconcileInventory } from './source-reconciliation';

export { InventoryError } from './git';

const SOURCE_FORMATS = new Set(['mtf', 'blk', 'bfs']);

export interface Entry {
  readonly path: string;
  readonly format: string | null;
  readonly kind: 'source' | 'archive' | 'other';
  readonly blob?: string;
  readonly mode?: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface Inventory {
  readonly schemaVersion: number;
  readonly repository: string;
  readonly commit: string;
  readonly sourceRoot: string;
  readonly entityLoading: string;
  readonly parity: string;
  readonly summary: {
    readonly trackedFiles: number;
    readonly sourceFiles: number;
    readonly byFormat: ReadonlyMap<string, number>;
    readonly archiveFiles: number;
    readonly archiveMembers: number;
    readonly otherFiles: number;
  };
  readonly entries: readonly Entry[];
}

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function formatOf(file: string): string {
  return path.posix.extname(file).toLowerCase().slice(1);
}

function archiveEntries(entry: { path: string }, content: Buffer): Entry[] {
  try {
    return readZip(content).flatMap((member) => {
      const format = formatOf(member.name);
      if (member.name.endsWith('/') || !SOURCE_FORMATS.has(format)) return [];
      if (member.flags & 1) throw new Error(`Encrypted member ${member.name}`);
      const payload = member.read();
      return [
        {
          path: `${entry.path}!/${member.name}`,
          kind: 'source' as const,
          format,
          bytes: payload.length,
          sha256: sha256(payload),
        },
      ];
    });
  } catch (error) {
    throw new InventoryError(
      `Cannot expand archive: ${entry.path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** The tracked files below the source root of one commit, with path and blob ID. */
function listTree(repo: string, commit: string) {
  const tree = git(repo, ['ls-tree', '-rz', commit, '--', SOURCE_ROOT]);
  const found = [];
  let start = 0;
  for (let end = tree.indexOf(0); end >= 0; end = tree.indexOf(0, start)) {
    const raw = tree.subarray(start, end);
    start = end + 1;
    const tab = raw.indexOf(0x09);
    const [mode = '', kind, blob = ''] = raw
      .toString('ascii', 0, tab)
      .split(' ');
    let file: string;
    try {
      file = decodeUtf8(raw.subarray(tab + 1), true);
    } catch {
      throw new InventoryError('Source path is not valid UTF-8');
    }
    if (kind !== 'blob' || (mode !== '100644' && mode !== '100755'))
      throw new InventoryError(
        `Cannot inventory non-regular source entry: ${file} (${mode})`,
      );
    const format = formatOf(file);
    found.push({
      path: file,
      format: format || null,
      kind: SOURCE_FORMATS.has(format)
        ? ('source' as const)
        : format === 'zip'
          ? ('archive' as const)
          : ('other' as const),
      blob,
      mode,
    });
  }
  return found.sort((left, right) => compareText(left.path, right.path));
}

/**
 * Byte-stable source records of one commit, independent of the Git worktree.
 *
 * All entries stay, also metadata and archive containers, so that a later
 * coverage report cannot shrink its denominator. The repository identity comes
 * from the caller and is not verified.
 */
export function buildInventory(
  repo: string,
  commit: string,
  {
    repository,
    archiveMembers = false,
  }: { readonly repository: string; readonly archiveMembers?: boolean },
): Inventory {
  if (!repository || repository !== strip(repository))
    throw new InventoryError(
      'Supply a nonempty repository identity without surrounding whitespace',
    );
  if (!/^([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(commit))
    throw new InventoryError(
      'Supply a full commit hash, not a branch or abbreviation',
    );
  const resolved = strip(
    git(repo, ['rev-parse', '--verify', `${commit}^{commit}`]).toString(),
  );
  if (resolved.toLowerCase() !== commit.toLowerCase())
    throw new InventoryError('Source revision must identify a commit directly');
  const tracked = listTree(repo, resolved);
  const empty = () =>
    new InventoryError(
      `Pinned tree contains no source definitions under ${SOURCE_ROOT}`,
    );
  if (
    !tracked.some(
      (entry) =>
        entry.kind === 'source' || (archiveMembers && entry.kind === 'archive'),
    )
  )
    throw empty();

  const entries: Entry[] = [];
  const members: Entry[] = [];
  for (const [entry, content] of readBlobs(repo, tracked)) {
    entries.push({
      ...entry,
      bytes: content.length,
      sha256: sha256(content),
    });
    if (archiveMembers && entry.kind === 'archive')
      members.push(...archiveEntries(entry, content));
  }
  const all = [...entries, ...members].sort((left, right) =>
    compareText(left.path, right.path),
  );
  if (new Set(all.map((entry) => entry.path)).size !== all.length)
    throw new InventoryError('Duplicate archive member path');
  const byFormat = new Map<string, number>();
  for (const entry of all)
    if (entry.kind === 'source')
      byFormat.set(
        String(entry.format),
        (byFormat.get(String(entry.format)) ?? 0) + 1,
      );
  if (byFormat.size === 0) throw empty();
  return {
    schemaVersion: 1,
    repository,
    commit: resolved,
    sourceRoot: SOURCE_ROOT,
    entityLoading: 'not-run',
    parity: 'not-run',
    summary: {
      trackedFiles: all.length - members.length,
      sourceFiles: [...byFormat.values()].reduce((sum, n) => sum + n, 0),
      byFormat: new Map(
        [...byFormat].sort(([left], [right]) => compareText(left, right)),
      ),
      archiveFiles: all.filter((entry) => entry.kind === 'archive').length,
      archiveMembers: members.length,
      otherFiles: all.filter((entry) => entry.kind === 'other').length,
    },
    entries: all,
  };
}

/** The inventory as the object to write; the keys of `entries` keep Python's order. */
function toJson(inventory: Inventory): Record<string, JsonValue> {
  return {
    ...inventory,
    summary: { ...inventory.summary },
    entries: inventory.entries.map((entry) => ({ ...entry })),
  };
}

function jsonLines(payload: Buffer): JsonValue[] {
  const lines = decodeUtf8(payload, true).split(/\r\n|\r|\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines.map(parseJson);
}

/** The command; writes the report to stdout only when the whole run succeeded. */
export function main(args: readonly string[]): number {
  try {
    const { values } = parseArgs({
      args: [...args],
      options: {
        repo: { type: 'string' },
        repository: { type: 'string' },
        commit: { type: 'string' },
        loads: { type: 'string' },
        exclusions: { type: 'string' },
      },
    });
    const { repo, repository, commit, loads, exclusions } = values;
    if (!repo || repository === undefined || !commit)
      throw new Error('--repo, --repository and --commit are required');
    if (exclusions && !loads)
      throw new InventoryError('--exclusions requires --loads');
    const inventory = buildInventory(repo, commit, {
      repository,
      archiveMembers: Boolean(loads),
    });
    const report = toJson(inventory);
    if (loads) {
      const payload = readFileSync(loads);
      const rules = exclusions
        ? parseJson(readFileSync(exclusions, 'utf8'))
        : [];
      report.reconciliation = reconcileInventory(
        inventory,
        jsonLines(payload),
        rules,
      );
      report.loadFileSha256 = sha256(payload);
      report.entityLoading = 'reconciled-java-loads';
    }
    process.stdout.write(`${writeJson(report, { indent: 2 })}\n`);
    return 0;
  } catch (error) {
    console.error(
      `Source inventory failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
