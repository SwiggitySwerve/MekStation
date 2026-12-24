/** Offline readers must check the same bytes before decoding a model.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  assetFile,
  type IMiniatureAsset,
  type MiniatureFile,
} from '@/components/gameplay/miniatureAssets/pack';

import { hash } from './digest';

export function readVerifiedAsset(
  directory: string,
  asset: IMiniatureAsset,
  kind: MiniatureFile,
): Buffer {
  const path = join(directory, assetFile(asset.id, kind));
  if (!existsSync(path)) throw Error('Missing ' + path);
  const bytes = readFileSync(path);
  const expected = asset[kind];
  if (bytes.length !== expected.bytes || hash(bytes) !== expected.sha256)
    throw Error(`${path} does not match its manifest digest`);
  return bytes;
}

/** Extract `asset.copyright` from a GLB binary's JSON chunk. */
export function readGlbCopyright(glb: Uint8Array): string {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLength = view.getUint32(12, true);
  const text = Buffer.from(
    glb.buffer,
    glb.byteOffset + 20,
    jsonLength,
  ).toString('utf8');
  const doc = JSON.parse(text) as { asset?: { copyright?: unknown } };
  if (typeof doc.asset?.copyright !== 'string')
    throw Error('GLB lacks asset.copyright');
  return doc.asset.copyright;
}
