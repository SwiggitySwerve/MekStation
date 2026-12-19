/**
 * `npm run miniatures:fetch`: download the model files the two committed
 * manifests describe from the pinned pack (config/miniature-packs.json) or
 * from `--from`, check every byte and write them under `--dest`.
 * Run from the repository root. See README.md, "Model files live outside git".
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { FETCH_USAGE, parseFetchArgs } from './fetch/args';
import { parsePin, resolvePackLocation } from './fetch/contract';
import { runFetch } from './fetch/run';
import { sourceFor } from './fetch/source';

const PIN_PATH = 'config/miniature-packs.json';
const MANIFEST_ROOT = 'public';

async function main(): Promise<number> {
  const args = parseFetchArgs(process.argv.slice(2));
  const pin = parsePin(JSON.parse(await readFile(PIN_PATH, 'utf8')) as unknown);
  const location = resolvePackLocation(pin, args.from);
  const write = (line: string) => process.stdout.write(line + '\n');
  if (!pin.index.sha256)
    write(
      `Note: ${PIN_PATH} has no index hash yet; checking ${location.location} against the manifests only.`,
    );
  const summary = await runFetch({
    manifestRoot: resolve(MANIFEST_ROOT),
    dest: resolve(args.dest),
    source: sourceFor(location, { timeoutMs: args.timeoutSeconds * 1000 }),
    pin,
    request: { bodies: args.bodies, thumbnails: args.thumbnails },
    dryRun: args.dryRun,
    force: args.force,
    prune: args.prune,
    log: write,
  });
  return summary.ok ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(
      `miniatures:fetch: ${error instanceof Error ? error.message : String(error)}\n${FETCH_USAGE}\n`,
    );
    process.exitCode = 1;
  },
);
