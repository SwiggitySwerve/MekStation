/**
 * Only the database already created by the current Playwright dev server.
 * A refusal never creates a file or falls back to an application database.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function playwrightDatabase(): string {
  const run = process.env.PLAYWRIGHT_E2E_RUN_ID;
  if (!run || !/^pw-\d+-\d+$/.test(run))
    throw new Error('Missing or invalid Playwright test run');
  const expected = join(
    realpathSync(process.cwd()),
    '.sisyphus',
    'e2e-runtime',
    run,
    'mekstation.db',
  );
  try {
    const actual = realpathSync(expected);
    const stat = statSync(actual);
    if (
      actual === expected &&
      stat.isFile() &&
      stat.nlink === 1 &&
      stat.size > 0
    )
      return actual;
  } catch {
    // Missing or inaccessible run directory. Never open an alternative.
  }
  throw new Error('Cannot identify an isolated Playwright database');
}
