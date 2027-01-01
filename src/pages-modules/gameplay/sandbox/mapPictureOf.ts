/** The picture of a generated map, of the grid the battle builds from it. */
import type { IBattlefield } from '@/types/battlefield/Battlefield';

import {
  type IMapPicture,
  pictureOf,
} from '@/components/gameplay/battlefieldPicture.model';
import { TerrainPreset } from '@/types/encounter';
import { asImportedBoard } from '@/utils/gameplay/battlefield/asBoard';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

export function mapPictureOf({
  hexes,
  recipe,
  works,
}: IBattlefield): IMapPicture {
  const { radius } = recipe;
  return pictureOf(
    createEncounterGrid({
      radius,
      terrain: TerrainPreset.Clear,
      board: asImportedBoard(hexes, radius, 'Generated Map'),
    }),
    previewGround(recipe.site),
    works?.ramparts,
  );
}
