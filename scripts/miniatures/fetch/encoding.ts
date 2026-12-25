/**
 * The one place the pack's bundle encoding is undone: a downloaded asset and
 * the raw size its index records in, the raw bundle out. Everything before
 * (asset size and hash) and after (cutting and checking members) is
 * independent of the encoding, so a later pack changes only this module and
 * the index `encoding` it accepts.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { promisify } from 'node:util';
import { brotliDecompress } from 'node:zlib';

import { PackCheckError } from './types';

/** The value of `index.json` `encoding` this reader decodes. */
export const PACK_ENCODING = 'br';

const decompress = promisify(brotliDecompress);

/**
 * Decode one bundle. Output is capped at `rawBytes`, so a bundle that would
 * expand further fails instead of filling memory, and a bundle that decodes
 * to fewer bytes fails too. It decodes off the main thread, so the bundles in
 * flight decode side by side.
 */
export async function decodeBundle(
  name: string,
  data: Uint8Array,
  rawBytes: number,
): Promise<Buffer> {
  let raw: Buffer;
  try {
    raw = await decompress(data, {
      maxOutputLength: Math.max(1, rawBytes),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new PackCheckError(
      `${name} is not Brotli data that decodes within ${rawBytes} bytes: ${reason}`,
    );
  }
  if (raw.length !== rawBytes)
    throw new PackCheckError(
      `${name} decodes to ${raw.length} bytes; the index records ${rawBytes}`,
    );
  return raw;
}
