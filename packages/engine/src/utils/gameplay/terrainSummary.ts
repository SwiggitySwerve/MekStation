import type { IImportedBoard, TerrainPreset } from '@/types/encounter';

import { titleWords } from '@/utils/formatting/titleWords';

/** A loaded board in words. */
export const boardWords = ({ name }: Pick<IImportedBoard, 'name'>): string =>
  `MegaMek Board ${name}`;

/** A match's map among its settings; nothing for open ground. */
export const terrainSummary = ({
  terrain,
  board,
}: {
  readonly terrain?: TerrainPreset;
  readonly board?: Pick<IImportedBoard, 'name'> | null;
}): string | undefined => {
  if (board) return boardWords(board);
  return terrain && `${titleWords(terrain)} Terrain`;
};
