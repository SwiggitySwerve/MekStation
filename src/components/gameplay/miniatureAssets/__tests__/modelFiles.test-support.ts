/**
 * The miniature model files (GLB and WebP) are not in git: `npm run
 * miniatures:fetch` installs them beside the committed manifests. Tests
 * that read model bytes run only when every described file is installed,
 * and are reported as skipped otherwise. A job that must have the files sets
 * MEKSTATION_REQUIRE_MODELS=1, which turns a missing file into a load error.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type {
  IMiniatureAsset,
  IMountBodyFiles,
  IWeaponFiles,
  MiniatureFile,
  MountPartFile,
} from '../pack';

import { assetPath, mountPartPath, weaponPath } from '../pack';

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

/** Every file the manifests describe (gallery GLBs/WebPs, complete mount
 * GLBs/WebPs, for v2 assembled mounts, prepared body GLBs, piece libraries and
 * thumbnails, and the GLBs of the weapon shapes), read from disk so module mocks of a manifest never change
 * the answer. */
export function describedFilesForManifests(
  gallery: {
    readonly bodies: readonly { readonly models: readonly IMiniatureAsset[] }[];
  },
  mounts: {
    readonly models: readonly IMiniatureAsset[];
    readonly mountBodies?: readonly IMountBodyFiles[];
  },
  weapons: { readonly shapes: readonly IWeaponFiles[] },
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
  for (const shape of weapons.shapes)
    for (const kind of ['board', 'studio'] as const)
      files.push({ path: weaponPath(shape, kind), bytes: shape[kind].bytes });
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
  weapons = readJson('miniature-weapons/manifest.json') as {
    readonly shapes: readonly IWeaponFiles[];
  },
): string | undefined {
  for (const entry of describedFilesForManifests(gallery, mounts, weapons)) {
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

/** True only when every file the manifests describe exists with the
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
