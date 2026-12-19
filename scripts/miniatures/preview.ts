/** The gallery and the prepared arm assemblies use the same studio camera.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';

import type { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';
import type { IAssetDigest } from '@/components/gameplay/miniatureAssets/pack';

import { DEFAULT_MINIATURE_ANGLE } from '@/components/gameplay/miniatureWorkshop/loadout/view';
import {
  placeOnGround,
  MechPosture,
} from '@/components/gameplay/tabletop/mechMeshGround';
import { sculptPalette } from '@/components/gameplay/tabletop/mechPalette';
import { paintMiniature } from '@/components/gameplay/tabletop/miniatureRendering/paintMiniature';
import { studioCamera } from '@/components/gameplay/tabletop/miniatureRendering/studioCamera';
import { GameSide } from '@/types/gameplay';

export const hash = (data: Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');
export const digest = (data: Uint8Array): IAssetDigest => ({
  sha256: hash(data),
  bytes: data.length,
});

export async function thumbnail(
  parts: ReturnType<typeof decodeMiniature>,
): Promise<Buffer> {
  const model = placeOnGround(
    parts,
    {
      headingSteps: DEFAULT_MINIATURE_ANGLE / 60,
      twistSteps: 0,
      posture: MechPosture.Standing,
    },
    studioCamera,
  );
  const frame = paintMiniature(model, sculptPalette(GameSide.Player, false), 8);
  return sharp(frame.rgba, {
    raw: { width: frame.width, height: frame.height, channels: 4 },
  })
    .resize(224, 224, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .webp({ quality: 92, alphaQuality: 100 })
    .toBuffer();
}
