/** The units in tunnels and when they come up, in the list of arrivals. */
import React from 'react';

import type { GameSide, IGameSession } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';

import { BattleRow } from './compactBattle/BattleWindow';

export function UnitsBelow({
  session: {
    units,
    currentState: { below },
  },
  side,
}: {
  readonly session: IGameSession;
  /** Whose units to name: nobody else knows the round. Absent: everybody's. */
  readonly side: GameSide | undefined;
}): React.ReactElement | null {
  if (!below) return null;
  return (
    <>
      {units.map(({ id, name, side: own }) => {
        const held = below[id];
        return held && (side === undefined || own === side) ? (
          <BattleRow key={id} data-testid={`unit-below-${id}`}>
            <AppIcon name="tunnel-in" size="inline" label="In a Tunnel" />
            <span>{name}</span>Up at the End of Round {held.due}
          </BattleRow>
        ) : null;
      })}
    </>
  );
}
