/**
 * Where a tunnel lets the player's units out: the exits open to a choice, each
 * with the round it takes until, and the exit of every unit below.
 */
import React from 'react';

import type { GameSide, IGameSession } from '@/types/gameplay';

import { MAP_TUNNEL_PAINT } from '@/constants/mapOverlays';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { isPicked, useTunnelChoiceIn } from '../tunnelChoice';
import { MapHexTab } from './MapHexTab';

/** A chosen exit is filled with the light colour of the mark. */
const PICKED_PAINT = {
  fill: MAP_TUNNEL_PAINT.edge,
  edge: MAP_TUNNEL_PAINT.fill,
} as const;

/** Clear of the mark of the entrance, which hangs in the same hex. */
const ABOVE_THE_ARCH = -0.25;

export function TunnelExitLayer({
  session: {
    id,
    units,
    currentState: { below },
  },
  playerSide,
}: {
  readonly session: IGameSession;
  /** Null for a watcher, who commands nobody below. */
  readonly playerSide: GameSide | null;
}): React.ReactElement | null {
  const choice = useTunnelChoiceIn(id);
  const waiting = Object.values(below ?? {}).flatMap(({ unit, comesUp }) =>
    unit.side === playerSide && comesUp ? [{ unit, ...comesUp }] : [],
  );
  if (!choice && waiting.length === 0) return null;
  return (
    <g data-testid="tunnel-exit-layer" pointerEvents="none">
      {waiting.map(({ unit, exit, due }) => {
        const name = units.find((each) => each.id === unit.id)?.name ?? unit.id;
        return (
          <MapHexTab
            key={unit.id}
            hex={exit}
            icon="tunnel-out"
            paint={MAP_TUNNEL_PAINT}
            rise={ABOVE_THE_ARCH}
            text={`R${due}`}
            label={`${name} comes up at hex ${exit.q}, ${exit.r} at the end of round ${due}`}
            mapKey="tunnel-exit"
            testId={`tunnel-exit-of-${unit.id}`}
          />
        );
      })}
      {choice?.exits.map(
        (each) =>
          !each.refusal && (
            <MapHexTab
              key={coordToKey(each.hex)}
              hex={each.hex}
              icon="tunnel-out"
              paint={isPicked(choice, each) ? PICKED_PAINT : MAP_TUNNEL_PAINT}
              rise={ABOVE_THE_ARCH}
              text={`R${each.due}`}
              label={`Entrance ${each.number}, up at the end of round ${each.due}`}
              mapKey="tunnel-exit"
              testId={`tunnel-exit-hex-${each.number}`}
            />
          ),
      )}
    </g>
  );
}
