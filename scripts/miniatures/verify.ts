/**
 * Offline check for a converted pack. Only built files and the stock unit
 * catalog are required. Exercise a second reader and both map renderers.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { boardScale } from '@/components/gameplay/battleMiniatures/boardScale';
import { createBodyResolver } from '@/components/gameplay/battleMiniatures/resolveBody';
import { buildSculptLocalMesh } from '@/components/gameplay/BattleView3D/BattleView3D.sculptGeometry';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import {
  modelBody,
  rejectedAssemblies,
  stockModel,
  weaponMounts,
} from '@/components/gameplay/miniatureAssets/catalog';
import { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';
import {
  assetIdentity,
  assetPath,
  type MiniatureFile,
  type IMiniatureAsset,
} from '@/components/gameplay/miniatureAssets/pack';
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

import { depictedErrors, stockRoster } from './mounts/checks';
import { hash } from './preview';
import {
  readRecipes,
  checkRecipes,
  modelTreatment,
  type IRecipe,
} from './recipes';

function read(asset: IMiniatureAsset, kind: MiniatureFile) {
  const name = assetPath(asset, kind);
  const data = readFileSync('public' + name);
  assert.equal(data.length, asset[kind].bytes, name);
  assert.equal(hash(data), asset[kind].sha256, name);
  return data;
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

async function checkFiles(
  asset: IMiniatureAsset,
  tonnage: number,
  frame: ReturnType<typeof modelTreatment>,
) {
  const preview = await sharp(read(asset, 'thumbnail')).metadata();
  assert(
    preview.format === 'webp' &&
      preview.width === 224 &&
      preview.height === 224 &&
      preview.hasAlpha,
    asset.id + ' thumbnail',
  );
  for (const level of ['board', 'studio'] as const) {
    const bytes = new Uint8Array(read(asset, level)).buffer;
    const parts = decodeMiniature(bytes, assetIdentity(asset, level));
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
    assert.equal(
      triangles,
      asset[level].triangles,
      asset.id + ' glTF ' + level,
    );
    assert.equal(
      parts.reduce((n, p) => n + p.skin.indices.length / 3, 0),
      triangles,
      asset.id + ' game ' + level,
    );
    if (level === 'board') checkBoard(asset, parts, tonnage);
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
  readonly bodies: number;
  readonly files: number;
  readonly poses: number;
}

/** Check every weapon-mount entry the way the game reads it: the catalog
 * accepted all of them, one per stock design, on that design's gallery body
 * and print, with the roster signature recomputed from the stock record,
 * valid depicted items, and the same file, visor and board-pose checks as a
 * gallery print. Any count of zero fails. */
export async function checkMounts(
  models: readonly IMiniatureAsset[],
  accepted: ReadonlyMap<string, IMiniatureAsset>,
  rejected: readonly unknown[],
  origins: Origins,
  resolveBody: BodyResolver,
): Promise<IMountCounts> {
  assert.deepEqual(rejected, [], 'rejected weapon mounts');
  const service = getNodeCanonicalUnitService();
  const options = { family: 'battlemechs' as const, strict: true };
  const designs = new Set<string>();
  const bodies = new Set<string>();
  let files = 0;
  for (const asset of models) {
    const mount = asset.mountTrial;
    assert(mount && !asset.designId, asset.id + ' trial');
    const id = mount.stockId;
    assert(!designs.has(id), id + ' has two weapon mounts');
    designs.add(id);
    assert.deepStrictEqual(accepted.get(id), asset, asset.id + ' not accepted');
    const body = modelBody(id);
    assert(body && body.variantIds.includes(id), asset.id + ' gallery body');
    const unit = service.getByIdSync(id, options);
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
    assert.deepStrictEqual(
      stockModel(id, asset.id, body.tonnage, body.referenceId),
      asset,
      asset.id + ' unavailable',
    );
    assert.notEqual(
      stockModel(id, undefined, body.tonnage, body.referenceId)?.id,
      asset.id,
      asset.id + ' must not be the default',
    );
    await checkFiles(
      asset,
      body.tonnage,
      modelTreatment(base.row, body.tonnage, base.entry),
    );
    bodies.add(mount.baseId);
    files += 3;
  }
  assert.equal(accepted.size, models.length, 'accepted weapon mounts');
  const counts = {
    mounts: models.length,
    bodies: bodies.size,
    files,
    poses: models.length * poses.length,
  };
  for (const [name, value] of Object.entries(counts))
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
  ) as { models: IMiniatureAsset[] };
  const mounts = await checkMounts(
    installed.models,
    weaponMounts(),
    rejectedAssemblies(),
    origins,
    resolveBody,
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
