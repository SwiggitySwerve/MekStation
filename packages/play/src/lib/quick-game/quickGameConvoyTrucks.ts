/** Apart from `quickGameScenarios.ts`: a unit record needs the Battle Value code. */
import type { IQuickGameInstance, IQuickGameUnit } from '@/types/quickgame';

import { createQuickGameUnitRecord } from '@/lib/battle-session/quickGameBV';

import { quickGameConvoySide } from './quickGameScenarios';

const CONVOY_SIZE = 4;

/**
 * The published unarmed Flatbed Truck (Introductory, wheeled 5/8). Recorded at
 * 0 Battle Value: a truck counts in no balance.
 */
function convoyTrucks(): IQuickGameUnit[] {
  return Array.from({ length: CONVOY_SIZE }, (_, index) => ({
    ...createQuickGameUnitRecord({
      sourceUnitId: 'vehicles:flatbed-truck',
      name: `Convoy Truck ${index + 1}`,
      chassis: 'Flatbed Truck',
      variant: '',
      bv: 0,
      tonnage: 10,
      gunnery: 4,
      piloting: 5,
      maxArmor: {},
      maxStructure: {},
    }),
    instanceId: `convoy-truck-${index + 1}`,
    isConvoy: true,
  }));
}

/** The escorted side with its trucks, added to a force that has none yet. */
export function withConvoyTrucks<T extends IQuickGameInstance>(game: T): T {
  const side = quickGameConvoySide(game.scenarioConfig);
  if (!side) return game;
  const key = side === 'player' ? 'playerForce' : 'opponentForce';
  const force = game[key];
  if (!force) return game;
  return {
    ...game,
    [key]: {
      ...force,
      units: [...force.units, ...convoyTrucks()],
    },
  };
}
