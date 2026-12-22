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

import { hash } from './preview';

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
