import type { IAdaptedUnit } from '@/engine/types';
import type { IQuickGameUnit } from '@/types/quickgame/QuickGameInterfaces';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { GameSide } from '@/types/gameplay';
import { loadTogether } from '@/utils/loadTogether';

/**
 * Raised when a selected roster unit cannot be loaded for combat. Launching
 * with the remaining units would build a game whose roster no longer matches
 * the adapted combatants, so every launch mode rejects the whole load and
 * leaves the setup intact for a retry.
 */
export class QuickGameUnitLoadError extends Error {
  constructor(
    readonly side: GameSide,
    readonly unitNames: readonly string[],
  ) {
    const count = unitNames.length;
    const isPlayer = side === GameSide.Player;
    // Generated enemy units cannot be edited in setup; regenerating the
    // scenario is the only way the player can replace them.
    const advice = isPlayer
      ? `Remove or replace ${count === 1 ? 'it' : 'them'}, then try again.`
      : 'Generate the scenario again to draw a different enemy force, then try again.';
    super(
      `Couldn't load ${count} ${count === 1 ? 'unit' : 'units'} from ` +
        `${isPlayer ? 'your force' : 'the opposing force'}: ` +
        `${unitNames.join(', ')}. ${advice}`,
    );
    this.name = 'QuickGameUnitLoadError';
  }
}

export async function adaptUnits(
  units: readonly IQuickGameUnit[],
  side: GameSide,
): Promise<IAdaptedUnit[]> {
  const results = await loadTogether(units, (unit) =>
    adaptUnit(unit.sourceUnitId, {
      side,
      gunnery: unit.gunnery,
      piloting: unit.piloting,
    }),
  );
  const adapted: IAdaptedUnit[] = [];
  const missing: string[] = [];
  for (const [index, unit] of units.entries()) {
    const result = results[index];
    if (!result) {
      missing.push(unit.name);
      continue;
    }
    // Catalog identity stays in sourceUnitId/unitRef; combat identity must
    // remain per roster instance because RAT generation permits duplicates.
    adapted.push({
      ...result,
      id: unit.instanceId,
    });
  }
  if (missing.length > 0) throw new QuickGameUnitLoadError(side, missing);
  return adapted;
}
