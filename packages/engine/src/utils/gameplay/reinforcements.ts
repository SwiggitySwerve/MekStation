/**
 * Brings reinforcements onto the board (`gameState/reinforcementState.ts` holds
 * them until then). MegaMek 48fcb2f64 gives a unit its `deployRound` and deploys
 * it between initiative and movement (`TWPhaseEndManager.java:127-137`); there
 * the player picks the hex, here the rule below does.
 */
import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { IUnitArrivedPayload } from '@/types/gameplay/GameSessionStatusEvents';

import { Facing, GameEventType, GamePhase, GameSide } from '@/types/gameplay';

import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { coordToKey } from './hexMath';
import { clearHexNearest } from './objectives/clearHex';

/**
 * Brings in every unit whose turn has come, on the clear hexes nearest the
 * middle of its own side's board edge. A unit without a free hex waits for the
 * next turn.
 */
export function bringReinforcements(
  session: IGameSession,
  grid: IHexGrid | undefined,
): IGameSession {
  const { reinforcements, turn } = session.currentState;
  if (!reinforcements || !grid) return session;
  let next = session;
  for (const [unitId, { turn: arrives, unit }] of Object.entries(
    reinforcements,
  )) {
    if (arrives > turn) continue;
    const own = unit.side === GameSide.Player;
    const { radius } = grid.config;
    const position = clearHexNearest(
      grid,
      own
        ? { q: -Math.floor(radius / 2), r: radius }
        : { q: Math.floor(radius / 2), r: -radius },
      new Set(
        Object.values(next.currentState.units).map((other) =>
          coordToKey(other.position),
        ),
      ),
    );
    if (!position) continue;
    const payload: IUnitArrivedPayload = {
      unitId,
      position,
      facing: own ? Facing.North : Facing.South,
      turn,
    };
    next = appendEvent(next, {
      ...createEventBase(
        next.id,
        next.events.length,
        GameEventType.UnitArrived,
        turn,
        GamePhase.Initiative,
        unitId,
      ),
      payload,
    });
  }
  return next;
}
