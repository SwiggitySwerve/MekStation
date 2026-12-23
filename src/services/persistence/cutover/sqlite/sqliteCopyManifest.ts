/**
 * The run manifest: what was copied, from where, with which hashes. The
 * run directory is named from the logical content, so a repeat of an
 * unchanged source resolves to the same run. The manifest hash seals the
 * rest of the manifest; keep it outside the run to detect a rewrite.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type {
  ISqliteCopyDatabaseEntry,
  ISqliteCopyManifest,
  ISqliteCopyManifestBody,
} from '@/services/persistence/cutover/sqlite/sqliteCopy.types';

import { canonicalJson, sha256Hex } from './sqliteCanonical';
import { fsyncDir } from './sqliteCopyFiles';
import { assertLabel, checkCopyPath } from './sqliteCopyPaths';

export const SQLITE_COPY_FORMAT = 'mekstation-sqlite-copy/1';
export const MANIFEST_FILE = 'manifest.json';
export const RUN_PREFIX = 'run-';
export const RUN_PARTIAL_PREFIX = '.partial-';

export function runIdFor(
  databases: readonly Pick<ISqliteCopyDatabaseEntry, 'label' | 'inventory'>[],
): string {
  const content = canonicalJson(
    databases.map((db) => [db.label, db.inventory.contentHash]),
  );
  return `${RUN_PREFIX}${sha256Hex(content).slice(0, 24)}`;
}

export function hashManifestBody(body: ISqliteCopyManifestBody): string {
  return sha256Hex(canonicalJson(body));
}

export function sealManifest(
  body: ISqliteCopyManifestBody,
): ISqliteCopyManifest {
  return { ...body, manifestHash: hashManifestBody(body) };
}

export async function writeManifest(
  dir: string,
  manifest: ISqliteCopyManifest,
): Promise<void> {
  const target = path.join(dir, MANIFEST_FILE);
  const temporary = `${target}.tmp`;
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, {
    flag: 'wx',
  });
  await rename(temporary, target);
  await fsyncDir(dir);
}

export async function readManifest(
  runDir: string,
): Promise<{ manifest?: ISqliteCopyManifest; problems: string[] }> {
  let parsed: unknown;
  try {
    checkCopyPath(runDir, 'directory');
    const file = path.join(runDir, MANIFEST_FILE);
    checkCopyPath(file, 'file');
    parsed = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    return {
      problems: [`manifest unreadable: ${(error as Error).message}`],
    };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { problems: ['manifest is not an object'] };
  }
  const manifest = parsed as ISqliteCopyManifest;
  const problems: string[] = [];
  if (manifest.format !== SQLITE_COPY_FORMAT) {
    problems.push(`manifest format ${String(manifest.format)} is unsupported`);
  }
  if (!Array.isArray(manifest.databases) || manifest.databases.length === 0) {
    problems.push('manifest lists no databases');
    return { problems };
  }
  try {
    const seen = new Set<string>();
    for (const entry of manifest.databases) {
      const label = assertLabel(entry.label);
      if (
        seen.has(label) ||
        typeof entry.sourcePath !== 'string' ||
        !path.isAbsolute(entry.sourcePath) ||
        typeof entry.inventory?.contentHash !== 'string' ||
        entry.snapshot?.file !== `snapshot/${label}.db` ||
        entry.keysFile?.file !== `inventory/${label}.keys.json` ||
        !Array.isArray(entry.originals) ||
        entry.originals.length === 0
      ) {
        return { problems: ['invalid database entry or missing originals'] };
      }
      seen.add(label);
    }
  } catch {
    return { problems: ['invalid database entry in manifest'] };
  }
  const { manifestHash, ...body } = manifest;
  if (hashManifestBody(body) !== manifestHash) {
    problems.push('manifest hash does not match its contents');
  }
  if (runIdFor(manifest.databases) !== manifest.runId) {
    problems.push('run id does not match the recorded content hashes');
  }
  if (path.basename(runDir) !== manifest.runId) {
    problems.push(`run directory is not named ${String(manifest.runId)}`);
  }
  return { manifest, problems };
}
