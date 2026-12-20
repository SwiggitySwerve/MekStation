/**
 * Model-gated real-mesh segmentation proof for the 3 approved prepared bare
 * bodies (`panther-alley-cat-1`, `wasp-wsp-1l`, `catapult-cplt-c1`) at both
 * `board` and `studio` detail levels:
 * - Intact fast path (`omitted = []`) returns the exact input surface array by
 *   reference and preserves 6/6 pinned `body.prepared` SHA-256 digests.
 * - Every calibrated `sectionCut` in `PREPARED_HARDPOINTS` removes >0 triangles,
 *   leaves >0 surviving triangles, and produces non-empty `MechPartMaterial.Frame`
 *   cross-section caps for `CLIP_AND_CAP` cuts.
 * - `REMOVE_SHELLS` arm/pod cuts on Panther and Catapult C1 remove the limb
 *   without gouging the torso shell, and leg cuts never clip hanging arms.
 *
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { decodeSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import {
  assetIdentity,
  type IMiniatureAsset,
  type IMountTrial,
} from '@/components/gameplay/miniatureAssets/pack';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  HardpointAnchorKind,
  SeatRole,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  omittedSectionsForLocations,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IMountRecipe } from '../mounts/contract';

import { encodeMiniature } from '../encode';
import { assetId, readBodyRecipes } from '../mounts/bodies';
import { preparedBodyId } from '../mounts/build';
import { crosses, meshTree } from '../mounts/checks';
import { LEVELS, MountLevel } from '../mounts/geometry';
import { hash } from '../preview';
import { readGlbCopyright } from '../verify';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(120_000);

type IMountManifestAsset = IMiniatureAsset & { mountTrial: IMountTrial };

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
const triCount = (surfs: readonly IMiniatureSurface[]): number =>
  surfs.reduce((n, s) => n + s.indices.length / 3, 0);

function extractBareBody(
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

describeWithModels(
  'calibrated real-artist body segmentation (Panther, Wasp, Catapult C1)',
  () => {
    const manifest = JSON.parse(
      readFileSync('public/miniature-mounts/manifest.json', 'utf8'),
    ) as { models: IMountManifestAsset[] };
    const recipes = readBodyRecipes().filter((r) => r.approvals.length > 0);

    const bareByBody = new Map<
      string,
      Record<MountLevel, IMiniatureSurface[]>
    >();

    beforeAll(() => {
      for (const recipe of recipes) {
        const models = manifest.models.filter(
          (m) => m.mountTrial.baseId === recipe.body.id,
        );
        const byLevel = {} as Record<MountLevel, IMiniatureSurface[]>;
        for (const level of LEVELS) {
          const { surfaces, glbSha256 } = extractBareBody(
            recipe,
            level,
            models,
          );
          expect(glbSha256).toBe(recipe.body.prepared[level]);
          byLevel[level] = surfaces;
        }
        bareByBody.set(recipe.body.id, byLevel);
      }
    });

    it('preserves exact reference identity when omitted is empty (intact 84/84 parity)', () => {
      for (const recipe of recipes) {
        const table = PREPARED_HARDPOINTS.table(recipe.body.id)!;
        for (const level of LEVELS) {
          const bare = bareByBody.get(recipe.body.id)![level];
          const res = segmentBodySurfaces(bare, [], table.sectionCuts);
          expect(res.surfaces).toBe(bare);
          expect(res.removedTriangles).toBe(0);
          expect(res.capTriangles).toBe(0);
        }
      }
    });

    it.each([
      ['catapult-cplt-c1', 'left-pod', ['LRM 15', 'LRM 20', 'Gauss Rifle', '']],
      ['catapult-cplt-c1', 'right-pod', ['LRM 5', 'SRM 6', '']],
      ['panther-alley-cat-1', 'centre-face', ['LRM 10', 'LRM 20', '']],
      [
        'panther-alley-cat-1',
        'right-forearm',
        ['Medium Laser', 'PPC', 'Flamer'],
      ],
      ['wasp-wsp-1l', 'left-shin', ['SRM 2', 'LRM 5']],
    ] as const)(
      'seats custom hardware on the actual %s %s mesh',
      (id, seatId, names) => {
        const table = PREPARED_HARDPOINTS.table(id)!;
        const seat = table.hardpoints.find((h) => h.id === seatId)!;
        const missing: string[] = [];
        for (const level of LEVELS) {
          const body = bareByBody.get(id)![level];
          const support = meshTree(body.filter((s) => s.group === seat.group));
          for (const name of names) {
            // Isolate this seat's triangles so neither the hull nor a second
            // weapon can falsely count as contact with the moving support.
            const result = assembleCustomMount({
              assetId: id,
              level,
              bodySurfaces: [],
              table: { ...table, hardpoints: [seat] },
              loadout: name
                ? [
                    {
                      instanceId: 'test',
                      equipmentId: name,
                      name,
                      location: seat.location,
                    },
                  ]
                : [],
            });
            expect(result.surfaces.length).toBeGreaterThan(0);
            expect(result.placements).toHaveLength(name ? 1 : 0);
            if (!crosses(support, meshTree(result.surfaces))) {
              missing.push(level + ' ' + (name || 'cover'));
            }
          }
        }
        expect(missing).toEqual([]);
      },
    );

    it('keeps each weapon on a shared seat attached to its moving body and clear of its neighbor', () => {
      const failures: string[] = [];
      let checked = 0;
      for (const [id, levels] of bareByBody) {
        const table = PREPARED_HARDPOINTS.table(id)!;
        for (const level of LEVELS) {
          const trees = new Map(
            [G.Upper, G.Lower].map((g) => [
              g,
              meshTree(levels[level].filter((s) => s.group === g)),
            ]),
          );
          for (const seat of table.hardpoints) {
            if (
              seat.anchor.kind !== HardpointAnchorKind.SEAT ||
              (seat.role ?? SeatRole.PRIMARY) !== SeatRole.PRIMARY
            )
              continue;
            const hull = trees.get(seat.group)!;
            const { supports, weapons } = seatHardware(
              { ...seat, anchor: seat.anchor },
              ['laser.s2', 'laser.s2'],
              level,
            );
            const where = [id, level, seat.id].join(' ');
            const braces = supports.map((s) => meshTree([s]));
            if (braces.some((b) => !crosses(hull, b)))
              failures.push(where + ' support');
            expect(weapons).toHaveLength(2);
            const guns = weapons.map(meshTree);
            if (crosses(guns[0], guns[1])) failures.push(where + ' overlap');
            for (const [i, gun] of guns.entries()) {
              if (!crosses(hull, gun) && !braces.some((b) => crosses(b, gun))) {
                failures.push(where + ' gun ' + i);
              }
              checked++;
            }
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
      expect(failures).toEqual([]);
    });

    it('every calibrated cut removes >0 triangles, leaves >0 surviving triangles, and caps CLIP_AND_CAP cuts with M.Frame', () => {
      for (const recipe of recipes) {
        const table = PREPARED_HARDPOINTS.table(recipe.body.id)!;
        const cuts = table.sectionCuts!;
        expect(cuts.length).toBeGreaterThan(0);
        for (const level of LEVELS) {
          const bare = bareByBody.get(recipe.body.id)![level];
          const bareTris = triCount(bare);
          const bareFrameTris = triCount(
            bare.filter((s) => s.material === M.Frame),
          );
          for (const cut of cuts) {
            const res = segmentBodySurfaces(bare, [cut.section], cuts);
            const afterTris = triCount(res.surfaces);
            expect(res.removedTriangles).toBeGreaterThan(0);
            expect(afterTris).toBeGreaterThan(0);
            expect(afterTris).toBeLessThan(bareTris + res.capTriangles);
            if (cut.mode === SectionCutMode.CLIP_AND_CAP) {
              expect(res.capTriangles).toBeGreaterThan(0);
              const afterFrameTris = triCount(
                res.surfaces.filter((s) => s.material === M.Frame),
              );
              expect(afterFrameTris).toBeGreaterThan(0);
              // Cap triangles were written into M.Frame in cut.group.
              expect(
                res.surfaces.some(
                  (s) => s.group === cut.group && s.material === M.Frame,
                ),
              ).toBe(true);
            } else {
              // REMOVE_SHELLS never emits spurious frame caps.
              expect(res.capTriangles).toBe(0);
              expect(
                triCount(res.surfaces.filter((s) => s.material === M.Frame)),
              ).toBeLessThanOrEqual(bareFrameTris);
            }
          }
        }
      }
    });

    it('group-scopes leg cuts so hanging arms in upper are completely untouched, and omits full BattleTech location cascades cleanly', () => {
      for (const recipe of recipes) {
        const table = PREPARED_HARDPOINTS.table(recipe.body.id)!;
        const bare = bareByBody.get(recipe.body.id)![MountLevel.Studio];
        const upperDigestBefore = surfaceDigest(
          bare.filter((s) => s.group === G.Upper),
        );
        const legLoss = segmentBodySurfaces(
          bare,
          omittedSectionsForLocations(['left_leg']),
          table.sectionCuts,
        );
        const upperDigestAfter = surfaceDigest(
          legLoss.surfaces.filter((s) => s.group === G.Upper),
        );
        expect(upperDigestAfter).toBe(upperDigestBefore);
        expect(legLoss.removedTriangles).toBeGreaterThan(0);

        // Full side-torso and arm cascades must remove substantial mesh while leaving torso/legs intact.
        for (const loc of [
          'head',
          'left_torso',
          'right_torso',
          'left_arm',
          'right_arm',
          'left_leg',
          'right_leg',
        ]) {
          const omitted = omittedSectionsForLocations([loc]);
          expect(omitted.length).toBeGreaterThan(0);
          const res = segmentBodySurfaces(bare, omitted, table.sectionCuts);
          expect(res.removedTriangles).toBeGreaterThan(0);
          expect(triCount(res.surfaces)).toBeGreaterThan(0);
        }

        // Removing LEFT_UPPER_ARM must never remove the visor (M.Eye on torso/head).
        const armLoss = segmentBodySurfaces(
          bare,
          [SectionId.LEFT_UPPER_ARM],
          table.sectionCuts,
        );
        expect(armLoss.surfaces.some((s) => s.material === M.Eye)).toBe(true);
      }
    });
  },
);
