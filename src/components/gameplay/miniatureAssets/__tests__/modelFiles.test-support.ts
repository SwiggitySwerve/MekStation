/**
 * The miniature model files (GLB and WebP) are not in git: `npm run
 * miniatures:fetch` installs them beside the two committed manifests. Tests
 * that read model bytes run only when every described file is installed,
 * and are reported as skipped otherwise. A job that must have the files sets
 * MEKSTATION_REQUIRE_MODELS=1, which turns a missing file into a load error.
 *
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { IMiniatureAsset, MiniatureFile } from '../pack';

import { assetPath } from '../pack';

const publicDir = join(__dirname, '../../../../../public');
const kinds: readonly MiniatureFile[] = ['board', 'studio', 'thumbnail'];

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(join(publicDir, path), 'utf8'));
}

/** Every asset both manifests describe, read from disk so module mocks of a
 * manifest never change the answer. */
function describedAssets(): readonly IMiniatureAsset[] {
  const gallery = readJson('miniatures/manifest.json') as {
    readonly bodies: readonly { readonly models: readonly IMiniatureAsset[] }[];
  };
  const mounts = readJson('miniature-mounts/manifest.json') as {
    readonly models: readonly IMiniatureAsset[];
  };
  return [...gallery.bodies.flatMap((b) => b.models), ...mounts.models];
}

/** The first described file that is absent or has another size, or
 * undefined when every one is installed. */
function firstMissingFile(): string | undefined {
  for (const asset of describedAssets())
    for (const kind of kinds) {
      const file = join(publicDir, assetPath(asset, kind));
      let size: number | undefined;
      try {
        size = statSync(file).size;
      } catch {
        size = undefined;
      }
      if (size !== asset[kind].bytes) return 'public' + assetPath(asset, kind);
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
