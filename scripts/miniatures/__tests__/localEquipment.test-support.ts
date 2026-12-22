/**
 * jsdom makes the registry choose fetch. Read the same official catalog
 * files from this checkout while retaining the actual registry and loader.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function readJsonFile(file: string): Promise<unknown> {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/equipment/official', file),
      'utf8',
    ),
  );
}
