/**
 * Path rules for the offline copy boundary. Every path is supplied by the
 * caller and absolute. Nothing falls back to a default, and the files this
 * process would open itself (the configured campaign and match databases,
 * and anything under `<cwd>/data`) are refused as sources and targets.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { type BigIntStats, lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';

import {
  SqliteCopyError,
  SqliteCopyErrorCode,
} from '@/services/persistence/cutover/sqlite/sqliteCopyErrors';

import { DATABASE_CONFIG } from '../../SQLiteService';

const LABEL_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;

interface ILivePathContext {
  readonly liveDataDir: string;
  readonly liveDatabases: readonly string[];
}

function normalizeComparable(resolved: string): string {
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function comparable(p: string, existsOnDisk?: boolean): string {
  let resolved = path.resolve(p);
  if (existsOnDisk !== false) {
    try {
      const exists =
        existsOnDisk === true ||
        lstatSync(resolved, { bigint: true, throwIfNoEntry: false }) !==
          undefined;
      if (exists) {
        resolved = realpathSync.native(resolved);
      }
    } catch {
      // Missing paths compare by their resolved spelling.
    }
  }
  return normalizeComparable(resolved);
}

function isSameOrInsideComparable(
  childComparable: string,
  parentComparable: string,
): boolean {
  const relative = path.relative(parentComparable, childComparable);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith('..' + path.sep) &&
      !path.isAbsolute(relative))
  );
}

export function isSameOrInside(child: string, parent: string): boolean {
  return isSameOrInsideComparable(comparable(child), comparable(parent));
}

/** The live files this process would use; read at call time. */
function liveDatabasePaths(): string[] {
  return [
    DATABASE_CONFIG.path,
    process.env.DATABASE_PATH,
    process.env.MULTIPLAYER_DB_PATH,
  ].filter((p): p is string => typeof p === 'string' && p.length > 0);
}

function readLivePathContext(): ILivePathContext {
  const seen = new Set<string>();
  const liveDatabases: string[] = [];
  for (const live of liveDatabasePaths()) {
    const resolved = path.resolve(live);
    const dedupKey = normalizeComparable(resolved);
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    liveDatabases.push(comparable(resolved));
  }
  return {
    liveDataDir: comparable(path.resolve('data')),
    liveDatabases,
  };
}

function assertExplicitPathShape(p: unknown, role: string): string {
  if (typeof p !== 'string' || p.trim().length === 0) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.InvalidOptions,
      `${role} path is required`,
    );
  }
  if (p === ':memory:' || p.startsWith('file:') || !path.isAbsolute(p)) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.RefusedPath,
      `${role} path must be an absolute file path: ${p}`,
    );
  }
  return p;
}

function assertNotLivePath(
  raw: string,
  resolved: string,
  role: string,
  liveContext: ILivePathContext,
  existsOnDisk?: boolean,
): void {
  const targetComparable = comparable(resolved, existsOnDisk);
  if (isSameOrInsideComparable(targetComparable, liveContext.liveDataDir)) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.RefusedPath,
      `${role} path is inside this process's live data directory: ${raw}`,
    );
  }
  for (const live of liveContext.liveDatabases) {
    if (targetComparable === live) {
      throw new SqliteCopyError(
        SqliteCopyErrorCode.RefusedPath,
        `${role} path is a database this process is configured to open: ${raw}`,
      );
    }
  }
}

export function assertExplicitPath(p: unknown, role: string): string {
  const raw = assertExplicitPathShape(p, role);
  const resolved = path.resolve(raw);
  assertNotLivePath(raw, resolved, role, readLivePathContext());
  return resolved;
}

export function assertLabel(label: unknown): string {
  if (typeof label !== 'string' || !LABEL_PATTERN.test(label)) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.InvalidOptions,
      `label must match ${LABEL_PATTERN}: ${String(label)}`,
    );
  }
  return label;
}

/** A directory path that must not hold, or sit inside, any source's folder. */
export function assertApartFromSources(
  dir: string,
  sourcePaths: readonly string[],
  role: string,
): void {
  for (const source of sourcePaths) {
    if (isSameOrInside(dir, path.dirname(source))) {
      throw new SqliteCopyError(
        SqliteCopyErrorCode.RefusedPath,
        `${role} must not be a source's directory or inside it: ${dir}`,
      );
    }
  }
}

/** Resolves a manifest-relative file and refuses escapes from the run. */
export function resolveInsideRun(runDir: string, relative: string): string {
  const resolved = path.resolve(runDir, ...relative.split('/'));
  if (
    path.isAbsolute(relative) ||
    !isSameOrInside(resolved, runDir) ||
    resolved === path.resolve(runDir)
  ) {
    throw new SqliteCopyError(
      SqliteCopyErrorCode.RunInvalid,
      `manifest file escapes the run directory: ${relative}`,
    );
  }
  return resolved;
}

function assertCopyEntryKind(
  stat: BigIntStats | undefined,
  kind: 'file' | 'directory',
  allowMissing: boolean,
): void {
  if (!stat && !allowMissing) {
    throw new Error('A required copy is missing.');
  }
  if (
    stat &&
    (stat.isSymbolicLink() ||
      (kind === 'file'
        ? !stat.isFile() || stat.nlink !== BigInt(1)
        : !stat.isDirectory()))
  ) {
    throw new Error('A copy path is a link or has an unexpected file type.');
  }
}

function checkCopyAncestors(resolved: string): void {
  for (
    let parent = path.dirname(resolved);
    parent !== path.dirname(parent);
    parent = path.dirname(parent)
  ) {
    const ancestor = lstatSync(parent, {
      bigint: true,
      throwIfNoEntry: false,
    });
    if (ancestor && !ancestor.isDirectory()) {
      throw new Error('A copy path traverses a link or a file.');
    }
  }
}

export interface ICheckedSidecarPath {
  readonly suffix: string;
  readonly path: string;
  readonly stat: BigIntStats | undefined;
}

export interface ICheckedFileWithSidecars {
  readonly mainStat: BigIntStats | undefined;
  readonly sidecars: readonly ICheckedSidecarPath[];
}

function checkCopyPathWithContext(
  file: string,
  kind: 'file' | 'directory',
  allowMissing: boolean,
  liveContext: ILivePathContext,
  checkedParentDir?: string,
): BigIntStats | undefined {
  const raw = assertExplicitPathShape(file, 'offline copy');
  const resolved = path.resolve(raw);
  if (raw.includes('\0')) {
    assertNotLivePath(raw, resolved, 'offline copy', liveContext, false);
    throw new Error('Invalid path');
  }
  const stat = lstatSync(resolved, { bigint: true, throwIfNoEntry: false });
  assertNotLivePath(
    raw,
    resolved,
    'offline copy',
    liveContext,
    stat !== undefined,
  );
  assertCopyEntryKind(stat, kind, allowMissing);
  if (
    checkedParentDir === undefined ||
    path.dirname(resolved) !== checkedParentDir
  ) {
    checkCopyAncestors(resolved);
  }
  return stat;
}

/** Existing ancestors, including junctions, are checked before creating children. */
export function checkCopyPath(
  file: string,
  kind: 'file' | 'directory',
  allowMissing = false,
): BigIntStats | undefined {
  return checkCopyPathWithContext(
    file,
    kind,
    allowMissing,
    readLivePathContext(),
  );
}

/**
 * Checks a main SQLite file and its sibling sidecar suffixes within one
 * synchronous call, walking the shared parent directory's ancestors once.
 */
export function checkCopyFileWithSidecars(
  mainFile: string,
  sidecarSuffixes: readonly string[],
  allowMissingMain = false,
): ICheckedFileWithSidecars {
  const liveContext = readLivePathContext();
  const mainStat = checkCopyPathWithContext(
    mainFile,
    'file',
    allowMissingMain,
    liveContext,
  );
  const checkedParentDir = path.dirname(path.resolve(mainFile));
  const sidecars = sidecarSuffixes.map((suffix) => ({
    suffix,
    path: mainFile + suffix,
    stat: checkCopyPathWithContext(
      mainFile + suffix,
      'file',
      true,
      liveContext,
      checkedParentDir,
    ),
  }));
  return { mainStat, sidecars };
}
