/**
 * Offline check for a converted pack. Only built files and the stock unit
 * catalog are required. Exercise a second reader and both map renderers.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import type {
  IMiniatureSurface,
  MiniatureLevel,
} from '@/components/gameplay/miniatureAssets/format';

import { boardScale } from '@/components/gameplay/battleMiniatures/boardScale';
import { createBodyResolver } from '@/components/gameplay/battleMiniatures/resolveBody';
import { buildSculptLocalMesh } from '@/components/gameplay/BattleView3D/BattleView3D.sculptGeometry';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { assembleMountSurfaces } from '@/components/gameplay/miniatureAssets/assembleMount';
import {
  modelBody,
  rejectedAssemblies,
  stockModel,
  weaponMounts,
} from '@/components/gameplay/miniatureAssets/catalog';
import {
  decodeBody,
  decodeMiniature,
  decodeSurfaces,
  partsFromSurfaces,
} from '@/components/gameplay/miniatureAssets/decode';
import {
  assetIdentity,
  assetPath,
  mountPartPath,
  type IMiniatureAsset,
  type IMountBodyFiles,
  type MiniatureFile,
  type MountPartFile,
} from '@/components/gameplay/miniatureAssets/pack';
import {
  decodePieceLibrary,
  type IPieceLibrary,
} from '@/components/gameplay/miniatureAssets/pieceLibrary';
import {
  hardpointTableErrors,
  type IChassisHardpointTable,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { measureMechModelBounds } from '@/components/gameplay/tabletop/mechMesh';
import {
  placeOnGround,
  MechPosture,
  type IMechPose,
} from '@/components/gameplay/tabletop/mechMeshGround';
import { sculptPalette } from '@/components/gameplay/tabletop/mechPalette';
import { paintMiniature } from '@/components/gameplay/tabletop/miniatureRendering/paintMiniature';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { GameSide } from '@/types/gameplay';
import { isMechUnit } from '@/types/unit/BaseUnitInterfaces';

import { hash } from './digest';
import { encodeMiniature } from './encode';
import { depictedErrors, stockRoster } from './mounts/checks';
import { readGlbCopyright, readVerifiedAsset } from './readAsset';
import {
  readRecipes,
  checkRecipes,
  modelTreatment,
  type IRecipe,
} from './recipes';

function read(
  asset: IMiniatureAsset,
  kind: MiniatureFile,
  publicRoot = 'public',
) {
  const directory = dirname(join(publicRoot, assetPath(asset, kind)));
  return readVerifiedAsset(directory, asset, kind);
}

function readMountPart(
  body: IMountBodyFiles,
  kind: MountPartFile,
  publicRoot = 'public',
) {
  const name = mountPartPath(body.id, kind);
  const data = readFileSync(join(publicRoot, name));
  assert.equal(data.length, body[kind]?.bytes, name);
  assert.equal(hash(data), body[kind]?.sha256, name);
  return data;
}

/** Derive an assembled mount's credit line from its bare body GLB's credit. */
export function mountCreditFromBare(
  bareCopyright: string,
  bodyId: string,
  mountId: string,
): string {
  const bareIndex = bodyId.indexOf('-bare');
  if (bareIndex <= 0) throw Error('Unexpected prepared body id: ' + bodyId);
  const prefix = bodyId.slice(0, bareIndex) + '-';
  if (!mountId.startsWith(prefix))
    throw Error(
      `Mount ${mountId} does not share prefix ${prefix} of ${bodyId}`,
    );
  const label = mountId.slice(prefix.length);
  const bareSuffix = bodyId.slice(bareIndex + 1) + '.';
  if (!bareCopyright.endsWith(bareSuffix))
    throw Error(
      `Bare body credit does not end with "${bareSuffix}": ${bareCopyright}`,
    );
  return bareCopyright.slice(0, -bareSuffix.length) + label + '.';
}

const poses: IMechPose[] = [
  ...Array.from({ length: 6 }, (_, headingSteps) => ({
    headingSteps,
    twistSteps: 0,
    posture: MechPosture.Standing,
  })),
  { headingSteps: 2, twistSteps: 1, posture: MechPosture.Standing },
  { headingSteps: 4, twistSteps: -1, posture: MechPosture.Standing },
  { headingSteps: 3, twistSteps: 0, posture: MechPosture.Prone },
  { headingSteps: 1, twistSteps: 0, posture: MechPosture.Wrecked },
];
function checkBoard(
  asset: IMiniatureAsset,
  body: ReturnType<typeof decodeMiniature>,
  tonnage: number,
) {
  const parts = boardScale(body, tonnage);
  for (const [i, pose] of poses.entries()) {
    const name = asset.id + ' pose ' + i;
    const orbit = buildSculptLocalMesh(parts, pose);
    let triangles = 0,
      ground = Infinity;
    for (const { positions, indices } of Object.values(orbit.buckets)) {
      triangles += indices.length / 3;
      for (let k = 1; k < positions.length; k += 3)
        ground = Math.min(ground, positions[k]);
    }
    assert.equal(triangles, asset.board.triangles, name);
    assert(Number.isFinite(orbit.top) && orbit.top > ground, name);
    if (pose.posture !== MechPosture.Wrecked)
      assert(Math.abs(ground) < 1e-4, name + ' ground ' + ground);
    const model = placeOnGround(parts, pose, projectTabletopVertex);
    const paint = sculptPalette(
      i % 2 ? GameSide.Opponent : GameSide.Player,
      pose.posture === MechPosture.Wrecked,
    );
    const frame = paintMiniature(model, paint, 2 + (i % 2));
    assert(
      frame.rgba.some((value, p) => p % 4 === 3 && value === 255),
      name + ' empty frame',
    );
    const box = measureMechModelBounds(parts, pose, projectTabletopVertex);
    assert(
      box.minX < box.maxX &&
        box.minY < box.maxY &&
        Object.values(box).every(Number.isFinite),
      name + ' bounds',
    );
    if (pose.posture === MechPosture.Standing)
      assert(Math.max(-box.minX, box.maxX) < 34.4, name + ' overhang');
  }
}

async function checkDecodedLevel(
  asset: IMiniatureAsset,
  level: MiniatureLevel,
  bytes: ArrayBuffer,
  parts: ReturnType<typeof decodeMiniature>,
  tonnage: number,
  frame: ReturnType<typeof modelTreatment>,
) {
  const label = asset.id + ' ' + level;
  const lowest = (group: G) =>
    Math.min(
      ...parts
        .filter((p) => p.group === group)
        .map((p) => p.center[2] - p.size[2] / 2),
    );
  assert(Math.abs(lowest(G.Lower)) < 1e-4, label + ' lower frame off ground');
  assert.equal(
    Number.isFinite(lowest(G.Upper)),
    !frame.rigid,
    label + ' bearing',
  );
  // A blade may rest on its tip if an artist measured a zero-height
  // arm boundary. Otherwise all contact with the map belongs to the base.
  if (frame.arms?.[1] !== 0)
    assert(lowest(G.Upper) > 1e-4, label + ' movable part touches ground');
  assert(
    parts.some((p) => p.material === M.Eye),
    label + ' missing visor',
  );
  const doc = await new GLTFLoader().parseAsync(bytes, '');
  let triangles = 0;
  doc.scene.traverse((node) => {
    if (!(node as Mesh).isMesh) return;
    const mesh = node as Mesh;
    triangles += mesh.geometry.getIndex()!.count / 3;
    mesh.geometry.dispose();
    for (const material of [mesh.material].flat()) material.dispose();
  });
  assert.equal(triangles, asset[level].triangles, asset.id + ' glTF ' + level);
  assert.equal(
    parts.reduce((n, p) => n + p.skin.indices.length / 3, 0),
    triangles,
    asset.id + ' game ' + level,
  );
  if (level === 'board') checkBoard(asset, parts, tonnage);
}

interface IAssembledCache {
  readonly bodies: Map<
    string,
    {
      readonly surfaces: readonly IMiniatureSurface[];
      readonly copyright: string;
    }
  >;
  readonly libraries: Map<string, IPieceLibrary>;
}

async function checkFiles(
  asset: IMiniatureAsset,
  tonnage: number,
  frame: ReturnType<typeof modelTreatment>,
  options: {
    readonly publicRoot?: string;
    readonly mountBodies?: ReadonlyMap<string, IMountBodyFiles>;
    readonly cache?: IAssembledCache;
  } = {},
) {
  const publicRoot = options.publicRoot ?? 'public';
  const preview = await sharp(read(asset, 'thumbnail', publicRoot)).metadata();
  assert(
    preview.format === 'webp' &&
      preview.width === 224 &&
      preview.height === 224 &&
      preview.hasAlpha,
    asset.id + ' thumbnail',
  );
  const mountParts = asset.mountTrial?.parts;
  for (const level of ['board', 'studio'] as const) {
    if (mountParts) {
      const mountBody = options.mountBodies?.get(mountParts.body);
      assert(
        mountBody,
        `${asset.id} references unknown mountBody ${mountParts.body}`,
      );
      assert.equal(
        mountBody.baseId,
        asset.mountTrial!.baseId,
        `${asset.id} mountBody baseId mismatch`,
      );
      const cacheKey = `${mountBody.id}:${level}`;
      let bodyEntry = options.cache?.bodies.get(cacheKey);
      if (!bodyEntry) {
        const bareBytes = readMountPart(mountBody, level, publicRoot);
        const surfaces = decodeSurfaces(new Uint8Array(bareBytes).buffer, {
          id: mountBody.id,
          level,
          sourceHash: mountBody[level].surfaceHash,
        });
        bodyEntry = { surfaces, copyright: readGlbCopyright(bareBytes) };
        options.cache?.bodies.set(cacheKey, bodyEntry);
      }
      let library = options.cache?.libraries.get(cacheKey);
      if (!library) {
        const libKind: MountPartFile =
          level === 'board' ? 'boardPieces' : 'studioPieces';
        const libBytes = readMountPart(mountBody, libKind, publicRoot);
        library = decodePieceLibrary(libBytes, {
          bodyId: mountBody.id,
          level,
        });
        options.cache?.libraries.set(cacheKey, library);
      }
      const assembled = assembleMountSurfaces({
        mountId: asset.id,
        level,
        body: bodyEntry.surfaces,
        library,
        pieces: mountParts.pieces,
        surfaceHash: asset.mountTrial!.surfaceHashes[level],
      });
      const credit = mountCreditFromBare(
        bodyEntry.copyright,
        mountBody.id,
        asset.id,
      );
      const encoded = encodeMiniature(assembled, {
        id: asset.id,
        level,
        sourceHash: asset.mountTrial!.surfaceHashes[level],
        credit,
      });
      assert.equal(
        encoded.length,
        asset[level].bytes,
        `${asset.id} ${level} re-encoded bytes`,
      );
      assert.equal(
        hash(encoded),
        asset[level].sha256,
        `${asset.id} ${level} re-encoded sha256`,
      );
      const parts = partsFromSurfaces(asset.id, assembled);
      await checkDecodedLevel(
        asset,
        level,
        new Uint8Array(encoded).buffer,
        parts,
        tonnage,
        frame,
      );
    } else {
      const bytes = new Uint8Array(read(asset, level, publicRoot)).buffer;
      const parts = decodeMiniature(bytes, assetIdentity(asset, level));
      await checkDecodedLevel(asset, level, bytes, parts, tonnage, frame);
    }
  }
}

type Origins = ReadonlyMap<
  string,
  { readonly row: IRecipe; readonly entry: IRecipe['models'][number] }
>;
type BodyResolver = ReturnType<typeof createBodyResolver>['resolveBody'];

/** Each gallery model id with the recipe row and entry that produced it. */
export function galleryOrigins(recipes: readonly IRecipe[]): Origins {
  return new Map(
    recipes.flatMap((row) =>
      row.models.map((entry) => [entry.id, { row, entry }] as const),
    ),
  );
}

export interface IMountCounts {
  readonly mounts: number;
  readonly assembledMounts: number;
  readonly bodies: number;
  readonly libraries: number;
  readonly levels: number;
  readonly files: number;
  readonly poses: number;
}

export interface ICheckMountsOptions {
  readonly version?: number;
  readonly mountBodies?: readonly IMountBodyFiles[];
  readonly publicRoot?: string;
}

/** Check every weapon-mount entry the way the game reads it: the catalog
 * accepted all of them, one per stock design, on that design's gallery body
 * and print, with the roster signature recomputed from the stock record,
 * valid depicted items, and the same file, visor and board-pose checks as a
 * gallery print (assembling through `assembleMountSurfaces` for v2 mounts).
 * Any required count of zero fails. */
export async function checkMounts(
  models: readonly IMiniatureAsset[],
  accepted: ReadonlyMap<string, IMiniatureAsset>,
  rejected: readonly unknown[],
  origins: Origins,
  resolveBody: BodyResolver,
  options: ICheckMountsOptions = {},
): Promise<IMountCounts> {
  assert.deepEqual(rejected, [], 'rejected weapon mounts');
  const service = getNodeCanonicalUnitService();
  const unitOptions = { family: 'battlemechs' as const, strict: true };
  const designs = new Set<string>();
  const bodies = new Set<string>();
  const mountBodyMap = new Map(
    (options.mountBodies ?? []).map((b) => [b.id, b] as const),
  );
  const cache: IAssembledCache = {
    bodies: new Map(),
    libraries: new Map(),
  };
  let files = 0;
  let assembledMounts = 0;
  for (const asset of models) {
    const mount = asset.mountTrial;
    assert(mount && !asset.designId, asset.id + ' trial');
    const id = mount.stockId;
    assert(!designs.has(id), id + ' has two weapon mounts');
    designs.add(id);
    assert.deepStrictEqual(accepted.get(id), asset, asset.id + ' not accepted');
    const body = modelBody(id);
    assert(body && body.variantIds.includes(id), asset.id + ' gallery body');
    const unit = service.getByIdSync(id, unitOptions);
    assert(
      unit &&
        unit.id === id &&
        unit.tonnage === body.tonnage &&
        isMechUnit(unit),
      id,
    );
    const match = await resolveBody(id, body.tonnage);
    assert.equal(match?.recipe.referenceId, body.referenceId, asset.id);
    const base = origins.get(mount.baseId);
    assert(
      base && base.row.referenceId === body.referenceId,
      asset.id + ' body',
    );
    assert(
      body.models.some((m) => m.id === mount.baseId),
      asset.id + ' base model',
    );
    assert.equal(asset.sourceHash, base.entry.sha256, asset.id + ' source');
    assert.equal(asset.original, base.entry.original, asset.id + ' file');
    const roster = await stockRoster(id, body.tonnage);
    assert.equal(mount.rosterHash, roster.rosterHash, asset.id + ' roster');
    assert.deepEqual(
      depictedErrors(
        { id: asset.id, stockId: id, depicted: mount.depicted },
        roster,
      ),
      [],
      asset.id + ' depicted',
    );
    if (!options.publicRoot) {
      assert.deepStrictEqual(
        stockModel(id, asset.id, body.tonnage, body.referenceId),
        asset,
        asset.id + ' unavailable',
      );
    }
    assert.notEqual(
      stockModel(id, undefined, body.tonnage, body.referenceId)?.id,
      asset.id,
      asset.id + ' must not be the default',
    );
    await checkFiles(
      asset,
      body.tonnage,
      modelTreatment(base.row, body.tonnage, base.entry),
      {
        publicRoot: options.publicRoot,
        mountBodies: mountBodyMap,
        cache,
      },
    );
    bodies.add(mount.baseId);
    if (mount.parts) {
      assembledMounts += 1;
      files += 1;
    } else {
      files += 3;
    }
  }
  assert.equal(accepted.size, models.length, 'accepted weapon mounts');
  let pointBodies = 0;
  for (const body of options.mountBodies ?? []) {
    if (!body.points) continue;
    pointBodies += 1;
    assert(origins.has(body.baseId), body.id + ' base print');
    for (const level of ['board', 'studio'] as const) {
      const { points } = decodeBody(
        readMountPart(body, level, options.publicRoot),
        { id: body.id, level, sourceHash: body[level].surfaceHash },
      );
      assert.deepEqual(hardpointTableErrors(points), [], body.id + ' points');
      assert.equal(
        (points as IChassisHardpointTable).chassisId,
        body.baseId,
        body.id + ' points',
      );
    }
  }
  if (options.version === 2 && assembledMounts + pointBodies === 0)
    assert.fail('checked zero assembled mounts in version 2 manifest');
  if (assembledMounts > 0) {
    assert(cache.bodies.size > 0, 'checked zero prepared body files');
    assert(cache.libraries.size > 0, 'checked zero piece libraries');
  }
  const counts: IMountCounts = {
    mounts: models.length,
    assembledMounts,
    bodies: bodies.size,
    libraries: cache.libraries.size,
    levels: models.length * 2,
    files: files + cache.bodies.size + cache.libraries.size + pointBodies * 2,
    poses: models.length * poses.length,
  };
  for (const [name, value] of Object.entries({
    mounts: counts.mounts,
    bodies: counts.bodies,
    levels: counts.levels,
    files: counts.files,
    poses: counts.poses,
  }))
    assert(value > 0, 'checked no weapon-mount ' + name);
  return counts;
}

async function main() {
  const service = getNodeCanonicalUnitService();
  const options = { family: 'battlemechs' as const, strict: true };
  const recipes = readRecipes();
  const catalog = checkRecipes(recipes, workshopEntries());
  const { resolveBody } = createBodyResolver({
    load: async () => service.getIndexSync(options),
    attempts: 1,
  });
  let models = 0,
    designs = 0,
    exact = 0,
    empty = 0;
  const origins = galleryOrigins(recipes);
  const references = new Set(recipes.map((row) => row.referenceId));
  for (const ref of references) {
    const body = modelBody(ref);
    assert(body, ref + ' missing in the manifest');
    assert.deepEqual(body.variantIds, catalog.get(ref)?.variantIds);
    for (const id of body.variantIds) {
      const unit = service.getByIdSync(id, options);
      assert(
        unit &&
          unit.id === id &&
          unit.tonnage === body.tonnage &&
          isMechUnit(unit),
        id,
      );
      const adapted = adaptUnitFromData(unit, options);
      const match = await resolveBody(id, adapted.tonnage);
      assert.equal(match?.recipe.referenceId, ref, id);
      assert.equal(
        body.emptyRosterIds?.includes(id) ?? false,
        adapted.weapons.length === 0,
        id,
      );
      assert(
        adapted.weapons.every((w) => w.location && mapMechLocation(w.location)),
        id + ' weapon location',
      );
      const selected = stockModel(id, undefined, body.tonnage, ref);
      assert(selected, id + ' default');
      if (selected.designId === id) exact++;
      if (!adapted.weapons.length) empty++;
      designs++;
    }
    for (const asset of body.models) {
      assert.equal(stockModel(ref, asset.id), asset, asset.id + ' unavailable');
      const origin = origins.get(asset.id);
      assert(origin && origin.row.referenceId === ref, asset.id + ' source');
      assert.equal(asset.sourceHash, origin.entry.sha256, asset.id + ' input');
      assert.equal(
        asset.attachment?.sha256,
        origin.entry.attachment?.sha256,
        asset.id + ' attachment',
      );
      assert.equal(
        asset.designId,
        origin.entry.designId,
        asset.id + ' model code',
      );
      await checkFiles(
        asset,
        body.tonnage,
        modelTreatment(origin.row, body.tonnage, origin.entry),
      );
      models++;
    }
  }
  assert.equal(
    models,
    recipes.reduce((n, row) => n + row.models.length, 0),
  );
  const installed = JSON.parse(
    readFileSync('public/miniature-mounts/manifest.json', 'utf8'),
  ) as {
    version: number;
    models: IMiniatureAsset[];
    mountBodies?: IMountBodyFiles[];
  };
  const mounts = await checkMounts(
    installed.models,
    weaponMounts(),
    rejectedAssemblies(),
    origins,
    resolveBody,
    { version: installed.version, mountBodies: installed.mountBodies },
  );
  for (const [name, value] of Object.entries({
    models,
    bodies: references.size,
    designs,
  }))
    assert(value > 0, 'checked no gallery ' + name);
  process.stdout.write(
    JSON.stringify({
      models,
      bodies: references.size,
      designs,
      exact,
      empty,
      mounts,
      glbFiles: (models + mounts.mounts) * 2,
      posesPerView: (models + mounts.mounts) * poses.length,
    }) + '\n',
  );
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(
      String(error instanceof Error ? error.stack : error) + '\n',
    );
    process.exitCode = 1;
  });
