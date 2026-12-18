/**
 * The map reads only geometry that the viewer is allowed to see. Standalone
 * boards and seats without a disclosed model use their procedural pieces.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { createContext, useContext } from 'react';

import type { IBattleMiniature } from './types';

type BattleModels = ReadonlyMap<string, IBattleMiniature>;

export const BattleMiniatureContext = createContext<BattleModels>(new Map());

export function useBattleMiniatures(): BattleModels {
  return useContext(BattleMiniatureContext);
}
