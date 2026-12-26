/**
 * Brings reinforcements onto the board (`gameState/reinforcementState.ts` holds
 * them until then). MegaMek 48fcb2f64 gives a unit its `deployRound` and deploys
 * it between initiative and movement (`TWPhaseEndManager.java:127-137`). The
 * player may have chosen the hex before (`arrivalHex`); else the rule below does.
 */
import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { IUnitArrivedPayload } from '@/types/gameplay/GameSessionStatusEvents';

import { Facing, GameEventType, GamePhase } from '@/types/gameplay';

import { arrivesFromSouth, chosenHexGone, chosenHexIfFree } from './arrivalHex';
import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { coordToKey } from './hexMath';
import { clearHexNearest } from './objectives/clearHex';

/**
 * Brings in every unit whose turn has come, in the hex chosen for it or else on
 * the clear hexes nearest the middle of its own side's board edge. A unit
 * without a free hex waits for the next turn.
 */
export function bringReinforcements(
  session: IGameSession,
  grid: IHexGrid | undefined,
): IGameSession {
  const { reinforcements, turn } = session.currentState;
  if (!reinforcements || !grid) return session;
  let next = session;
  // Those with a chosen hex first, so that the rule gives it to nobody else.
  const due = Object.entries(reinforcements)
    // Who rides in a vehicle comes with it.
    .filter(([, held]) => held.turn <= turn && !held.aboard)
    .sort(([, a], [, b]) => Number(!a.hex) - Number(!b.hex));
  for (const [unitId, { unit, hex }] of due) {
    const own = arrivesFromSouth(unit.side);
    const { radius } = grid.config;
    const taken = new Set(
      Object.values(next.currentState.units).map((other) =>
        coordToKey(other.position),
      ),
    );
    const chosen = chosenHexIfFree(next, grid, unitId);
    const position =
      chosen ??
      clearHexNearest(
        grid,
        own
          ? { q: -Math.floor(radius / 2), r: radius }
          : { q: Math.floor(radius / 2), r: -radius },
        taken,
      );
    if (!position) continue;
    if (hex && !chosen) next = chosenHexGone(next, unitId);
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
