/**
 * The sides of the battle on screen, for parts too deep to be handed the
 * units. Empty outside a provider, which reads as a battle of two.
 */
import React, { createContext, useContext, useMemo } from 'react';

import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { battleSides } from '@/utils/gameplay/battleSides';

import { type ISideLook, sideLook } from './sideLook';

export const BattleViewer = createContext<GameSide | null>(null);

export function useBattleViewer(override?: GameSide | null): GameSide | null {
  const viewer = useContext(BattleViewer);
  return override === undefined ? viewer : override;
}

export function useSideLook(side: GameSide): ISideLook {
  return sideLook(side, useBattleViewer());
}

const BattleSidesContext = createContext<readonly GameSide[]>([]);

export function BattleSidesProvider({
  units,
  viewer,
  children,
}: {
  readonly viewer?: GameSide | null;
  readonly units: readonly { readonly side?: GameSide }[];
  readonly children: React.ReactNode;
}): React.ReactElement {
  const resolved = useBattleViewer(viewer);
  const sides = useMemo(() => battleSides(units), [units]);
  return (
    <BattleSidesContext.Provider value={sides}>
      <BattleViewer.Provider value={resolved}>{children}</BattleViewer.Provider>
    </BattleSidesContext.Provider>
  );
}

export function useBattleSides(): readonly GameSide[] {
  return useContext(BattleSidesContext);
}
