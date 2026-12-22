/**
 * Load a prepared pack model for a review sheet. Kept apart from the sheet
 * renderer, which reads no files.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { IMechPart } from '@/components/gameplay/tabletop/mechKitParts';

import { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';
import { modelBody } from '@/components/gameplay/miniatureAssets/gallery';
import {
  assetIdentity,
  type IMiniatureAsset,
  type IMiniaturePack,
} from '@/components/gameplay/miniatureAssets/pack';

import type { IReviewModel } from './reviewSheet';

import { readVerifiedAsset } from '../readAsset';

/** Read `<pack dir>/<id>` through the game decoder after checking both
 * files against the pack manifest. */
export function loadPackModel(spec: string, tonnage?: number): IReviewModel {
  const dir = dirname(spec),
    id = basename(spec);
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) throw Error('No manifest.json in ' + dir);
  const pack = JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<
    IMiniaturePack & { models: IMiniatureAsset[] }
  >;
  const body = pack.bodies?.find((b) => b.models.some((m) => m.id === id));
  const asset =
    pack.models?.find((m) => m.id === id) ??
    body?.models.find((m) => m.id === id);
  if (!asset) throw Error(`${id} is not in ${manifestPath}`);
  const files = {} as Record<
    'board' | 'studio',
    { sha256: string; triangles: number }
  >;
  const parts = {} as Record<'board' | 'studio', readonly IMechPart[]>;
  for (const level of ['board', 'studio'] as const) {
    const bytes = readVerifiedAsset(dir, asset, level);
    parts[level] = decodeMiniature(
      new Uint8Array(bytes).buffer,
      assetIdentity(asset, level),
    );
    files[level] = {
      sha256: asset[level].sha256,
      triangles: asset[level].triangles,
    };
  }
  const tons =
    tonnage ??
    body?.tonnage ??
    (asset.mountTrial
      ? modelBody(asset.mountTrial.stockId)?.tonnage
      : undefined);
  if (tons === undefined) throw Error(`No tonnage for ${id}; pass --tonnage`);
  return { id, studio: parts.studio, board: parts.board, tonnage: tons, files };
}
