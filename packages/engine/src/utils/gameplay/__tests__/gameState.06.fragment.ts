import {
  GameEventType,
  GameStatus,
  GameSide,
  type IGameEvent,
  type IUnitGameState,
  type IGameState,
  type IGameCreatedPayload,
  type IDesignatorMarkerAppliedPayload,
  type ISwarmDismountedPayload,
} from '@/types/gameplay';
/**
 * Game State Tests
 *
 * Tests for event-sourced game state derivation.
 */
import { UnitType } from '@/types/unit';

import {
  createInitialUnitState,
  createInitialGameState,
  applyEvent,
} from '../gameState';
import { createTestConfig, createTestUnit } from './game.test-helpers';
import { createTestEvent } from './gameState.test-helpers';

/** A fresh fold of GameCreated for player-1 against opponent-1. */
function createTwoSidedState(): IGameState {
  return applyEvent(
    createInitialGameState('game-1'),
    createTestEvent({
      type: GameEventType.GameCreated,
      payload: {
        config: createTestConfig(),
        units: [
          createTestUnit({ id: 'player-1', side: GameSide.Player }),
          createTestUnit({ id: 'opponent-1', side: GameSide.Opponent }),
        ],
      } as IGameCreatedPayload,
    }),
  );
}

/** An iNARC pod of turn 1, attached at once; only a homing pod has a place. */
function iNarcMarkerEvent(
  sequence: number,
  podType: NonNullable<IDesignatorMarkerAppliedPayload['podType']>,
  teamId: GameSide,
  attackerId: string,
  targetId: string,
  location?: string,
): IGameEvent {
  return createTestEvent({
    sequence,
    type: GameEventType.DesignatorMarkerApplied,
    payload: {
      attackerId,
      targetId,
      weaponId: 'inarc-1',
      marker: 'inarc',
      podType,
      persistent: true,
      turn: 1,
      ...(location && { location }),
      teamId,
    } as IDesignatorMarkerAppliedPayload,
  });
}

describe('applyEvent - SwarmDismounted', () => {
  it('should replay go-prone swarmer dislodgement by clearing attached swarm state', () => {
    const host = createInitialUnitState(
      createTestUnit({ id: 'player-1', side: GameSide.Player }),
      { q: 0, r: 0 },
    );
    const swarmer: IUnitGameState = {
      ...createInitialUnitState(
        createTestUnit({ id: 'opponent-1', side: GameSide.Opponent }),
        { q: 0, r: 0 },
      ),
      unitType: UnitType.BATTLE_ARMOR,
      isSwarming: true,
      combatState: {
        kind: 'squad',
        state: {
          unitId: 'opponent-1',
          squadSize: 0,
          troopers: [],
          swarmingUnitId: 'player-1',
          legAttackCommitted: false,
          mimeticActiveThisTurn: true,
          stealthKind: 'mimetic',
          hasMagneticClamp: true,
          hasVibroClaws: false,
          vibroClawCount: 0,
          destroyed: false,
        },
      },
    };
    const state: IGameState = {
      ...createInitialGameState('game-1'),
      status: GameStatus.Active,
      units: {
        'player-1': host,
        'opponent-1': swarmer,
      },
    };

    const event = createTestEvent({
      sequence: 2,
      type: GameEventType.SwarmDismounted,
      payload: {
        unitId: 'opponent-1',
        targetUnitId: 'player-1',
        cause: 'go_prone_dislodgement',
        dismountDamage: 0,
      } as ISwarmDismountedPayload,
    });

    const newState = applyEvent(state, event);
    const replayedSwarmer = newState.units['opponent-1'];

    expect(replayedSwarmer.isSwarming).toBe(false);
    expect(
      replayedSwarmer.combatState?.kind === 'squad'
        ? replayedSwarmer.combatState.state.swarmingUnitId
        : undefined,
    ).toBeUndefined();
    expect(
      replayedSwarmer.combatState?.kind === 'squad'
        ? replayedSwarmer.combatState.state.mimeticActiveThisTurn
        : undefined,
    ).toBe(true);
    expect(newState.units['player-1']).toBe(host);
  });
});

// =============================================================================
// applyEvent Tests - DesignatorMarkerApplied
// =============================================================================

describe('applyEvent - DesignatorMarkerApplied', () => {
  it('should replay TAG designator marker state onto the target', () => {
    const state = createTwoSidedState();

    const markerEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.DesignatorMarkerApplied,
      payload: {
        attackerId: 'player-1',
        targetId: 'opponent-1',
        weaponId: 'tag-1',
        marker: 'tag',
        persistent: false,
        turn: 1,
      } as IDesignatorMarkerAppliedPayload,
    });

    const newState = applyEvent(state, markerEvent);

    expect(newState.units['opponent-1'].tagDesignated).toBe(true);
    expect(newState.units['opponent-1'].narcedBy).toEqual([]);
  });

  it('should replay NARC marker state without duplicating team markers', () => {
    const state = createTwoSidedState();

    const markerEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.DesignatorMarkerApplied,
      payload: {
        attackerId: 'player-1',
        targetId: 'opponent-1',
        weaponId: 'narc-1',
        marker: 'narc',
        persistent: true,
        turn: 1,
        teamId: GameSide.Player,
      } as IDesignatorMarkerAppliedPayload,
    });

    const firstReplay = applyEvent(state, markerEvent);
    const secondReplay = applyEvent(firstReplay, markerEvent);

    expect(secondReplay.units['opponent-1'].narcedBy).toEqual([
      GameSide.Player,
    ]);
    expect(secondReplay.units['opponent-1'].tagDesignated).toBe(false);
  });

  it('should replay iNARC variant pods without duplicating team pods', () => {
    const state = createTwoSidedState();

    const markerEvent = iNarcMarkerEvent(
      2,
      'homing',
      GameSide.Player,
      'player-1',
      'opponent-1',
      'center_torso',
    );
    const haywireMarkerEvent = iNarcMarkerEvent(
      3,
      'haywire',
      GameSide.Opponent,
      'opponent-1',
      'player-1',
    );
    const ecmMarkerEvent = iNarcMarkerEvent(
      4,
      'ecm',
      GameSide.Player,
      'player-1',
      'opponent-1',
    );
    const nemesisMarkerEvent = iNarcMarkerEvent(
      5,
      'nemesis',
      GameSide.Player,
      'player-1',
      'opponent-1',
    );

    const firstReplay = applyEvent(state, markerEvent);
    const secondReplay = applyEvent(firstReplay, markerEvent);
    const haywireReplay = applyEvent(secondReplay, haywireMarkerEvent);
    const ecmReplay = applyEvent(haywireReplay, ecmMarkerEvent);
    const nemesisReplay = applyEvent(ecmReplay, nemesisMarkerEvent);

    expect(nemesisReplay.units['opponent-1'].iNarcPods).toEqual([
      {
        teamId: GameSide.Player,
        podType: 'homing',
        location: 'center_torso',
      },
      {
        teamId: GameSide.Player,
        podType: 'ecm',
      },
      {
        teamId: GameSide.Player,
        podType: 'nemesis',
      },
    ]);
    expect(nemesisReplay.units['opponent-1'].narcedBy).toEqual([]);
    expect(nemesisReplay.units['player-1'].iNarcPods).toEqual([
      {
        teamId: GameSide.Opponent,
        podType: 'haywire',
      },
    ]);
  });
});
