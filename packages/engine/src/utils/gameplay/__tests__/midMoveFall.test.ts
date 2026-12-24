/**
 * A movement check is rolled where the unit meets it. A failed one drops the
 * unit there and ends the move (MegaMek 48fcb2f64 MovePathHandler.java:4145,
 * TWGameManager.java:9312-9400).
 */
import { describe, expect, it } from '@jest/globals';

import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import {
  AXIAL_DIRECTION_DELTAS,
  GameEventType,
  GameSide,
  MovementType,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { movementAsMade } from '@/utils/gameplay/movement/movementAsMade';

const WATER = JSON.stringify([{ type: TerrainType.Water, level: 1 }]);
const RUBBLE = JSON.stringify([{ type: TerrainType.Rubble, level: 1 }]);

function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    unitType: 'BattleMech',
    tonnage: 50,
  } as IGameUnit;
}

/** Walk three hexes straight ahead; `dice` are drawn first, then fours. */
function walk(
  terrain: Readonly<Record<number, string>>,
  dice: readonly number[],
  backwardHexes?: readonly number[],
): { session: IGameSession; route: readonly IHexCoordinate[] } {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [makeUnit('m1', GameSide.Player), makeUnit('opp', GameSide.Opponent)],
  );
  session = advancePhase(startGame(session, GameSide.Player));
  const { position, facing } = session.currentState.units.m1;
  const delta = AXIAL_DIRECTION_DELTAS[facing];
  const route = [0, 1, 2, 3].map((i) => ({
    q: position.q + delta.q * i,
    r: position.r + delta.r * i,
  }));
  const hexes = new Map<string, IHex>();
  for (let q = -12; q <= 12; q++) {
    for (let r = -12; r <= 12; r++) {
      const at = route.findIndex((hex) => hex.q === q && hex.r === r);
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain: terrain[at] ?? TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  const grid: IHexGrid = { config: { radius: 12 }, hexes };
  session = declareMovement(
    session,
    'm1',
    route[0],
    route[3],
    facing,
    MovementType.Walk,
    3,
    1,
    route,
    { hexesMoved: 3, backwardHexes },
  );
  const queue = [...dice];
  return {
    session: appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'm1',
      fromFacing: facing,
      capability: { walkMP: 6, runMP: 9, jumpMP: 0 },
      d6Roller: () => queue.shift() ?? 4,
    }),
    route,
  };
}

const typesAfterDeclaration = (session: IGameSession): GameEventType[] => {
  const from = session.events.findIndex(
    (event) => event.type === GameEventType.MovementDeclared,
  );
  return session.events.slice(from + 1).map((event) => event.type);
};

const checkedReasons = (session: IGameSession): string[] =>
  session.events
    .filter((event) => event.type === GameEventType.PSRTriggered)
    .map((event) => String((event.payload as IPSRTriggeredPayload).reasonCode));

describe('a movement check rolled where the unit meets it', () => {
  it('drops the unit in the water it failed in and leaves the rest of the move undone', () => {
    const { session, route } = walk({ 1: WATER, 2: RUBBLE }, [1, 1]);
    const unit = session.currentState.units.m1;

    expect(typesAfterDeclaration(session).slice(0, 4)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.MovementInterrupted,
      GameEventType.UnitFell,
    ]);
    expect(checkedReasons(session)).toHaveLength(1);
    expect(coordToKey(unit.position)).toBe(coordToKey(route[1]));
    expect(unit.hexesMovedThisTurn).toBe(1);
    expect(unit.prone).toBe(true);
    expect(unit.pendingPSRs ?? []).toEqual([]);
    const replayed = deriveState(session.id, session.events).units.m1;
    expect(replayed).toEqual(unit);
    // Screens draw the route only as far as the unit got.
    const declared = session.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    )!;
    expect(movementAsMade(session.events, declared)).toMatchObject({
      to: route[1],
      path: route.slice(0, 2),
      hexesMoved: 1,
    });
  });

  // A fogged hosted screen gets a sealed order only at its lock, after the fall.
  it('stays down on a screen told of the order after the fall', () => {
    const { session, route } = walk({ 1: WATER }, [1, 1]);
    const sealed = (type: GameEventType): boolean =>
      type === GameEventType.MovementDeclared ||
      type === GameEventType.MovementInterrupted;
    const late = [
      ...session.events.filter((event) => !sealed(event.type)),
      ...session.events.filter((event) => sealed(event.type)),
    ].map((event, sequence) => ({ ...event, sequence }));
    const unit = deriveState(session.id, late).units.m1;

    expect(unit.prone).toBe(true);
    expect(coordToKey(unit.position)).toBe(coordToKey(route[1]));
  });

  it('counts the hexes since the last change of gear in a mixed move', () => {
    const { session, route } = walk({ 2: WATER }, [1, 1], [2, 3]);
    const unit = session.currentState.units.m1;

    expect(coordToKey(unit.position)).toBe(coordToKey(route[2]));
    expect(unit.hexesMovedThisTurn).toBe(1);
  });

  it('goes on after a passed check and stops at the later one it fails', () => {
    const { session, route } = walk({ 1: WATER, 2: RUBBLE }, [6, 6, 1, 1]);
    const unit = session.currentState.units.m1;

    expect(checkedReasons(session)).toHaveLength(2);
    expect(coordToKey(unit.position)).toBe(coordToKey(route[2]));
    expect(unit.hexesMovedThisTurn).toBe(2);
    expect(unit.prone).toBe(true);
  });

  it('ends where it was ordered when every check passes, with nothing left to roll', () => {
    const { session, route } = walk({ 1: WATER, 2: RUBBLE }, [6, 6, 6, 6]);
    const unit = session.currentState.units.m1;

    expect(typesAfterDeclaration(session)).not.toContain(
      GameEventType.MovementInterrupted,
    );
    expect(coordToKey(unit.position)).toBe(coordToKey(route[3]));
    expect(unit.prone).toBeFalsy();
    expect(unit.pendingPSRs ?? []).toEqual([]);
  });
});
