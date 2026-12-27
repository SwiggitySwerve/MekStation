import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** One committed unit record, by its path under `public/data/units`. */
export function stock(path: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units', `${path}.json`),
      'utf8',
    ),
  ) as Record<string, unknown>;
}
