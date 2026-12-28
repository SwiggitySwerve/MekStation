import * as fs from 'node:fs';
import * as path from 'node:path';

import { locateAll } from '../../../../../../scripts/lib/package-roots.cjs';

/** Walks non-test TypeScript sources under a repository folder. */
export function runtimeSourceFiles(root: string): readonly string[] {
  const files: string[] = [];
  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__' && entry.name !== '__fixtures__') {
          walk(full);
        }
      } else if (entry.name.endsWith('.ts')) {
        files.push(full);
      }
    }
  }
  for (const dir of locateAll(process.cwd(), root))
    walk(path.join(process.cwd(), dir));
  return files;
}
