import type { TerrainPreset } from '@/types/encounter';

import { titleWords } from '@/utils/formatting/titleWords';

/** A match's terrain among its settings; nothing for open ground. */
export const terrainSummary = (
  terrain: TerrainPreset | undefined,
): string | undefined => terrain && `${titleWords(terrain)} Terrain`;
