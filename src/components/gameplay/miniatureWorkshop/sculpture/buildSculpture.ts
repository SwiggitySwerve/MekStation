import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureLoadout } from '../loadout/types';

/** Select the exterior by exact recipe ID. Only mounts supplied by the
 * caller may appear on a selected model or a battle piece.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { buildWorkshopModel } from '../buildModel';
import { modelConfiguration } from '../catalog';
import {
  buildEquippedModel,
  type IEquippedPart,
} from '../loadout/equippedModel';
import { STUDY, type IMiniatureRecipe } from '../recipe';
import { tagSections } from '../sectionTags';
import { buildAtlas } from './atlas/atlas';

export function buildSculpture(
  recipe: IMiniatureRecipe,
  loadout?: IMiniatureLoadout,
): readonly IEquippedPart[] {
  if (recipe.referenceId === STUDY.atlas) {
    return tagSections(
      STUDY.atlas,
      buildAtlas(loadout ?? { equipment: [], detail: 1 }),
    );
  }
  if (loadout) return buildEquippedModel(recipe, loadout);
  const parts = buildWorkshopModel(recipe);
  return modelConfiguration(recipe.stance) === MechConfiguration.BIPED
    ? tagSections(recipe.referenceId, parts)
    : parts;
}
