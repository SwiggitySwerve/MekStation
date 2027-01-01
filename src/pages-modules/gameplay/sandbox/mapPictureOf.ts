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
import { TerrainPreset } from '@/types/encounter';
import { asImportedBoard } from '@/utils/gameplay/battlefield/asBoard';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

const gridOf = ({ hexes, recipe: { radius } }: IBattlefield) =>
  createEncounterGrid({
    radius,
    terrain: TerrainPreset.Clear,
    board: asImportedBoard(hexes, radius, 'Generated Map'),
  });

export function mapPictureOf(battlefield: IBattlefield): IMapPicture {
  return pictureOf(gridOf(battlefield), previewGround(battlefield.recipe.site));
}

export const startZonesOf = (battlefield: IBattlefield) =>
  sandboxStartZones(gridOf(battlefield));
