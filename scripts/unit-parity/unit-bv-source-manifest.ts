/** Checks the receipt of converted input before the BV tools read it. */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';

import {
  converterInputs,
  sourceReceipt,
  strictFolders,
} from '../unit-conversion/strict-export';

const REPO = path.resolve(__dirname, '../..');
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const Manifest = z.object({
  version: z.literal(1),
  scope: z.string(),
  folders: z.array(z.string()).min(1),
  sourceCount: z.number().int().nonnegative(),
  sourcesSha256: digest,
  converterInputs: z.record(z.string(), digest),
});

/** Trusted producers may publish receipts for bytes they just produced or validated. */
export function writeSourceManifest(
  file: string,
  sources: Buffer,
  scope = 'full',
): void {
  fs.writeFileSync(
    `${file}.manifest.json`,
    sourceReceipt(sources, scope, REPO),
  );
}

export function validateSourceManifest(
  file: string,
  sources: Buffer,
  scope = 'full',
  receipt?: Buffer,
): void {
  try {
    const raw: unknown = JSON.parse(
      (receipt ?? fs.readFileSync(`${file}.manifest.json`)).toString('utf8'),
    );
    const manifest = Manifest.parse(raw);
    if (manifest.scope !== scope)
      throw new Error(
        `Expected ${scope} conversion scope; full-corpus export is required for the external CLI`,
      );
    if (
      JSON.stringify(manifest.folders) !== JSON.stringify(strictFolders(scope))
    )
      throw new Error('Conversion folders differ from the declared scope');
    const hash = createHash('sha256').update(sources).digest('hex');
    if (manifest.sourcesSha256 !== hash)
      throw new Error('Converted payload hash mismatch');
    const count = sources
      .toString('utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim()).length;
    if (manifest.sourceCount !== count)
      throw new Error('Converted source count mismatch');
    const inputs = converterInputs(REPO);
    if (
      inputs.size !== Object.keys(manifest.converterInputs).length ||
      [...inputs].some(
        ([key, value]) => manifest.converterInputs[key] !== value,
      )
    )
      throw new Error('Converter implementation or data inputs changed');
  } catch (error) {
    throw new Error(
      `Converted-input provenance rejected: ${String(error)}. Run a fresh strict export with npm run units:convert -- --family all --form strict --source <mekfiles> --out <new-scratch>`,
    );
  }
}
