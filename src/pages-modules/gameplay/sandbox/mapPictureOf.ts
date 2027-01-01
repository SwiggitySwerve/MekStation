/**
 * The picture of a generated map, of the grid the battle builds from it, and
 * where the sides start on it.
 */
import type { IBattlefield } from '@/types/battlefield/Battlefield';

import {
  type IMapPicture,
  pictureOf,
} from '@/components/gameplay/battlefieldPicture.model';
import { sandboxStartZones } from '@/components/gameplay/battlefieldPicture.starts';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { createGridWithTerrain } from '@/utils/gameplay/sessionTerrain';

const gridOf = ({ hexes, recipe }: IBattlefield) =>
  createGridWithTerrain(sizeOf(recipe), hexes);

export function mapPictureOf(battlefield: IBattlefield): IMapPicture {
  return pictureOf(
    gridOf(battlefield),
    previewGround(battlefield.recipe.site),
    battlefield.works?.ramparts,
  );
}

export const startZonesOf = (battlefield: IBattlefield) =>
  sandboxStartZones(gridOf(battlefield));
