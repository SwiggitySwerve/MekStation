/** The code files the domain ownership checks read. */
import * as fs from 'node:fs';
import * as path from 'node:path';

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]);
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'out', 'coverage']);

export function listCodeFiles(root: string, rel: string): string[] {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return [];
  const stat = fs.statSync(abs);
  if (stat.isFile()) return CODE_EXTENSIONS.has(path.extname(rel)) ? [rel] : [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    const child = path.posix.join(rel.replace(/\/$/, ''), entry.name);
    if (entry.isDirectory()) files.push(...listCodeFiles(root, child));
    else if (CODE_EXTENSIONS.has(path.extname(entry.name))) files.push(child);
  }
  return files;
}
