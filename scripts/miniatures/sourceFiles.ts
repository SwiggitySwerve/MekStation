/**
 * Find local, hash-pinned STL inputs. Files may be renamed or in separate
 * maker directories. A filename or a byte count alone must never authorize
 * changing the resulting asset.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { hash } from './preview';

export interface IPinnedInput {
  readonly original: string;
  readonly sha256: string;
}

/** Map each requested SHA-256 to the first local STL with those bytes. */
export function findSourceFiles(
  paths: readonly string[],
  inputs: readonly IPinnedInput[],
): Map<string, string> {
  const pending = new Set(inputs.map((m) => m.sha256));
  const found = new Map<string, string>();
  function visit(path: string) {
    if (!pending.size) return;
    if (statSync(path).isDirectory()) {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        if (entry.isFile() || entry.isDirectory())
          visit(join(path, entry.name));
      }
    } else if (/\.stl$/i.test(path)) {
      const key = hash(readFileSync(path));
      if (pending.delete(key)) found.set(key, path);
    }
  }
  for (const input of paths) visit(resolve(input));
  if (pending.size) {
    const missing = inputs
      .filter((m) => pending.has(m.sha256))
      .map((m) => m.original);
    throw Error('Missing or changed source STLs: ' + missing.join(', '));
  }
  return found;
}
