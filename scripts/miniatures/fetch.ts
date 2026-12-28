/**
 * `npm run miniatures:fetch`: download the model files the two committed
 * manifests describe from the pinned pack (config/miniature-packs.json) or
 * from `--from`, check every byte and write them under `--dest`.
 * Run from the repository root. See README.md, "Model files live outside git".
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { FETCH_USAGE, parseFetchArgs } from './fetch/args';
import { parsePin, resolvePackLocation } from './fetch/contract';
import { bundleTransfers } from './fetch/resumeBundle';
import { runFetch } from './fetch/run';
import { sourceFor } from './fetch/source';
import { errorMessage } from './fetch/types';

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
  const http = { timeoutMs: args.timeoutSeconds * 1000 };
  const summary = await runFetch({
    manifestRoot: resolve(MANIFEST_ROOT),
    dest: resolve(args.dest),
    source: sourceFor(location, http),
    ...(location.kind === 'url'
      ? bundleTransfers(
          resolve('.tmp/miniature-downloads'),
          location.location,
          http,
        )
      : {}),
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
      `miniatures:fetch: ${errorMessage(error)}\n${FETCH_USAGE}\n`,
    );
    process.exitCode = 1;
  },
);
