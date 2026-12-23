import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { BlkFile } from '../source';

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
