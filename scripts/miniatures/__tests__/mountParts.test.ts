/**
 * Model-gated parity proof for runtime prepared-mount assembly:
 * - Assembles all 42 approved mounts at both board and studio levels (84 levels)
 *   through the shared client assembler (`assembleMountSurfaces` / `assembleMount`).
 * - Proves exact `surfaceDigest === approval.surfaceHashes[level]` and exact
 *   re-encoded GLB SHA-256 / bytes / triangles parity against the manifest under
 *   Node 22, plus deep equality with `decodeMiniature` while pack-2 baked GLBs
 *   are installed.
 * - Verifies three negative controls: dropped piece triangle, vertex moved by
 *   1e-3, and piece placed in wrong pose group, each naming design, level and
 *   check.
 * - Verifies `verify.ts` (`checkMounts`) on a staged version 2 manifest, on a
 *   broken piece library, and on zero assembled mounts.
 *
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  IMiniatureSurface,
  MiniatureLevel,
} from '@/components/gameplay/miniatureAssets/format';

import { createBodyResolver } from '@/components/gameplay/battleMiniatures/resolveBody';
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  AssemblyCheck,
  assembleMount,
  assembleMountSurfaces,
  MountAssemblyError,
} from '@/components/gameplay/miniatureAssets/assembleMount';
import { readMountManifest } from '@/components/gameplay/miniatureAssets/catalog';
import {
  decodeMiniature,
  decodeSurfaces,
} from '@/components/gameplay/miniatureAssets/decode';
import {
  assetIdentity,
  mountPartFile,
  type IMiniatureAsset,
  type IMountBodyFiles,
  type IMountTrial,
} from '@/components/gameplay/miniatureAssets/pack';
import {
  decodePieceLibrary,
  encodePieceLibrary,
  type IPieceLibrary,
} from '@/components/gameplay/miniatureAssets/pieceLibrary';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import type { IMountRecipe } from '../mounts/contract';

import { encodeMiniature } from '../encode';
import {
  keyedSeatPieces,
  placeSeatPiecesAtRest,
  type IKeyedPiece,
} from '../mounts/assemble';
import { assetId, readBodyRecipes } from '../mounts/bodies';
import { buildPreparedBodyArtifacts, preparedBodyId } from '../mounts/build';
import { LEVELS, MountLevel } from '../mounts/geometry';
import { hash } from '../preview';
import { readRecipes } from '../recipes';
import {
  checkMounts,
  galleryOrigins,
  mountCreditFromBare,
  readGlbCopyright,
} from '../verify';

// jsdom has `window`, so the equipment reader would fetch. Read the files.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      jest
        .requireActual<typeof import('node:fs')>('node:fs')
        .readFileSync(
          jest
            .requireActual<typeof import('node:path')>('node:path')
            .join(process.cwd(), 'public/data/equipment/official', file),
          'utf8',
        ),
    ),
}));
// Three's JSM GLTFLoader is ESM under node_modules (fine in `tsx`, untransformed in Jest).
// Parse the GLB JSON chunk directly so triangle counts are still verified from the binary.
jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    async parseAsync(buffer: ArrayBuffer) {
      const view = new DataView(buffer);
      const jsonLen = view.getUint32(12, true);
      const doc = JSON.parse(
        Buffer.from(buffer, 20, jsonLen).toString('utf8'),
      ) as {
        meshes: { primitives: { indices: number }[] }[];
        accessors: { count: number }[];
      };
      const meshes = doc.meshes.flatMap((m) =>
        m.primitives.map((p) => ({
          isMesh: true,
          geometry: {
            getIndex: () => ({ count: doc.accessors[p.indices].count }),
            dispose: () => undefined,
          },
          material: { dispose: () => undefined },
        })),
      );
      return {
        scene: {
          traverse: (fn: (node: unknown) => void) => {
            for (const m of meshes) fn(m);
          },
        },
      };
    }
  },
}));
jest.setTimeout(120_000);

type IMountManifestAsset = IMiniatureAsset & { mountTrial: IMountTrial };

interface IInstalledMountsManifest {
  readonly version: number;
  readonly models: readonly IMountManifestAsset[];
  readonly mountBodies?: readonly IMountBodyFiles[];
}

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

function extractBareBodyFromBaked(
  recipe: IMountRecipe,
  level: MountLevel,
  models: readonly IMountManifestAsset[],
): {
  readonly bodyId: string;
  readonly bytes: Buffer;
  readonly base: IMiniatureSurface[];
  readonly sourceHash: string;
  readonly copyright: string;
} {
  const orderedPerModel: {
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
    if (!found)
      throw Error(
        `Could not recover merged bucket order for ${model.id} ${level}`,
      );
    orderedPerModel.push({
      model,
      surfaces: found,
      copyright: readGlbCopyright(glb),
    });
  }

  const keys = orderedPerModel[0].surfaces.map(bucketKey);
  const base: IMiniatureSurface[] = [];
  for (const key of keys) {
    const surfs = orderedPerModel.map((o) =>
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
      const sameVerts = present.every(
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
      const indexClosed = present.every((s) => {
        for (let i = triangles * 3; i < s.indices.length; i += 1)
          if (s.indices[i] < vertexCount) return false;
        return true;
      });
      if ((sameVerts && indexClosed) || triangles === 0) break;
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

  const ref = orderedPerModel[0];
  const approval = recipe.approvals.find(
    (p) => assetId(recipe, p.label) === ref.model.id,
  )!;
  const bareCopyright =
    ref.copyright.slice(0, -(approval.label.length + 1)) + 'bare.';
  const bodyId = preparedBodyId(recipe.body.assetPrefix, '');
  const sourceHash = surfaceDigest(base);
  const bytes = encodeMiniature(base, {
    id: bodyId,
    level,
    sourceHash,
    credit: bareCopyright,
  });
  return { bodyId, bytes, base, sourceHash, copyright: bareCopyright };
}

function mutateLibraryPiece(
  library: IPieceLibrary,
  key: string,
  mutate: (surfaces: readonly IMiniatureSurface[]) => IMiniatureSurface[],
): IPieceLibrary {
  const pieces = new Map(library.pieces);
  const current = pieces.get(key);
  if (!current) throw Error(`Missing piece key ${key} in test library`);
  pieces.set(key, mutate(current));
  return { ...library, pieces };
}

describe('verify.ts v2 zero-mount guard (offline)', () => {
  it('fails when a version 2 manifest contains zero assembled mounts', async () => {
    const service = getNodeCanonicalUnitService();
    const { resolveBody } = createBodyResolver({
      load: async () =>
        service.getIndexSync({ family: 'battlemechs', strict: true }),
      attempts: 1,
    });
    const origins = galleryOrigins(readRecipes());
    await expect(
      checkMounts([], new Map(), [], origins, resolveBody, {
        version: 2,
        mountBodies: [],
      }),
    ).rejects.toThrow(/zero assembled mounts/i);
  });
});

describeWithModels(
  'assembled prepared mount 84/84 parity and negative controls',
  () => {
    const manifest = JSON.parse(
      readFileSync('public/miniature-mounts/manifest.json', 'utf8'),
    ) as IInstalledMountsManifest;
    const recipes = readBodyRecipes().filter((r) => r.approvals.length > 0);

    interface IBaseStage {
      readonly recipe: IMountRecipe;
      readonly models: readonly IMountManifestAsset[];
      readonly mountBody: IMountBodyFiles;
      readonly bareBytes: Record<MountLevel, Buffer>;
      readonly bareSurfaces: Record<MountLevel, IMiniatureSurface[]>;
      readonly bareCopyright: Record<MountLevel, string>;
      readonly libraryBytes: Record<MountLevel, Buffer>;
      readonly libraries: Record<MountLevel, IPieceLibrary>;
      readonly pieceKeysByModel: Readonly<Record<string, readonly string[]>>;
    }

    let stages: IBaseStage[] = [];

    beforeAll(() => {
      stages = recipes.map((recipe) => {
        const models = manifest.models.filter(
          (m) => m.mountTrial.baseId === recipe.body.id,
        );
        expect(models.length).toBe(recipe.approvals.length);
        const bodyId = preparedBodyId(recipe.body.assetPrefix, '');

        if (manifest.version === 2) {
          const mountBody = manifest.mountBodies!.find(
            (b) => b.baseId === recipe.body.id,
          )!;
          const bareBytes = {} as Record<MountLevel, Buffer>;
          const bareSurfaces = {} as Record<MountLevel, IMiniatureSurface[]>;
          const bareCopyright = {} as Record<MountLevel, string>;
          const libraryBytes = {} as Record<MountLevel, Buffer>;
          const libraries = {} as Record<MountLevel, IPieceLibrary>;
          for (const level of LEVELS) {
            const bBytes = readFileSync(
              join(
                'public/miniature-mounts',
                mountPartFile(mountBody.id, level),
              ),
            );
            bareBytes[level] = bBytes;
            bareSurfaces[level] = decodeSurfaces(
              new Uint8Array(bBytes).buffer,
              {
                id: mountBody.id,
                level,
                sourceHash: mountBody[level].surfaceHash,
              },
            );
            bareCopyright[level] = readGlbCopyright(bBytes);
            const libKind =
              level === MountLevel.Board ? 'boardPieces' : 'studioPieces';
            const lBytes = readFileSync(
              join(
                'public/miniature-mounts',
                mountPartFile(mountBody.id, libKind),
              ),
            );
            libraryBytes[level] = lBytes;
            libraries[level] = decodePieceLibrary(lBytes, {
              bodyId: mountBody.id,
              level,
            });
          }
          const pieceKeysByModel: Record<string, readonly string[]> = {};
          for (const m of models)
            pieceKeysByModel[m.id] = m.mountTrial.parts!.pieces;
          return {
            recipe,
            models,
            mountBody,
            bareBytes,
            bareSurfaces,
            bareCopyright,
            libraryBytes,
            libraries,
            pieceKeysByModel,
          };
        }

        // v1 transition: extract pinned bare bodies from installed pack-2 GLBs,
        // build real MKPL piece libraries from recipe seat placements, and decode
        // both back through the client readers.
        const bare = {} as Record<
          MountLevel,
          {
            bytes: Buffer;
            base: IMiniatureSurface[];
            sourceHash: string;
            copyright: string;
          }
        >;
        for (const level of LEVELS) {
          const extracted = extractBareBodyFromBaked(recipe, level, models);
          expect(hash(extracted.bytes)).toBe(recipe.body.prepared[level]);
          bare[level] = extracted;
        }
        const assemblies = models.map((model) => {
          const approval = recipe.approvals.find(
            (a) => assetId(recipe, a.label) === model.id,
          )!;
          const assembly = recipe.assemblies.find(
            (a) => a.id === approval.assembly,
          )!;
          const pieces = {} as Record<MountLevel, readonly IKeyedPiece[]>;
          for (const level of LEVELS) {
            const placed = placeSeatPiecesAtRest(
              recipe,
              level,
              assembly.occupants,
              assembly.cleared,
            );
            pieces[level] = keyedSeatPieces(recipe, placed);
          }
          return { id: model.id, pieces };
        });
        const artifacts = buildPreparedBodyArtifacts({
          bodyId,
          baseId: recipe.body.id,
          bare,
          assemblies,
        });

        const bareBytes = {} as Record<MountLevel, Buffer>;
        const bareSurfaces = {} as Record<MountLevel, IMiniatureSurface[]>;
        const bareCopyright = {} as Record<MountLevel, string>;
        const libraryBytes = {} as Record<MountLevel, Buffer>;
        const libraries = {} as Record<MountLevel, IPieceLibrary>;
        const fileByName = new Map(
          artifacts.files.map((f) => [f.name, f.data]),
        );
        for (const level of LEVELS) {
          const bBytes = fileByName.get(mountPartFile(bodyId, level))!;
          bareBytes[level] = bBytes;
          bareSurfaces[level] = decodeSurfaces(new Uint8Array(bBytes).buffer, {
            id: bodyId,
            level,
            sourceHash: artifacts.mountBody[level].surfaceHash,
          });
          bareCopyright[level] = bare[level].copyright;
          const libKind =
            level === MountLevel.Board ? 'boardPieces' : 'studioPieces';
          const lBytes = fileByName.get(mountPartFile(bodyId, libKind))!;
          libraryBytes[level] = lBytes;
          libraries[level] = decodePieceLibrary(lBytes, { bodyId, level });
        }
        const pieceKeysByModel: Record<string, readonly string[]> = {};
        for (const [id, parts] of Object.entries(artifacts.partsById))
          pieceKeysByModel[id] = parts.pieces;

        return {
          recipe,
          models,
          mountBody: artifacts.mountBody,
          bareBytes,
          bareSurfaces,
          bareCopyright,
          libraryBytes,
          libraries,
          pieceKeysByModel,
        };
      });
    });

    it('assembles all 42 approved mounts at both levels with exact digest, encode and decode parity (84/84)', () => {
      let assembledLevels = 0;
      for (const stage of stages) {
        for (const model of stage.models) {
          const pieceKeys = stage.pieceKeysByModel[model.id];
          for (const level of LEVELS) {
            const surfaces = assembleMountSurfaces({
              mountId: model.id,
              level,
              body: stage.bareSurfaces[level],
              library: stage.libraries[level],
              pieces: pieceKeys,
              surfaceHash: model.mountTrial.surfaceHashes[level],
            });
            expect(surfaceDigest(surfaces)).toBe(
              model.mountTrial.surfaceHashes[level],
            );

            const credit = mountCreditFromBare(
              stage.bareCopyright[level],
              stage.mountBody.id,
              model.id,
            );
            const reencoded = encodeMiniature(surfaces, {
              id: model.id,
              level,
              sourceHash: model.mountTrial.surfaceHashes[level],
              credit,
            });
            expect(hash(reencoded)).toBe(model[level].sha256);
            expect(reencoded.length).toBe(model[level].bytes);
            const triangles = surfaces.reduce(
              (n, s) => n + s.indices.length / 3,
              0,
            );
            expect(triangles).toBe(model[level].triangles);

            const parts = assembleMount({
              mountId: model.id,
              level,
              body: stage.bareSurfaces[level],
              library: stage.libraries[level],
              pieces: pieceKeys,
              surfaceHash: model.mountTrial.surfaceHashes[level],
            });
            expect(parts.every((p) => p.assetId === model.id)).toBe(true);

            if (manifest.version === 1) {
              const baked = readFileSync(
                join('public/miniature-mounts', `${model.id}.${level}.glb`),
              );
              const expectedParts = decodeMiniature(
                new Uint8Array(baked).buffer,
                assetIdentity(model, level),
              );
              // GLB encoding orders lower-group primitives before upper-group
              // primitives while preserving within-group order; compare in
              // that canonical GLB group order.
              const glbOrdered = [
                ...parts.filter((p) => p.group === G.Lower),
                ...parts.filter((p) => p.group === G.Upper),
              ];
              expect(glbOrdered).toHaveLength(expectedParts.length);
              for (let i = 0; i < expectedParts.length; i += 1) {
                const a = glbOrdered[i];
                const b = expectedParts[i];
                expect(a.id).toBe(b.id);
                expect(a.assetId).toBe(b.assetId);
                expect(a.group).toBe(b.group);
                expect(a.material).toBe(b.material);
                expect(a.bevel).toBe(b.bevel);
                expect(a.center).toEqual(b.center);
                expect(a.size).toEqual(b.size);
                expect(
                  Buffer.from(
                    a.skin.positions.buffer,
                    a.skin.positions.byteOffset,
                    a.skin.positions.byteLength,
                  ).equals(
                    Buffer.from(
                      b.skin.positions.buffer,
                      b.skin.positions.byteOffset,
                      b.skin.positions.byteLength,
                    ),
                  ),
                ).toBe(true);
                expect(
                  Buffer.from(
                    a.skin.normals.buffer,
                    a.skin.normals.byteOffset,
                    a.skin.normals.byteLength,
                  ).equals(
                    Buffer.from(
                      b.skin.normals.buffer,
                      b.skin.normals.byteOffset,
                      b.skin.normals.byteLength,
                    ),
                  ),
                ).toBe(true);
                expect(
                  Buffer.from(
                    a.skin.indices.buffer,
                    a.skin.indices.byteOffset,
                    a.skin.indices.byteLength,
                  ).equals(
                    Buffer.from(
                      b.skin.indices.buffer,
                      b.skin.indices.byteOffset,
                      b.skin.indices.byteLength,
                    ),
                  ),
                ).toBe(true);
              }
            }

            assembledLevels += 1;
          }
        }
      }
      expect(assembledLevels).toBe(84);
    });

    it('rejects all three negative controls (dropped triangle, shifted vertex, wrong group) naming design, level and check', () => {
      const stage = stages[0];
      const model = stage.models[0];
      const level: MiniatureLevel = MountLevel.Board;
      const pieceKeys = stage.pieceKeysByModel[model.id];
      const targetKey = pieceKeys[0];

      const expectNamedFailure = (
        run: () => void,
        expectedCheck: AssemblyCheck,
      ) => {
        let caught: unknown;
        try {
          run();
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(MountAssemblyError);
        const err = caught as MountAssemblyError;
        expect(err.mountId).toBe(model.id);
        expect(err.level).toBe(level);
        expect(err.check).toBe(expectedCheck);
        expect(err.message).toContain(model.id);
        expect(err.message).toContain(level);
        expect(err.message).toContain(expectedCheck);
      };

      // 1. Dropped piece triangle.
      const droppedLib = mutateLibraryPiece(
        stage.libraries[level],
        targetKey,
        (surfs) =>
          surfs.map((s, idx) =>
            idx === 0 ? { ...s, indices: s.indices.slice(0, -3) } : s,
          ),
      );
      expectNamedFailure(
        () =>
          assembleMountSurfaces({
            mountId: model.id,
            level,
            body: stage.bareSurfaces[level],
            library: droppedLib,
            pieces: pieceKeys,
            surfaceHash: model.mountTrial.surfaceHashes[level],
          }),
        AssemblyCheck.DIGEST,
      );

      // 2. Vertex moved by 1e-3.
      const shiftedLib = mutateLibraryPiece(
        stage.libraries[level],
        targetKey,
        (surfs) =>
          surfs.map((s, idx) => {
            if (idx !== 0) return s;
            const positions = new Float32Array(s.positions);
            positions[0] += 1e-3;
            return { ...s, positions };
          }),
      );
      expectNamedFailure(
        () =>
          assembleMountSurfaces({
            mountId: model.id,
            level,
            body: stage.bareSurfaces[level],
            library: shiftedLib,
            pieces: pieceKeys,
            surfaceHash: model.mountTrial.surfaceHashes[level],
          }),
        AssemblyCheck.DIGEST,
      );

      // 3a. Piece placed in wrong pose group on the real biped body (upper <-> lower).
      const swappedGroupLib = mutateLibraryPiece(
        stage.libraries[level],
        targetKey,
        (surfs) =>
          surfs.map((s, idx) =>
            idx === 0
              ? { ...s, group: s.group === G.Upper ? G.Lower : G.Upper }
              : s,
          ),
      );
      expectNamedFailure(
        () =>
          assembleMountSurfaces({
            mountId: model.id,
            level,
            body: stage.bareSurfaces[level],
            library: swappedGroupLib,
            pieces: pieceKeys,
            surfaceHash: model.mountTrial.surfaceHashes[level],
          }),
        AssemblyCheck.DIGEST,
      );

      // 3b. Piece placed in a pose group the body lacks -> MISSING_GROUP.
      const lowerOnlyBody = stage.bareSurfaces[level].filter(
        (s) => s.group === G.Lower,
      );
      const lowerOnlyOrder = stage.libraries[level].bodyOrder.filter((k) =>
        k.startsWith(G.Lower + '/'),
      );
      const upperPieceLib: IPieceLibrary = {
        ...stage.libraries[level],
        bodyOrder: lowerOnlyOrder,
      };
      expectNamedFailure(
        () =>
          assembleMountSurfaces({
            mountId: model.id,
            level,
            body: lowerOnlyBody,
            library: upperPieceLib,
            pieces: pieceKeys,
            surfaceHash: model.mountTrial.surfaceHashes[level],
          }),
        AssemblyCheck.MISSING_GROUP,
      );
    });

    it('verifies a staged v2 pack through verify.ts checkMounts and rejects a broken library', async () => {
      const tempRoot = mkdtempSync(join(tmpdir(), 'minis-verify-v2-'));
      const mountsDir = join(tempRoot, 'miniature-mounts');
      mkdirSync(mountsDir, { recursive: true });
      try {
        const stage = stages[2]; // Catapult C1 (2 mounts, fastest full pose+GLTFLoader check)
        const v2Models: IMountManifestAsset[] = stage.models.map((m) => ({
          ...m,
          mountTrial: {
            ...m.mountTrial,
            parts: {
              body: stage.mountBody.id,
              pieces: stage.pieceKeysByModel[m.id],
            },
          },
        }));
        const v2Manifest = {
          version: 2 as const,
          mountBodies: [stage.mountBody],
          models: v2Models,
        };
        for (const level of LEVELS) {
          writeFileSync(
            join(mountsDir, mountPartFile(stage.mountBody.id, level)),
            stage.bareBytes[level],
          );
          const libKind =
            level === MountLevel.Board ? 'boardPieces' : 'studioPieces';
          writeFileSync(
            join(mountsDir, mountPartFile(stage.mountBody.id, libKind)),
            stage.libraryBytes[level],
          );
        }
        for (const m of v2Models) {
          copyFileSync(
            join('public/miniature-mounts', `${m.id}.webp`),
            join(mountsDir, `${m.id}.webp`),
          );
        }

        const catalog = readMountManifest(v2Manifest);
        expect(catalog.rejected).toEqual([]);
        const service = getNodeCanonicalUnitService();
        const { resolveBody } = createBodyResolver({
          load: async () =>
            service.getIndexSync({ family: 'battlemechs', strict: true }),
          attempts: 1,
        });
        const origins = galleryOrigins(readRecipes());

        const counts = await checkMounts(
          v2Models,
          catalog.byDesign,
          catalog.rejected,
          origins,
          resolveBody,
          {
            version: 2,
            mountBodies: [stage.mountBody],
            publicRoot: tempRoot,
          },
        );
        expect(counts.mounts).toBe(v2Models.length);
        expect(counts.assembledMounts).toBe(v2Models.length);
        expect(counts.bodies).toBe(1);
        expect(counts.libraries).toBe(2);
        expect(counts.levels).toBe(v2Models.length * 2);

        // Corrupt the board piece library bytes and confirm checkMounts fails.
        const libPath = join(
          mountsDir,
          mountPartFile(stage.mountBody.id, 'boardPieces'),
        );
        const corrupted = Buffer.from(stage.libraryBytes[MountLevel.Board]);
        corrupted[corrupted.length - 1] ^= 0xff;
        writeFileSync(libPath, corrupted);
        await expect(
          checkMounts(
            v2Models,
            catalog.byDesign,
            catalog.rejected,
            origins,
            resolveBody,
            {
              version: 2,
              mountBodies: [stage.mountBody],
              publicRoot: tempRoot,
            },
          ),
        ).rejects.toThrow(/pieces\.bin|sha256|AssertionError/i);

        // Even if the manifest digest is updated to match a semantically broken
        // library (valid MKPL with a dropped triangle), assembly digest still fails.
        const brokenPieces = stage.libraries[MountLevel.Board].bodyOrder;
        const firstKey = stage.pieceKeysByModel[v2Models[0].id][0];
        const brokenEntries = [...stage.libraries[MountLevel.Board].pieces].map(
          ([key, surfaces]) => ({
            key,
            surfaces:
              key === firstKey
                ? surfaces.map((s, idx) =>
                    idx === 0 ? { ...s, indices: s.indices.slice(0, -3) } : s,
                  )
                : surfaces,
          }),
        );
        const brokenLibBytes = Buffer.from(
          encodePieceLibrary({
            bodyId: stage.mountBody.id,
            level: MountLevel.Board,
            bodyOrder: brokenPieces,
            pieces: brokenEntries,
          }),
        );
        writeFileSync(libPath, brokenLibBytes);
        const updatedBody: IMountBodyFiles = {
          ...stage.mountBody,
          boardPieces: {
            sha256: hash(brokenLibBytes),
            bytes: brokenLibBytes.length,
          },
        };
        await expect(
          checkMounts(
            v2Models,
            catalog.byDesign,
            catalog.rejected,
            origins,
            resolveBody,
            {
              version: 2,
              mountBodies: [updatedBody],
              publicRoot: tempRoot,
            },
          ),
        ).rejects.toThrow(MountAssemblyError);
      } finally {
        rmSync(tempRoot, { recursive: true, force: true });
      }
    });
  },
);
