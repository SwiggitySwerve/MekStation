import {
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  createRetreatTriggeredEvent,
  createUnitDestroyedEvent,
  createUnitEjectedEvent,
  createUnitRetreatedEvent,
  createWithdrawalDeclaredEvent,
} from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import { deriveState } from '../gameStateReducer';

export const HOST_PEER = 'host-peer';
export const GUEST_PEER = 'guest-peer';
export const UNIT = 'guest-0';

export const UNITS: readonly IGameUnit[] = [
  {
    id: 'host-0',
    name: 'Wasp',
    side: GameSide.Player,
    unitRef: 'wsp-1a',
    pilotRef: 'p-host',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: UNIT,
    name: 'Cicada',
    side: GameSide.Opponent,
    unitRef: 'cda-2a',
    pilotRef: 'p-guest',
    gunnery: 4,
    piloting: 5,
  },
];

export function newSession(): IGameSession {
  const session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
    },
    UNITS,
    {
      id: 'c11-match',
      createdAt: '2026-11-08T00:00:00.000Z',
      hostPeerId: HOST_PEER,
      guestPeerId: GUEST_PEER,
      sideOwners: {
        [GameSide.Player]: HOST_PEER,
        [GameSide.Opponent]: GUEST_PEER,
      },
    },
  );
  return startGame(session, GameSide.Player);
}

export type EventFactory = (session: IGameSession) => IGameEvent;

export const at = (session: IGameSession) =>
  [
    session.id,
    session.events.length,
    session.currentState.turn,
    session.currentState.phase,
  ] as const;

export const destroyed: EventFactory = (s) =>
  createUnitDestroyedEvent(...at(s), UNIT, 'damage');
export const ejected: EventFactory = (s) =>
  createUnitEjectedEvent(...at(s), UNIT, 'player_declared');
export const retreated: EventFactory = (s) =>
  createUnitRetreatedEvent(...at(s), UNIT, 'north');
export const retreatTriggered =
  (edge: 'north' | 'south'): EventFactory =>
  (s) =>
    createRetreatTriggeredEvent(...at(s), UNIT, edge, 'structural_threshold');
export const withdrawalDeclared =
  (edge: 'north' | 'south'): EventFactory =>
  (s) =>
    createWithdrawalDeclaredEvent(...at(s), UNIT, edge, 'forced');

export function play(...factories: EventFactory[]): IGameSession {
  let session = newSession();
  for (const factory of factories) {
    session = appendEvent(session, factory(session));
  }
  return session;
}

export function unitAfter(...factories: EventFactory[]): IUnitGameState {
  const session = play(...factories);
  // Live fold and replay fold must agree.
  expect(deriveState(session.id, session.events).units[UNIT]).toEqual(
    session.currentState.units[UNIT],
  );
  return session.currentState.units[UNIT];
}

export function exitFlags(unit: IUnitGameState) {
  return {
    destroyed: unit.destroyed,
    hasEjected: unit.hasEjected ?? false,
    hasRetreated: unit.hasRetreated ?? false,
  };
}
