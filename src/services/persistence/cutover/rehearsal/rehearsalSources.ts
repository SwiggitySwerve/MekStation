/**
 * Required, explicit copy locations. Every supplied directory is a closed
 * inventory. A missing store must be reported as absent, never inferred.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import {
  parseBrowserSnapshot,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';

import { getSQLiteService } from '../../SQLiteService';
import {
  FileRecordKind,
  inventoryFiles,
  type IFileRecordRequest,
  type IFileInventory,
} from '../files';
import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';
import {
  digestFile,
  SIDECARS,
  type IFileDigest,
} from '../sqlite/sqliteCopyFiles';
import {
  checkCopyPath,
  isSameOrInside,
  assertApartFromSources,
} from '../sqlite/sqliteCopyPaths';

const location = z.string().min(1);
const rehearsalInput = z.strictObject({
  copiesOnly: z.literal(true),
  writersStopped: z.literal(true),
  campaign: location,
  matches: location.nullable(),
  browser: location.nullable(),
  files: z
    .strictObject({
      root: location,
      records: z
        .array(z.strictObject({ path: location, kind: z.enum(FileRecordKind) }))
        .readonly(),
    })
    .nullable(),
  output: location,
});
export type IRehearsalInput = z.infer<typeof rehearsalInput>;

interface IBrowserCopy extends IFileDigest {
  readonly snapshot: IBrowserStoreSnapshot;
}

interface IRehearsalSources {
  readonly sourceHash: string;
  readonly sources: { label: string; path: string }[];
  readonly files: IFileInventory | null;
  readonly browser: IBrowserCopy | null;
}

export function readRehearsalInput(value: unknown): IRehearsalInput {
  const parsed = rehearsalInput.safeParse(value);
  if (!parsed.success)
    throw new Error(
      'Supply all copy locations or explicit null, with writers stopped and copies only.',
    );
  return parsed.data;
}

export function proof(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

export async function readBrowserCopy(file: string): Promise<IBrowserCopy> {
  checkCopyPath(file, 'file');
  const bytes = await readFile(file);
  const result = parseBrowserSnapshot(bytes.toString('utf8'));
  if (!result.ok) throw new Error('Browser snapshot proof failed.');
  return {
    snapshot: result.snapshot,
    sha256: sha256Hex(bytes),
    bytes: bytes.byteLength,
  };
}

async function listedFiles(root: string, relative = ''): Promise<string[]> {
  const entries = await readdir(path.join(root, relative), {
    withFileTypes: true,
  });
  const files: string[] = [];
  for (const entry of entries) {
    const name = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...(await listedFiles(root, name)));
    else if (entry.isFile()) {
      checkCopyPath(path.join(root, name), 'file');
      files.push(name);
    } else
      throw new Error('A file inventory contains a link or unsupported entry.');
  }
  return files.sort();
}

export async function checkFileListing(
  root: string,
  records: readonly IFileRecordRequest[],
): Promise<void> {
  checkCopyPath(root, 'directory');
  const listed = await listedFiles(root);
  if (proof(listed) !== proof(records.map((r) => r.path).sort()))
    throw new Error('Unlisted or missing file in the supplied inventory.');
}

export async function checkedFileInventory(
  root: string,
  records: readonly IFileRecordRequest[],
): Promise<IFileInventory> {
  await checkFileListing(root, records);
  const result = await inventoryFiles(root, records);
  if (!result.ok)
    throw new Error(
      'File inventory refused: ' +
        result.failures.map((f) => f.code).join(', '),
    );
  return result.inventory;
}

export async function inspectSources(
  input: IRehearsalInput,
): Promise<IRehearsalSources> {
  if (getSQLiteService().isInitialized())
    throw new Error('Run offline with no open campaign database.');
  checkCopyPath(input.output, 'directory', true);
  const sources = [{ label: 'campaign', path: input.campaign }];
  if (input.matches) sources.push({ label: 'matches', path: input.matches });
  const names = [
    ...sources.map((s) => s.path),
    ...(input.browser ? [input.browser] : []),
  ];
  assertApartFromSources(input.output, names, 'rehearsal output');
  const physical = new Set<string>();
  const descriptors = [];
  let browser: IBrowserCopy | null = null;
  for (const name of names) {
    for (const [role, suffix] of SIDECARS) {
      if (name === input.browser && suffix) continue;
      const file = name + suffix;
      const details = checkCopyPath(file, 'file', !!suffix);
      if (!details) continue;
      const identity = details.dev + '-' + details.ino;
      if (physical.has(identity))
        throw new Error('Two stores refer to the same file.');
      physical.add(identity);
      if (isSameOrInside(file, input.output))
        throw new Error('Output directory overlaps the provided copies.');
      const digest =
        name === input.browser
          ? (browser = await readBrowserCopy(file))
          : await digestFile(file);
      descriptors.push({
        name,
        role,
        identity,
        bytes: digest.bytes,
        sha256: digest.sha256,
      });
    }
  }
  if (input.files) {
    const { root } = input.files;
    if (
      isSameOrInside(root, input.output) ||
      isSameOrInside(input.output, root) ||
      names.some((file) => isSameOrInside(file, root))
    )
      throw new Error(
        'File inventory overlaps another store or the output directory.',
      );
  }
  const files = input.files
    ? await checkedFileInventory(input.files.root, input.files.records)
    : null;
  const sourceHash = proof({
    descriptors,
    files,
    root: input.files?.root ?? null,
    browser: browser?.sha256 ?? null,
  });
  return { sourceHash, sources, files, browser };
}
