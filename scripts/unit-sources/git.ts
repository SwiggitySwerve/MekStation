/** Reads immutable Git objects; the working tree never takes part. */
import { spawnSync } from 'node:child_process';

/** The source cannot give a complete, nonempty inventory. */
export class InventoryError extends Error {
  override readonly name = 'InventoryError';
}

/** Runs one Git command with replace refs off and returns its stdout; a failure is an `InventoryError`. */
export function git(
  repo: string,
  args: readonly string[],
  input?: Buffer,
): Buffer {
  const result = spawnSync(
    'git',
    ['--no-replace-objects', '-c', 'core.autocrlf=false', '-C', repo, ...args],
    { input, maxBuffer: 2 ** 30 },
  );
  if (result.error || result.status !== 0) {
    const detail = result.stderr?.toString('utf8').trim();
    throw new InventoryError(
      `Git source read failed: ${detail || (result.error?.message ?? `exit ${result.status}`)}`,
    );
  }
  return result.stdout;
}

export interface Blob {
  readonly blob: string;
  readonly path: string;
}

/** The bytes of many blobs, read in batches of 256 so that memory stays bounded. */
export function* readBlobs<T extends Blob>(
  repo: string,
  entries: readonly T[],
): Generator<readonly [T, Buffer]> {
  for (let start = 0; start < entries.length; start += 256) {
    const batch = entries.slice(start, start + 256);
    const requests = batch.map((entry) => `${entry.blob}\n`).join('');
    const stream = git(repo, ['cat-file', '--batch'], Buffer.from(requests));
    let offset = 0;
    for (const entry of batch) {
      const end = stream.indexOf(0x0a, offset);
      const [blob, kind, length] = stream
        .toString('ascii', offset, end)
        .split(' ');
      if (end < 0 || blob !== entry.blob || kind !== 'blob')
        throw new InventoryError(
          `Unexpected Git blob response for ${entry.path}`,
        );
      const size = Number(length);
      const content = stream.subarray(end + 1, end + 1 + size);
      offset = end + size + 2;
      if (content.length !== size || stream[offset - 1] !== 0x0a)
        throw new InventoryError(
          `Incomplete Git blob response for ${entry.path}`,
        );
      yield [entry, content];
    }
    if (offset !== stream.length)
      throw new InventoryError('Unexpected trailing Git batch output');
  }
}
