/**
 * Weapon and session fixtures shared by the interactive-AI and complete-game-AI
 * combat parity suites.
 */

import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession, IGameUnit, IHexCoordinate } from '@/types/gameplay';

import {
  Facing,
  FiringArc,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { addC3Network } from '@/utils/gameplay/c3Network';
import {
  createDamageAppliedEvent,
  createPilotHitEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';

import { makeUnmountedLaser } from './attackSessionFixtures';

export function makeMediumLaser(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return { ...makeUnmountedLaser(id), ...overrides };
}

export function makeLrm15(id: string): IWeapon {
  return {
    id,
    name: 'LRM-15',
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    damage: 9,
    heat: 5,
    minRange: 6,
    ammoPerTon: 8,
    destroyed: false,
  };
}

export function makeAmsWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Anti-Missile System',
    shortRange: 1,
    mediumRange: 1,
    longRange: 1,
    damage: 0,
    heat: 1,
    minRange: 0,
    ammoPerTon: 12,
    destroyed: false,
    location: 'center_torso',
    mountingArc: FiringArc.Front,
  };
}

export interface IUnitPlacement {
  readonly id: string;
  readonly position: IHexCoordinate;
  readonly facing?: Facing;
  readonly hullDown?: boolean;
  readonly pilotWounds?: number;
  readonly prone?: boolean;
  readonly destroyedLocations?: readonly string[];
}

/**
 * Build a 100% event-sourced session positioned at Turn 2 Movement or
 * WeaponAttack (using Turn 1 movement + status events so all state is owned
 * by the event log with stationary movementThisTurn / 0 hexesMovedThisTurn).
 */
export function buildPositionedSession(options: {
  readonly targetPhase: GamePhase.Movement | GamePhase.WeaponAttack;
  readonly units: readonly IGameUnit[];
  readonly placements: readonly IUnitPlacement[];
  readonly mapRadius?: number;
  readonly c3Network?: ReturnType<typeof addC3Network>;
  readonly emitUnitStoodInTargetMovement?: string;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: options.mapRadius ?? 10,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    options.units,
    options.c3Network ? { c3Network: options.c3Network } : undefined,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // Turn 1 Initiative -> Movement

  for (const placement of options.placements) {
    const current = session.currentState.units[placement.id];
    const facing = placement.facing ?? Facing.North;
    session = declareMovement(
      session,
      placement.id,
      current.position,
      placement.position,
      facing,
      MovementType.Stationary,
      0,
      0,
      [placement.position],
      {
        hexesMoved: 0,
        ...(placement.hullDown ? { hullDownEntryAttempt: true } : {}),
      },
    );
    session = lockMovement(session, placement.id);
    if (placement.pilotWounds && placement.pilotWounds > 0) {
      session = appendEvent(
        session,
        createPilotHitEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          phase: session.currentState.phase,
          unitId: placement.id,
          wounds: placement.pilotWounds,
          totalWounds: placement.pilotWounds,
          source: 'head_hit',
          consciousnessCheckRequired: false,
        }),
      );
    }
    if (placement.prone) {
      session = appendEvent(
        session,
        createUnitFellEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          phase: session.currentState.phase,
          unitId: placement.id,
          fallDamage: 0,
          newFacing: facing,
          pilotDamage: 0,
        }),
      );
    }
    for (const location of placement.destroyedLocations ?? []) {
      session = appendEvent(
        session,
        createDamageAppliedEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          unitId: placement.id,
          location,
          damage: 20,
          armorRemaining: 0,
          structureRemaining: 0,
          locationDestroyed: true,
          phase: session.currentState.phase,
        }),
      );
    }
  }

  // Advance through Turn 1 -> Turn 2 so per-turn movement state resets cleanly
  // while positions, facings, hullDown, prone, wounds, and destroyedLocations persist.
  session = advancePhase(session); // T1 WeaponAttack
  session = advancePhase(session); // T1 PhysicalAttack
  session = advancePhase(session); // T1 Heat
  session = advancePhase(session); // T1 End
  session = advancePhase(session); // T2 Initiative
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // T2 Movement

  if (options.emitUnitStoodInTargetMovement) {
    session = appendEvent(
      session,
      createUnitStoodEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: GamePhase.Movement,
        unitId: options.emitUnitStoodInTargetMovement,
        roll: 7,
        targetNumber: 5,
      }),
    );
  }

  if (options.targetPhase === GamePhase.WeaponAttack) {
    session = advancePhase(session); // T2 WeaponAttack
  }

  return session;
}
