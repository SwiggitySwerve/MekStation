/**
 * Keep the two pack folders limited to what the manifests name: remove the
 * fetch's own leftover temporary files, and find (and with `--prune` delete)
 * files neither manifest names. Never touches `manifest.json` or anything
 * outside `miniatures/` and `miniature-mounts/`.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import type { Dirent } from 'node:fs';

import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { isTemporaryName } from './disk';
import { MANIFEST_NAME, PACK_FOLDERS } from './manifests';

/** How many unnamed files the report lists by name. */
export const UNNAMED_LISTED = 20;

async function entries(dest: string, folder: string): Promise<Dirent[]> {
  try {
    return await readdir(join(dest, folder), { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** Temporary files a killed run left in the pack folders, as `folder/name`. */
export async function findTemporaryFiles(dest: string): Promise<string[]> {
  const found: string[] = [];
  for (const folder of PACK_FOLDERS)
    for (const entry of await entries(dest, folder))
      if (entry.isFile() && isTemporaryName(entry.name))
        found.push(`${folder}/${entry.name}`);
  return found.sort();
}

/** Entries in the pack folders that neither manifest names, as `folder/name`. */
export async function findUnnamed(
  dest: string,
  named: ReadonlySet<string>,
): Promise<string[]> {
  const found: string[] = [];
  for (const folder of PACK_FOLDERS)
    for (const entry of await entries(dest, folder)) {
      const path = `${folder}/${entry.name}`;
      if (entry.name === MANIFEST_NAME || isTemporaryName(entry.name)) continue;
      if (!named.has(path)) found.push(entry.isDirectory() ? `${path}/` : path);
    }
  return found.sort();
}

/** Delete these `folder/name` files; folders are left alone. Returns the count. */
export async function removeFiles(
  dest: string,
  paths: readonly string[],
): Promise<number> {
  let removed = 0;
  for (const path of paths) {
    const [folder, name, ...rest] = path.split('/');
    if (
      rest.length ||
      !PACK_FOLDERS.includes(folder) ||
      !name ||
      name === MANIFEST_NAME
    )
      continue;
    await rm(join(dest, folder, name));
    removed += 1;
  }
  return removed;
}

/** One report line naming at most `UNNAMED_LISTED` of the unnamed entries. */
export function unnamedReport(
  unnamed: readonly string[],
  outcome: string,
): string {
  const listed = unnamed.slice(0, UNNAMED_LISTED).join(', ');
  const more =
    unnamed.length > UNNAMED_LISTED
      ? ` and ${unnamed.length - UNNAMED_LISTED} more`
      : '';
  return (
    `${unnamed.length} files in ${PACK_FOLDERS.join('/ and ')}/ are not named by ` +
    `either manifest: ${listed}${more}. ${outcome}`
  );
}
