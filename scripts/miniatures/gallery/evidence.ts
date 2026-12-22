/**
 * Keep measurements separate from approved assets, compare a complete tree
 * on --check, and never replace or remove any previous output.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { MOUNTS_FOLDER } from '../fetch/manifests';
import { galleryDir, publicDir } from './inputs';

export interface IEvidenceOptions {
  readonly out: string;
  readonly views: boolean;
  readonly check: boolean;
}

function contains(root: string, path: string) {
  const rel = relative(root, path);
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}

function createFolder(out: string, views: boolean) {
  let existing = out;
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) throw Error('Missing output volume ' + parent);
    existing = parent;
  }
  // The installed model directories may be junctions on a shared machine.
  const target = resolve(realpathSync(existing), relative(existing, out));
  if (
    contains(publicDir, out) ||
    [publicDir, galleryDir, join(publicDir, MOUNTS_FOLDER)].some((dir) =>
      contains(realpathSync(dir), target),
    )
  )
    throw Error('Choose an output folder outside public');
  if (existsSync(out) && readdirSync(out).length)
    throw Error('Output directory must be empty: ' + out);
  mkdirSync(out, { recursive: true });
  mkdirSync(join(out, 'candidates'));
  if (views) mkdirSync(join(out, 'sheets'));
}

export function galleryEvidence({ out, views, check }: IEvidenceOptions): {
  emit(file: string, content: Buffer | string): void;
  finish(): void;
} {
  if (!check) createFolder(out, views);
  const expected = new Set(views ? ['candidates', 'sheets'] : ['candidates']);
  function emit(file: string, content: Buffer | string) {
    const path = resolve(out, file);
    if (!contains(out, path))
      throw Error('Evidence path outside destination ' + file);
    expected.add(relative(out, path));
    if (check) {
      if (!existsSync(path) || !readFileSync(path).equals(Buffer.from(content)))
        throw Error('Missing or stale evidence ' + file);
    } else writeFileSync(path, content, { flag: 'wx' });
  }
  function finish() {
    if (!check) return;
    for (const file of readdirSync(out, {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (!expected.delete(file)) throw Error('Stale evidence ' + file);
    }
    if (expected.size)
      throw Error('Missing evidence ' + [...expected].join(', '));
  }
  return { emit, finish };
}
