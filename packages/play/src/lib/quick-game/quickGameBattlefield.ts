/**
 * The generated map of a Quick Game. It loads the map generator, so a screen
 * fetches this file only once `Generated Map` is chosen.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type { Landform } from '@/types/battlefield/SiteProfile';
import type { IQuickGameScenarioConfig } from '@/types/quickgame';
import type { IScenarioBattlefield } from '@/types/scenario/ScenarioGeneration';

import { getMapPresetsByBiome } from '@/constants/scenario/mapPresets';
import { BiomeType } from '@/types/scenario';
import { asImportedBoard } from '@/utils/gameplay/battlefield/asBoard';
import { siteOptions, siteProfile } from '@/utils/gameplay/battlefield/climate';
import { startRowsOf } from '@/utils/gameplay/battlefield/crossing';
import {
  battlefieldOf,
  GENERATOR_VERSION,
} from '@/utils/gameplay/battlefield/generate';
import {
  generatedMapName,
  hashHexes,
} from '@/utils/gameplay/battlefield/origin';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';
import { logger } from '@/utils/logger';

import { quickGameConvoySide } from './quickGameScenarios';

/** The smallest size a map is made in that is not below the scenario's. */
export function quickGameMapRadius(radius: number): BattlefieldRadius {
  return SUPPORTED_MAP_RADII.find((size) => size >= radius) ?? 17;
}

/**
 * The landforms the setup offers: those that can be made at the size of a
 * plains scenario, the one a generated map's scenario is drawn with.
 */
export function quickGameLandforms(): readonly Landform[] {
  const radius = quickGameMapRadius(
    Math.max(
      ...getMapPresetsByBiome(BiomeType.Plains).map((preset) => preset.radius),
    ),
  );
  return siteOptions({ climate: 'temperate' }, radius)
    .landform.filter((option) => !option.reason)
    .map((option) => option.value);
}

/**
 * Map number `seed` for this setup, made for the battle the player fights: the
 * rows hidden information moves the sides to, and the convoy's road. Undefined
 * when it cannot be made.
 */
export function quickGameBattlefield(
  config: IQuickGameScenarioConfig,
  presetRadius: number,
  seed: number,
): IScenarioBattlefield | undefined {
  const radius = quickGameMapRadius(presetRadius);
  const landform = config.battlefield?.landform;
  try {
    const recipe = {
      site: siteProfile(
        undefined,
        seed,
        { climate: 'temperate', ...(landform && { landform }) },
        radius,
      ),
      seed,
      radius,
      generatorVersion: GENERATOR_VERSION,
    };
    const made = battlefieldOf(recipe, {
      rows: startRowsOf(
        radius,
        soloHiddenOpening(config.hiddenInformation, radius)?.deployRow,
      ),
      convoy: quickGameConvoySide(config),
    });
    if (!made.ok) return undefined;
    const board = asImportedBoard(
      made.battlefield.hexes,
      radius,
      generatedMapName(seed),
    );
    return { board, origin: { recipe, hexesHash: hashHexes(board) } };
  } catch (error) {
    logger.error('Map could not be generated:', error);
    return undefined;
  }
}
