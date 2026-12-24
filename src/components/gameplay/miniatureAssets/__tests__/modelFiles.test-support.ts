/**
 * The miniature model files (GLB and WebP) are not in git: `npm run
 * miniatures:fetch` installs them beside the two committed manifests. Tests
 * that read model bytes run only when every described file is installed,
 * and are reported as skipped otherwise. A job that must have the files sets
 * MEKSTATION_REQUIRE_MODELS=1, which turns a missing file into a load error.
 *
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type {
  IMiniatureAsset,
  IMountBodyFiles,
  MiniatureFile,
  MountPartFile,
} from '../pack';

import { assetPath, mountPartPath } from '../pack';

const publicDir = join(__dirname, '../../../../../public');
const kinds: readonly MiniatureFile[] = ['board', 'studio', 'thumbnail'];
const bodyPartKinds: readonly MountPartFile[] = [
  'board',
  'studio',
  'boardPieces',
  'studioPieces',
];

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(join(publicDir, path), 'utf8'));
}

interface IDescribedFile {
  readonly path: string;
  readonly bytes: number;
}

/** Every file both manifests describe (gallery GLBs/WebPs, complete mount
 * GLBs/WebPs, and for v2 assembled mounts, prepared body GLBs, piece libraries
 * and thumbnails), read from disk so module mocks of a manifest never change
 * the answer. */
export function describedFilesForManifests(
  gallery: {
    readonly bodies: readonly { readonly models: readonly IMiniatureAsset[] }[];
  },
  mounts: {
    readonly models: readonly IMiniatureAsset[];
    readonly mountBodies?: readonly IMountBodyFiles[];
  },
): IDescribedFile[] {
  const files: IDescribedFile[] = [];
  for (const body of gallery.bodies)
    for (const asset of body.models)
      for (const kind of kinds)
        files.push({
          path: assetPath(asset, kind),
          bytes: asset[kind].bytes,
        });
  const bodyById = new Map(
    (mounts.mountBodies ?? []).map((b) => [b.id, b] as const),
  );
  const seenBodies = new Set<string>();
  for (const asset of mounts.models) {
    if (asset.mountTrial?.parts) {
      files.push({
        path: assetPath(asset, 'thumbnail'),
        bytes: asset.thumbnail.bytes,
      });
      const bodyId = asset.mountTrial.parts.body;
      if (!seenBodies.has(bodyId)) {
        seenBodies.add(bodyId);
        const body = bodyById.get(bodyId);
        if (!body) {
          files.push({
            path: mountPartPath(bodyId, 'board'),
            bytes: -1,
          });
        } else {
          for (const kind of bodyPartKinds)
            files.push({
              path: mountPartPath(body.id, kind),
              bytes: body[kind]?.bytes ?? -1,
            });
        }
      }
    } else {
      for (const kind of kinds)
        files.push({
          path: assetPath(asset, kind),
          bytes: asset[kind].bytes,
        });
    }
  }
  for (const body of mounts.mountBodies ?? [])
    if (body.points)
      for (const kind of ['board', 'studio'] as const)
        files.push({
          path: mountPartPath(body.id, kind),
          bytes: body[kind].bytes,
        });
  return files;
}

/** The first described file that is absent or has another size, or
 * undefined when every one is installed. */
export function firstMissingFile(
  root = publicDir,
  gallery = readJson('miniatures/manifest.json') as {
    readonly bodies: readonly { readonly models: readonly IMiniatureAsset[] }[];
  },
  mounts = readJson('miniature-mounts/manifest.json') as {
    readonly models: readonly IMiniatureAsset[];
    readonly mountBodies?: readonly IMountBodyFiles[];
  },
): string | undefined {
  for (const entry of describedFilesForManifests(gallery, mounts)) {
    const file = join(root, entry.path);
    let size: number | undefined;
    try {
      size = statSync(file).size;
    } catch {
      size = undefined;
    }
    if (size !== entry.bytes) return 'public' + entry.path;
  }
  return undefined;
}

const missing = firstMissingFile();

if (missing !== undefined && process.env.MEKSTATION_REQUIRE_MODELS === '1')
  throw Error(
    'MEKSTATION_REQUIRE_MODELS=1 but the miniature model files are not ' +
      'installed (first missing or wrong size: ' +
      missing +
      '). Run `npm run miniatures:fetch` to download them.',
  );

/** True only when every file the two manifests describe exists with the
 * manifest's size. */
export function modelFilesInstalled(): boolean {
  return missing === undefined;
}

/** `it` when the model files are installed, otherwise `it.skip`. */
export const itWithModels: jest.It = modelFilesInstalled() ? it : it.skip;
/** `describe` when the model files are installed, otherwise `describe.skip`. */
export const describeWithModels: jest.Describe = modelFilesInstalled()
  ? describe
  : describe.skip;
