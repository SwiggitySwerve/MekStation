import { createDemoSession } from '@/__fixtures__/gameplay';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IHexCoordinate,
} from '@/types/gameplay';
import {
  redactEventsForViewer,
  type IFogEventViewer,
} from '@/utils/gameplay/fogEventProjection';
import {
  createHeatGeneratedEvent,
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';

const ENEMY = 'unit-opponent-1';
const GAME_ID = 'fog-projection-game';
const VIEWER: IFogEventViewer = {
  gameId: GAME_ID,
  viewerPlayerId: GameSide.Player,
  sideOwners: null,
  grid: null,
};

/**
 * The enemy deploys at r=-5 (10 hexes from the player, in sensor range),
 * walks out to r=-8, runs hot out of sight, then walks back to r=-5.
 */
function buildEvents(): readonly IGameEvent[] {
  const demo = createDemoSession();
  const started = startGame(
    createGameSession({ ...demo.config, fogOfWar: true }, demo.units, {
      id: GAME_ID,
    }),
    GameSide.Player,
  );
  let sequence = started.events.length;
  const move = (from: IHexCoordinate, to: IHexCoordinate): IGameEvent[] => [
    createMovementDeclaredEvent({
      gameId: GAME_ID,
      sequence: sequence++,
      turn: 1,
      unitId: ENEMY,
      from,
      to,
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      heatGenerated: 1,
    }),
    createMovementLockedEvent(GAME_ID, sequence++, 1, ENEMY),
  ];
  return [
    ...started.events,
    ...move({ q: -2, r: -5 }, { q: -2, r: -8 }),
    createHeatGeneratedEvent({
      gameId: GAME_ID,
      sequence: sequence++,
      turn: 1,
      phase: GamePhase.Heat,
      unitId: ENEMY,
      amount: 7,
      source: 'weapons',
      newTotal: 17,
    }),
    ...move({ q: -2, r: -8 }, { q: -2, r: -5 }),
  ];
}

const ids = (events: readonly IGameEvent[]): string[] =>
  events.map((event) => event.id);

describe('redactEventsForViewer', () => {
  it('judges each event by visibility when it happened, not now', () => {
    const events = buildEvents();
    const { delivered } = redactEventsForViewer(events, VIEWER, null);
    const types = delivered.map((event) => event.type);

    // Back in sight now, but the heat and the move away stay hidden.
    expect(types).not.toContain(GameEventType.HeatGenerated);
    expect(types).not.toContain(GameEventType.MovementDeclared);
    // Only the lock that brought it back into view is delivered.
    expect(
      delivered.filter((e) => e.type === GameEventType.MovementLocked),
    ).toEqual([events[events.length - 1]]);
  });

  it('resumes from a checkpoint with the same result as a full fold', () => {
    const events = buildEvents();
    const full = redactEventsForViewer(events, VIEWER, null);
    const partial = redactEventsForViewer(events.slice(0, 4), VIEWER, null);
    const resumed = redactEventsForViewer(events, VIEWER, partial);

    expect(ids(resumed.delivered)).toEqual(ids(full.delivered));
    expect(resumed.count).toBe(events.length);
  });

  it('refolds when the log was shortened or replaced', () => {
    const events = buildEvents();
    const full = redactEventsForViewer(events, VIEWER, null);
    const undone = events.slice(0, 5);

    expect(ids(redactEventsForViewer(undone, VIEWER, full).delivered)).toEqual(
      ids(redactEventsForViewer(undone, VIEWER, null).delivered),
    );
  });

  it('never changes the stored events', () => {
    const events = buildEvents();
    const snapshot = JSON.stringify(events);
    redactEventsForViewer(events, VIEWER, null);

    expect(JSON.stringify(events)).toBe(snapshot);
  });
});
