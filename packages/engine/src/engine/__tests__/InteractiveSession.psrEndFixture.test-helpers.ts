/**
 * A real two-mech interactive session that reaches the End phase with a
 * damage PSR queued, for the guest-mirror dice tests (C-1c PR 0).
 *
 * The host is built with a seeded roller so its PSR resolution is
 * reproducible. A guest adopts the host's events; nothing here fakes the
 * engine.
 */

import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  Facing,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  PSRTrigger,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import { createPSRTriggeredEvent } from '@/utils/gameplay/gameEvents';

export const PSR_FIXTURE_PLAYER = 'unit-player';
export const PSR_FIXTURE_OPPONENT = 'unit-opponent';
const MAP_RADIUS = 5;

function weapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 20,
    mediumRange: 30,
    longRange: 40,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function adapted(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position:
      side === GameSide.Player
        ? { q: 0, r: MAP_RADIUS }
        : { q: 0, r: MAP_RADIUS - 1 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { center_torso: 31 },
    structure: { center_torso: 21 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [weapon(`${id}-medium-laser`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function gameUnits(): IGameUnit[] {
  return [
    {
      id: PSR_FIXTURE_PLAYER,
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: PSR_FIXTURE_OPPONENT,
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

/** A host session with a seeded roller (the authority that rolls). */
export function makePsrFixtureHost(seed = 7): InteractiveSession {
  return new InteractiveSession(
    MAP_RADIUS,
    30,
    new SeededRandom(42),
    createMinimalGrid(MAP_RADIUS),
    [adapted(PSR_FIXTURE_PLAYER, GameSide.Player)],
    [adapted(PSR_FIXTURE_OPPONENT, GameSide.Opponent)],
    gameUnits(),
    {},
    new SeededD6Roller(seed).asD6Roller(),
  );
}

/**
 * Queue a check of this turn's weapon phase, as a battle recorded before every
 * phase rolled its own checks still has it later in the round.
 */
export function queueWeaponPhaseCheck(host: InteractiveSession): void {
  const { id, events, currentState } = host.getSession();
  host.appendEvent(
    createPSRTriggeredEvent({
      gameId: id,
      sequence: events.length,
      turn: currentState.turn,
      phase: GamePhase.WeaponAttack,
      unitId: PSR_FIXTURE_PLAYER,
      reason: '20+ damage this phase',
      additionalModifier: 1,
      triggerSource: PSRTrigger.PhaseDamage20Plus,
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    }),
  );
}

/** Take the host to the End phase with such a check still queued. */
export function advanceHostToEndWithQueuedPsr(host: InteractiveSession): void {
  for (let phase = 0; phase < 5; phase += 1) host.advancePhase();
  if (host.getState().phase !== GamePhase.End)
    throw new Error('Not at the End');
  queueWeaponPhaseCheck(host);
}

/** The host's full first turn: End advance resolves the queued PSR. */
export function runHostThroughFirstTurn(): IGameSession {
  const host = makePsrFixtureHost();
  advanceHostToEndWithQueuedPsr(host);
  host.advancePhase(); // End -> next turn: the host resolves the PSR here
  return host.getSession();
}
