/**
 * Temporary folders for tests: every folder made here is removed once, after
 * the test file's tests have run, whether they passed or failed.
 *
 * Loaded by Jest and by `node --test` (which only strips the types), so keep
 * the syntax erasable.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';

const folders: string[] = [];

/** Removes every folder that `makeTempFolder` has made and not yet removed. */
function removeTempFolders(): void {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

// Registered on import, so never import this module from inside a test body.
// Jest puts `afterAll` on the global; under `node --test` there is none.
const jestAfterAll: unknown = Reflect.get(globalThis, 'afterAll');
if (typeof jestAfterAll === 'function') {
  Reflect.apply(jestAfterAll, undefined, [removeTempFolders]);
} else {
  after(removeTempFolders);
}

/** Makes a new folder under `os.tmpdir()` whose name starts with `prefix`. */
export function makeTempFolder(prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  folders.push(folder);
  return folder;
}
