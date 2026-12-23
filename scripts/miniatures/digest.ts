/** Digests of model files, apart from the painter that `preview` loads.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';

import type { IAssetDigest } from '@/components/gameplay/miniatureAssets/pack';

export const hash = (data: Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');
export const digest = (data: Uint8Array): IAssetDigest => ({
  sha256: hash(data),
  bytes: data.length,
});
