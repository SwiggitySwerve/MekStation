import type { IMiniatureLoadout } from '../loadout/types';

/** Select the exterior by exact recipe ID. Only mounts supplied by the
 * caller may appear on a selected model or a battle piece.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { buildWorkshopModel } from '../buildModel';
import {
  buildEquippedModel,
  type IEquippedPart,
} from '../loadout/equippedModel';
import { STUDY, type IMiniatureRecipe } from '../recipe';
import { buildAtlas } from './atlas/atlas';

export function buildSculpture(
  recipe: IMiniatureRecipe,
  loadout?: IMiniatureLoadout,
): readonly IEquippedPart[] {
  if (recipe.referenceId === STUDY.atlas)
    return buildAtlas(loadout ?? { equipment: [], detail: 1 });
  return loadout
    ? buildEquippedModel(recipe, loadout)
    : buildWorkshopModel(recipe);
}
