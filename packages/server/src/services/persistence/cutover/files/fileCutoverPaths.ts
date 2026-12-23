/**
 * Pure path rules for the file cutover adapter. A carried path is a POSIX
 * relative path with no segment the host filesystem could reinterpret, so
 * one path names one file on Windows and POSIX alike. See RULES.md §Paths.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import path from 'node:path';

import type { IFileCutoverFailure } from '@/services/persistence/cutover/files/fileCutoverTypes';

import { FileCutoverFailureCode } from '@/services/persistence/cutover/files/fileCutoverTypes';

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
// Characters Windows refuses or reinterprets (`:` names a data stream).
const FORBIDDEN_CHARS = /[<>:"|?*\\]/;

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) < 0x20) return true;
  }
  return false;
}

/** Returns a failure for a path that is not a safe relative POSIX path. */
export function checkRelativePath(
  relativePath: string,
): IFileCutoverFailure | null {
  const fail = (code: FileCutoverFailureCode, detail: string) => ({
    code,
    path: relativePath,
    detail,
  });
  if (relativePath.length === 0) {
    return fail(FileCutoverFailureCode.InvalidPath, 'empty path');
  }
  if (relativePath.startsWith('/') || /^[A-Za-z]:/.test(relativePath)) {
    return fail(FileCutoverFailureCode.PathEscape, 'absolute path');
  }
  if (FORBIDDEN_CHARS.test(relativePath) || hasControlCharacter(relativePath)) {
    return fail(
      FileCutoverFailureCode.InvalidPath,
      'backslash, colon, control or reserved character',
    );
  }
  if (relativePath.normalize('NFC') !== relativePath) {
    return fail(FileCutoverFailureCode.InvalidPath, 'not NFC-normalized');
  }
  for (const segment of relativePath.split('/')) {
    if (segment === '..') {
      return fail(FileCutoverFailureCode.PathEscape, 'parent segment');
    }
    if (segment === '' || segment === '.') {
      return fail(FileCutoverFailureCode.InvalidPath, 'empty or dot segment');
    }
    if (/[. ]$/.test(segment)) {
      return fail(
        FileCutoverFailureCode.InvalidPath,
        'segment ends in dot or space (Windows alias)',
      );
    }
    if (WINDOWS_RESERVED.test(segment)) {
      return fail(FileCutoverFailureCode.InvalidPath, 'reserved device name');
    }
  }
  return null;
}

/** Key under which two paths name the same file on a case-insensitive host. */
export function aliasKey(relativePath: string): string {
  return relativePath.normalize('NFC').toLowerCase();
}

/**
 * Absolute location of `relativePath` under `root`, or null when the
 * resolved location leaves the root. Call only after `checkRelativePath`.
 */
export function resolveUnderRoot(
  root: string,
  relativePath: string,
): string | null {
  const absoluteRoot = path.resolve(root);
  const resolved = path.resolve(absoluteRoot, ...relativePath.split('/'));
  const relative = path.relative(absoluteRoot, resolved);
  if (
    relative.length === 0 ||
    relative.startsWith('..') ||
    path.isAbsolute(relative)
  ) {
    return null;
  }
  return resolved;
}

/** True when either root contains the other (or they are the same). */
export function rootsOverlap(first: string, second: string): boolean {
  const a = aliasKey(path.resolve(first));
  const b = aliasKey(path.resolve(second));
  const inside = (outer: string, inner: string) =>
    inner === outer ||
    inner.startsWith(outer.endsWith(path.sep) ? outer : outer + path.sep);
  return inside(a, b) || inside(b, a);
}

/**
 * Resolves a replay-index entry path (relative to the index's directory)
 * to an inventory path, or a failure when it is unsafe or leaves the root.
 */
export function resolveManifestLink(
  indexPath: string,
  entryPath: string,
): { readonly path: string } | IFileCutoverFailure {
  const unsafe = checkRelativePath(entryPath);
  if (unsafe) {
    return {
      ...unsafe,
      path: indexPath,
      detail: `entry path ${JSON.stringify(entryPath)}: ${unsafe.detail}`,
    };
  }
  const directory = path.posix.dirname(indexPath);
  return {
    path: directory === '.' ? entryPath : `${directory}/${entryPath}`,
  };
}
