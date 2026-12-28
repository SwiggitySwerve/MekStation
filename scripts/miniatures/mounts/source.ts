/**
 * Read one hash-pinned gallery print and enumerate its connected shells.
 * Shell ordinals are only meaningful for these exact bytes and this reader:
 * zero-based, in the order of each shell's first triangle.
 */
import { readFileSync } from 'node:fs';

import type { IMiniaturePack } from '@/components/gameplay/miniatureAssets/pack';

import type { IModelTreatment } from '../convert';

import gallery from '../../../public/miniatures/manifest.json';
import { hash } from '../digest';
import { modelTreatment, readRecipes, type IRecipe } from '../recipes';
import { findSourceFiles } from '../sourceFiles';
import { enumerateShells, type ISourceShell } from '../sourceShells';
import { readStl } from '../stl';

export { enumerateShells, type ISourceShell } from '../sourceShells';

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
