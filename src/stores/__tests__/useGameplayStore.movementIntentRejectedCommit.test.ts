/**
 * A Lock-In the engine rejects must not look like a commit. Fog can hide an
 * enemy on a hex the composer offers, so the engine answers the declaration
 * with `MovementInvalid` and no `MovementDeclared`. The player keeps the
 * composed draft (unlocked), nothing stays staged in `plannedMovement`, the
 * unit stays selected, and the authoritative rejection event stays in the
 * session. An accepted Lock-In still clears the draft and the selection, and
 * an earlier `MovementDeclared` in the log never counts as this commit's.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { InteractiveSession } from '@/engine/GameEngine';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { InteractivePhase } from '@/stores/useGameplayStore.helpers';
import {
  appendWaypointReducer,
  lockInReducer,
} from '@/stores/useGameplayStore.movementIntent';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementIntentState,
} from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

// Deployment places the Player unit at (-2, 5) facing North and the
// Opponent at (-2, -5): ten hexes apart, inside the default sensor range.
const OWN_HEX = { q: -2, r: 5 };
const FOGGED_HEX = { q: -2, r: -5 };
const OPEN_HEX = { q: -2, r: 2 };
// A level-3 hill on the straight line between them blocks line of sight, so
// fog hides the enemy; the composed route walks around the hill.
const HILL_HEX = { q: -2, r: 0 };
const GRID = withElevation(createHexGrid({ radius: 8 }), HILL_HEX, 3);
const MOVEMENT = new Map([['own', { walkMP: 20, runMP: 30, jumpMP: 0 }]]);
const ROUTE_AROUND_HILL_TO_FOGGED_HEX: readonly IHexCoordinate[] = [
  { q: -2, r: 4 },
  { q: -2, r: 3 },
  { q: -2, r: 2 },
  { q: -2, r: 1 },
  { q: -1, r: 0 },
  { q: -1, r: -1 },
  { q: -2, r: -1 },
  { q: -2, r: -2 },
  { q: -2, r: -3 },
  { q: -2, r: -4 },
  FOGGED_HEX,
];

function withElevation(
  grid: IHexGrid,
  coord: IHexCoordinate,
  elevation: number,
): IHexGrid {
  const key = coordToKey(coord);
  const existing = grid.hexes.get(key);
  if (!existing) throw new Error(`Hex at ${key} does not exist in grid`);
  const hexes = new Map(grid.hexes);
  hexes.set(key, { ...existing, elevation });
  return { ...grid, hexes };
}

function unit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
  };
}

/** Movement phase under fog: the enemy sits behind the hill. */
function foggedEncounter(): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
      fogOfWar: true,
    },
    [unit('own', GameSide.Player), unit('fogged', GameSide.Opponent)],
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  return advancePhase(session);
}

/**
 * Thin interactive session over the engine's real movement action, so the
 * declaration is validated against every occupant, fogged or not.
 */
function engineBackedSession(initial: IGameSession): InteractiveSession {
  let current = initial;
  return {
    applyMovement: (
      unitId: string,
      to: IHexCoordinate,
      facing: Facing,
      movementType: MovementType,
      path?: readonly IHexCoordinate[],
    ) => {
      current = applyInteractiveSessionMovement({
        session: current,
        grid: GRID,
        movementByUnit: MOVEMENT,
        unitId,
        to,
        facing,
        movementType,
        path,
      });
    },
    getSession: () => current,
    getState: () => current.currentState,
    getGrid: () => GRID,
    getAvailableActions: () => ({ validMoves: [], validTargets: [] }),
  } as unknown as InteractiveSession;
}

/** A straight composed walk from OWN_HEX along `path`, locked in. */
function composedWalk(path: readonly IHexCoordinate[]): IMovementIntentState {
  const to = path[path.length - 1];
  return lockInReducer(
    appendWaypointReducer(
      { items: [], lockedMode: null },
      {
        from: { hex: OWN_HEX, facingChange: 0 },
        to: { hex: to, facingChange: 0 },
        path,
        mpCost: path.length,
      },
      Facing.North,
    ),
    MovementType.Walk,
  );
}

function arrange(session: IGameSession, intent: IMovementIntentState): void {
  const interactiveSession = engineBackedSession(session);
  useGameplayStore.setState({
    session,
    interactiveSession,
    interactivePhase: InteractivePhase.SelectMovement,
    ui: { ...useGameplayStore.getState().ui, selectedUnitId: 'own' },
  });
  // After the context boundary has run, so the draft is not cleared.
  useGameplayStore.setState({ movementIntent: intent });
}

function eventTypesAfter(start: number): GameEventType[] {
  const session = useGameplayStore.getState().session;
  return (session?.events ?? []).slice(start).map((event) => event.type);
}

describe('commitComposedMovement when the engine rejects the Lock-In', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
  });

  afterEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
  });

  it('keeps the draft unlocked, drops the staged move and keeps the unit selected when a fogged enemy holds the destination', () => {
    const session = foggedEncounter();
    // Precondition: the viewer cannot see the occupant that blocks the route.
    expect(
      isUnitHiddenFromViewer(
        buildViewerVisibility(session, GRID, GameSide.Player),
        'fogged',
      ),
    ).toBe(true);
    expect(session.currentState.units.own.position).toEqual(OWN_HEX);
    expect(session.currentState.units.fogged.position).toEqual(FOGGED_HEX);
    const intent = composedWalk(ROUTE_AROUND_HILL_TO_FOGGED_HEX);
    const before = session.events.length;
    arrange(session, intent);

    useGameplayStore
      .getState()
      .commitComposedMovement(intent, MovementType.Walk);

    const state = useGameplayStore.getState();
    expect(eventTypesAfter(before)).toEqual([GameEventType.MovementInvalid]);
    expect(state.session?.events.length).toBe(before + 1);
    expect(state.movementIntent).toEqual({
      items: intent.items,
      lockedMode: null,
    });
    expect(state.plannedMovement).toBeNull();
    expect(state.ui.selectedUnitId).toBe('own');
    expect(state.interactivePhase).toBe(InteractivePhase.SelectMovement);
    expect(state.session?.currentState.units.own.position).toEqual(OWN_HEX);
    expect(useAnimationQueue.getState().queue).toHaveLength(0);
  });

  it('does not treat an earlier MovementDeclared for the unit as this commit', () => {
    // A prior accepted declaration for the same unit sits in the log; only
    // events appended by this commit decide acceptance.
    let session = foggedEncounter();
    session = applyInteractiveSessionMovement({
      session,
      grid: GRID,
      movementByUnit: MOVEMENT,
      unitId: 'own',
      to: { q: -2, r: 4 },
      facing: Facing.North,
      movementType: MovementType.Walk,
    });
    expect(
      session.events.some(
        (event) => event.type === GameEventType.MovementDeclared,
      ),
    ).toBe(true);
    // The unit is locked now, so a second declaration is rejected.
    const intent = composedWalk([{ q: -2, r: 3 }]);
    const before = session.events.length;
    arrange(session, intent);

    useGameplayStore
      .getState()
      .commitComposedMovement(intent, MovementType.Walk);

    const state = useGameplayStore.getState();
    expect(eventTypesAfter(before)).not.toContain(
      GameEventType.MovementDeclared,
    );
    expect(state.movementIntent).toEqual({
      items: intent.items,
      lockedMode: null,
    });
    expect(state.plannedMovement).toBeNull();
    expect(state.ui.selectedUnitId).toBe('own');
  });

  it('clears the draft, staged move and selection when the engine accepts the Lock-In', () => {
    const session = foggedEncounter();
    const intent = composedWalk([{ q: -2, r: 4 }, { q: -2, r: 3 }, OPEN_HEX]);
    const before = session.events.length;
    arrange(session, intent);

    useGameplayStore
      .getState()
      .commitComposedMovement(intent, MovementType.Walk);

    const state = useGameplayStore.getState();
    expect(eventTypesAfter(before)).toContain(GameEventType.MovementDeclared);
    expect(state.movementIntent).toEqual({ items: [], lockedMode: null });
    expect(state.plannedMovement).toBeNull();
    expect(state.ui.selectedUnitId).toBeNull();
    expect(state.interactivePhase).toBe(InteractivePhase.SelectUnit);
    expect(state.session?.currentState.units.own.position).toEqual(OPEN_HEX);
  });
});
