import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { locateAll } from '../../../../../../scripts/lib/package-roots.cjs';

// Never descend into __tests__: it holds no runtime source, and other suites
// create and delete temp directories there while this scan runs. A recursive
// readdirSync throws ENOENT when one vanishes mid-walk.
function runtimeSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') files.push(...runtimeSourceFiles(full));
    } else if (
      /\.[cm]?[jt]sx?$/.test(entry.name) &&
      !/\.(?:test|spec)\./.test(entry.name)
    ) {
      files.push(full);
    }
  }
  return files;
}

it('fails when runtime source introduces an E2E arm', () => {
  const names = new Set<string>();
  const files = locateAll(process.cwd(), 'src').flatMap((dir) =>
    runtimeSourceFiles(path.join(process.cwd(), dir)),
  );
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bMEKSTATION_E2E_[A-Z0-9_]+\b/g))
      names.add(match[0]);
  }
  expect([...names]).toEqual([]);
});
