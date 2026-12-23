/**
 * Read one hash-pinned gallery print and enumerate its connected shells.
 * Shell ordinals are only meaningful for these exact bytes and this reader:
 * zero-based, in the order of each shell's first triangle.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';

import type { IMiniaturePack } from '@/components/gameplay/miniatureAssets/pack';
import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

import type { IModelTreatment } from '../convert';

import gallery from '../../../public/miniatures/manifest.json';
import { connectedVertices } from '../articulation';
import { hash } from '../digest';
import { modelTreatment, readRecipes, type IRecipe } from '../recipes';
import { findSourceFiles } from '../sourceFiles';
import { readStl } from '../stl';

export interface ISourceShell {
  readonly id: number;
  /** Triangle ordinals in the decoded print, ascending. */
  readonly triangles: readonly number[];
  readonly lo: V3;
  readonly hi: V3;
}

export interface ILoadedSource {
  readonly modelId: string;
  readonly sha256: string;
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly shells: readonly ISourceShell[];
  /** The gallery recipe row, its model entry and the resolved treatment. */
  readonly recipe: IRecipe;
  readonly model: IRecipe['models'][number];
  readonly tonnage: number;
  readonly treatment: IModelTreatment;
}

/** Group triangles into vertex-connected shells. */
export function enumerateShells(
  positions: Float32Array,
  indices: Uint32Array,
): ISourceShell[] {
  const min = Math.min,
    max = Math.max;
  const count = positions.length / 3;
  const root = connectedVertices(count, indices);
  // Shell ordinals follow each shell's first triangle, whatever its root is.
  const ordinal = new Int32Array(count);
  const triangles: number[][] = [];
  const bounds: number[][] = [];
  for (let j = 0; j < indices.length; j += 3) {
    const key = root(indices[j]);
    let id = ordinal[key] - 1;
    if (id < 0) {
      id = triangles.length;
      ordinal[key] = id + 1;
      triangles.push([]);
      bounds.push([
        Infinity,
        Infinity,
        Infinity,
        -Infinity,
        -Infinity,
        -Infinity,
      ]);
    }
    triangles[id].push(j / 3);
    const box = bounds[id];
    for (let k = 0; k < 3; k++) {
      const at = 3 * indices[j + k];
      const x = positions[at],
        y = positions[at + 1],
        z = positions[at + 2];
      box[0] = min(box[0], x);
      box[1] = min(box[1], y);
      box[2] = min(box[2], z);
      box[3] = max(box[3], x);
      box[4] = max(box[4], y);
      box[5] = max(box[5], z);
    }
  }
  return triangles.map((list, id) => {
    const box = bounds[id];
    return {
      id,
      triangles: list,
      lo: [box[0], box[1], box[2]],
      hi: [box[3], box[4], box[5]],
    };
  });
}

/** Locate the gallery recipe for one model. Paired attachments and Y-up
 * prints are not supported because their shell order depends on assembly. */
export function galleryModel(
  modelId: string,
): Pick<ILoadedSource, 'recipe' | 'model' | 'tonnage' | 'treatment'> {
  const recipe = readRecipes().find((r) =>
    r.models.some((m) => m.id === modelId),
  );
  const model = recipe?.models.find((m) => m.id === modelId);
  if (!recipe || !model) throw Error('Unknown gallery model ' + modelId);
  if (model.attachment || model.yUp)
    throw Error('Mount preparation needs a single upright print: ' + modelId);
  const pack: IMiniaturePack = gallery;
  const body = pack.bodies.find((b) => b.referenceId === recipe.referenceId);
  if (!body?.models.some((m) => m.id === modelId))
    throw Error('Model is not installed in the gallery: ' + modelId);
  return {
    recipe,
    model,
    tonnage: body.tonnage,
    treatment: modelTreatment(recipe, body.tonnage, model),
  };
}

/** Find the print by SHA-256 in local stores, verify the bytes it read,
 * decode it and enumerate shells. No path from a recipe is followed. */
export function loadSource(
  modelId: string,
  stores: readonly string[],
): ILoadedSource {
  const { recipe, model, tonnage, treatment } = galleryModel(modelId);
  const file = findSourceFiles(stores, [model]).get(model.sha256)!;
  const bytes = readFileSync(file);
  if (hash(bytes) !== model.sha256)
    throw Error('Source changed while reading ' + model.original);
  const { positions, indices } = readStl(bytes);
  return {
    modelId,
    sha256: model.sha256,
    positions,
    indices,
    shells: enumerateShells(positions, indices),
    recipe,
    model,
    tonnage,
    treatment,
  };
}
