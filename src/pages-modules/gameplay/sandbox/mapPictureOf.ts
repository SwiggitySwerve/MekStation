/** The picture of a generated map, of the grid the battle builds from it. */
import type { IBattlefield } from '@/types/battlefield/Battlefield';

import {
  type IMapPicture,
  pictureOf,
} from '@/components/gameplay/battlefieldPicture.model';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { createGridWithTerrain } from '@/utils/gameplay/sessionTerrain';

export const mapPictureOf = ({ hexes, recipe }: IBattlefield): IMapPicture =>
  pictureOf(
    createGridWithTerrain(sizeOf(recipe), hexes),
    previewGround(recipe.site),
  );
