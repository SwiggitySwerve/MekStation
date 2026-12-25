/**
 * The sides of the battle on screen, for parts too deep to be handed the
 * units. Empty outside a provider, which reads as a battle of two.
 */
import React, { createContext, useContext, useMemo } from 'react';

import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { battleSides } from '@/utils/gameplay/battleSides';

const BattleSidesContext = createContext<readonly GameSide[]>([]);

export function BattleSidesProvider({
  units,
  children,
}: {
  readonly units: readonly { readonly side?: GameSide }[];
  readonly children: React.ReactNode;
}): React.ReactElement {
  const sides = useMemo(() => battleSides(units), [units]);
  return (
    <BattleSidesContext.Provider value={sides}>
      {children}
    </BattleSidesContext.Provider>
  );
}

export function useBattleSides(): readonly GameSide[] {
  return useContext(BattleSidesContext);
}
