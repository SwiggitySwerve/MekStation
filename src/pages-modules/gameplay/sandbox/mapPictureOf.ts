/** The picture of a generated map, of the grid the battle builds from it. */
import type { IBattlefield } from '@/types/battlefield/Battlefield';

import {
  type IMapPicture,
  pictureOf,
} from '@/components/gameplay/battlefieldPicture.model';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { layHexTerrain } from '@/utils/gameplay/sessionTerrain';

export const mapPictureOf = ({ hexes, recipe }: IBattlefield): IMapPicture =>
  pictureOf(layHexTerrain(createHexGrid(sizeOf(recipe)), hexes));
