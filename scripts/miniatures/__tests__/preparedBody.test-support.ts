/**
 * Rebuild a prepared bare body from the installed approved mount GLBs on one
 * body: the common prefix of every approved stock assembly is the bare body.
 * Shared by the real-mesh tests that need the exact prepared carrier.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { decodeSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import {
  assetIdentity,
  type IMiniatureAsset,
  type IMountTrial,
} from '@/components/gameplay/miniatureAssets/pack';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IMountRecipe } from '../mounts/contract';
import type { MountLevel } from '../mounts/geometry';

import { encodeMiniature } from '../encode';
import { assetId } from '../mounts/bodies';
import { preparedBodyId } from '../mounts/build';
import { hash } from '../preview';
import { readGlbCopyright } from '../readAsset';

export type IMountManifestAsset = IMiniatureAsset & { mountTrial: IMountTrial };

function* interleave<T>(
  a: readonly T[],
  b: readonly T[],
  acc: T[] = [],
): Generator<T[]> {
  if (!a.length && !b.length) {
    yield acc;
    return;
  }
  if (a.length) yield* interleave(a.slice(1), b, [...acc, a[0]]);
  if (b.length) yield* interleave(a, b.slice(1), [...acc, b[0]]);
}

const bucketKey = (s: IMiniatureSurface): string => `${s.group}/${s.material}`;

export function extractBareBody(
  recipe: IMountRecipe,
  level: MountLevel,
  models: readonly IMountManifestAsset[],
): { readonly surfaces: IMiniatureSurface[]; readonly glbSha256: string } {
  const ordered: {
    readonly model: IMountManifestAsset;
    readonly surfaces: IMiniatureSurface[];
    readonly copyright: string;
  }[] = [];
  for (const model of models) {
    const file = join('public/miniature-mounts', `${model.id}.${level}.glb`);
    const glb = readFileSync(file);
    const raw = decodeSurfaces(
      new Uint8Array(glb).buffer,
      assetIdentity(model, level),
    );
    const lower = raw.filter((s) => s.group === G.Lower);
    const upper = raw.filter((s) => s.group === G.Upper);
    let found: IMiniatureSurface[] | undefined;
    for (const candidate of interleave(lower, upper)) {
      if (surfaceDigest(candidate) === model.mountTrial.surfaceHashes[level]) {
        found = candidate;
        break;
      }
    }
    if (!found) throw Error(`Missing surface order for ${model.id} ${level}`);
    ordered.push({ model, surfaces: found, copyright: readGlbCopyright(glb) });
  }

  const keys = ordered[0].surfaces.map(bucketKey);
  const base: IMiniatureSurface[] = [];
  for (const key of keys) {
    const surfs = ordered.map((o) =>
      o.surfaces.find((s) => bucketKey(s) === key),
    );
    if (surfs.some((s) => !s)) continue;
    const present = surfs as IMiniatureSurface[];
    const [first] = present;
    let triangles = first.indices.length / 3;
    for (const other of present.slice(1)) {
      let k = 0;
      const limit = Math.min(triangles * 3, other.indices.length);
      while (k < limit && other.indices[k] === first.indices[k]) k += 1;
      triangles = Math.min(triangles, Math.floor(k / 3));
    }
    let vertexCount = 0;
    for (;;) {
      vertexCount = 0;
      for (let i = 0; i < triangles * 3; i += 1)
        vertexCount = Math.max(vertexCount, first.indices[i] + 1);
      const same = present.every(
        (s) =>
          Buffer.compare(
            Buffer.from(
              s.positions.buffer,
              s.positions.byteOffset,
              vertexCount * 12,
            ),
            Buffer.from(
              first.positions.buffer,
              first.positions.byteOffset,
              vertexCount * 12,
            ),
          ) === 0 &&
          Buffer.compare(
            Buffer.from(
              s.normals.buffer,
              s.normals.byteOffset,
              vertexCount * 12,
            ),
            Buffer.from(
              first.normals.buffer,
              first.normals.byteOffset,
              vertexCount * 12,
            ),
          ) === 0,
      );
      const closed = present.every((s) => {
        for (let i = triangles * 3; i < s.indices.length; i += 1)
          if (s.indices[i] < vertexCount) return false;
        return true;
      });
      if ((same && closed) || triangles === 0) break;
      triangles -= 1;
    }
    if (triangles > 0) {
      base.push({
        group: first.group,
        material: first.material,
        positions: first.positions.slice(0, vertexCount * 3),
        normals: first.normals.slice(0, vertexCount * 3),
        indices: first.indices.slice(0, triangles * 3),
      });
    }
  }
  const ref = ordered[0];
  const approval = recipe.approvals.find(
    (p) => assetId(recipe, p.label) === ref.model.id,
  )!;
  const bareCopyright =
    ref.copyright.slice(0, -(approval.label.length + 1)) + 'bare.';
  const glb = encodeMiniature(base, {
    id: preparedBodyId(recipe.body.assetPrefix, ''),
    level,
    sourceHash: surfaceDigest(base),
    credit: bareCopyright,
  });
  return { surfaces: base, glbSha256: hash(glb) };
}

/** Read the installed mount manifest models built on one prepared body. */
export function preparedBodyModels(bodyId: string): IMountManifestAsset[] {
  const manifest = JSON.parse(
    readFileSync('public/miniature-mounts/manifest.json', 'utf8'),
  ) as { models: IMountManifestAsset[] };
  return manifest.models.filter((m) => m.mountTrial.baseId === bodyId);
}

/** One released mesh that the game cuts with a prepared table. */
export interface IReleased {
  readonly name: string;
  readonly mesh: (level: MountLevel) => IMiniatureSurface[];
}

function released(folder: string, model: IMiniatureAsset): IReleased {
  return {
    name: `${folder}/${model.id}`,
    mesh: (level) =>
      decodeSurfaces(
        new Uint8Array(
          readFileSync(join('public', folder, `${model.id}.${level}.glb`)),
        ).buffer,
        assetIdentity(model, level),
      ),
  };
}

/** The original print of a body, then every weapon mount built on it. The
 * game applies the body's table to all of them (`loadBattleParts.ts`). */
export function releasedModels(id: string): readonly IReleased[] {
  const { bodies } = JSON.parse(
    readFileSync('public/miniatures/manifest.json', 'utf8'),
  ) as { bodies: { models: IMiniatureAsset[] }[] };
  const print = bodies.flatMap((b) => b.models).find((m) => m.id === id)!;
  return [
    released('miniatures', print),
    ...preparedBodyModels(id).map((m) => released('miniature-mounts', m)),
  ];
}
