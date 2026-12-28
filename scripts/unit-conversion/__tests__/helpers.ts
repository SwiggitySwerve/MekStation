import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { BlkFamily, Unit } from '../catalog';
import type { BlkFile } from '../source';

import { convertMtf } from '../families/battlemech/unit';
import { writeJson } from '../json';
import { validate } from '../schema';
import { readBlkFile } from '../source';

/** A BLK file as a converter receives it. */
export function blkFile(text: string): BlkFile {
  const bytes = Buffer.from(text);
  return readBlkFile({ path: 'test/unit.blk', file: 'unit.blk', bytes });
}

/** Replaces or adds one BLK block; `null` removes it. */
export function setBlock(
  body: string,
  name: string,
  value: string | null,
): string {
  const rest = body.replace(new RegExp(`<${name}>.*?</${name}>`, 'gs'), '');
  return value === null ? rest : `${rest}\n<${name}>\n${value}\n</${name}>\n`;
}

/** Sets several blocks; `null` removes one. */
export function setBlocks(
  body: string,
  blocks: Readonly<Record<string, string | null>>,
): string {
  return Object.entries(blocks).reduce(
    (text, [name, value]) => setBlock(text, name, value),
    body,
  );
}

/** Calls `run` with a temporary folder that holds the given files. */
export function withFiles<T>(
  files: Readonly<Record<string, string | Buffer>>,
  run: (folder: string) => T,
): T {
  const folder = mkdtempSync(path.join(tmpdir(), 'unit-conversion-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(folder, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    return run(folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** Converts a BLK text into the unit that the catalog would hold; it must pass the schema. */
export function blkUnit(family: BlkFamily, text: string): Unit {
  const unit = family.convert(blkFile(text), () => undefined);
  if (!unit) throw new Error('The converter gave no unit');
  const errors = validate('unit', unit);
  if (errors.length > 0) throw new Error(errors.join('\n'));
  return JSON.parse(writeJson(unit)) as Unit;
}

/** Converts the lines of an MTF file; `warn` receives the warnings. */
export function mtfUnit(
  lines: readonly string[],
  warn: (message: string) => void = () => undefined,
): Unit {
  const unit = convertMtf(lines, warn);
  if (!unit) throw new Error('The converter gave no unit');
  // As written: without the unset fields, and with objects in place of maps.
  return JSON.parse(writeJson(unit)) as Unit;
}
