/**
 * Flags of `npm run miniatures:fetch`. Pure: no files or network.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { parseArgs } from 'node:util';

import { DEFAULT_TIMEOUT_SECONDS } from './source';
import { PackCheckError } from './types';

export interface IFetchArgs {
  /** Gallery `referenceId`s, or null for no body filter. */
  readonly bodies: readonly string[] | null;
  readonly thumbnails: boolean;
  /** A folder or http(s) address to read the pack from instead of the pin. */
  readonly from: string | null;
  readonly dest: string;
  readonly dryRun: boolean;
  readonly force: boolean;
  /** Delete files in the pack folders that neither manifest names. */
  readonly prune: boolean;
  /** Time limit for each download try. */
  readonly timeoutSeconds: number;
}

export const MAX_TIMEOUT_SECONDS = 3600;

export const FETCH_USAGE =
  'Usage: npm run miniatures:fetch [-- [--bodies <id,id>] [--thumbnails] ' +
  '[--from <folder or URL>] [--dest <folder>] [--dry-run] [--force] [--prune] ' +
  `[--timeout <seconds, default ${DEFAULT_TIMEOUT_SECONDS}>]]`;

export function parseFetchArgs(argv: readonly string[]): IFetchArgs {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      bodies: { type: 'string' },
      thumbnails: { type: 'boolean', default: false },
      from: { type: 'string' },
      dest: { type: 'string', default: 'public' },
      'dry-run': { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      prune: { type: 'boolean', default: false },
      timeout: { type: 'string' },
    },
  });
  let bodies: string[] | null = null;
  if (values.bodies !== undefined) {
    bodies = values.bodies
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (!bodies.length)
      throw new PackCheckError('--bodies needs at least one referenceId');
  }
  let timeoutSeconds = DEFAULT_TIMEOUT_SECONDS;
  if (values.timeout !== undefined) {
    timeoutSeconds = Number(values.timeout);
    if (
      !/^\d+(\.\d+)?$/.test(values.timeout) ||
      timeoutSeconds <= 0 ||
      timeoutSeconds > MAX_TIMEOUT_SECONDS
    )
      throw new PackCheckError(
        `--timeout needs a number of seconds above 0 and at most ${MAX_TIMEOUT_SECONDS}`,
      );
  }
  return {
    bodies,
    thumbnails: values.thumbnails,
    from: values.from ?? null,
    dest: values.dest,
    dryRun: values['dry-run'],
    force: values.force,
    prune: values.prune,
    timeoutSeconds,
  };
}
