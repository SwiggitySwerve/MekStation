import {
  GameSide,
  type IGameSession,
  type IGameUnit,
  type SideRecord,
} from '@/types/gameplay/GameSessionInterfaces';

export const FIXED_TIMESTAMP = '2026-04-30T00:00:00.000Z';
export const HOST_PEER = 'host-peer';
export const GUEST_PEER = 'guest-peer';

export function fixtureUnits(): readonly IGameUnit[] {
  return [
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
      id: 'guest-0',
      name: 'Cicada',
      side: GameSide.Opponent,
      unitRef: 'cda-2a',
      pilotRef: 'p-guest',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

export function fixtureConfig() {
  return {
    mapRadius: 8,
    turnLimit: 30,
    victoryConditions: ['destroy_all'],
    optionalRules: [],
  };
}

export function fixtureSideOwners(): Readonly<SideRecord<string>> {
  return {
    [GameSide.Player]: HOST_PEER,
    [GameSide.Opponent]: GUEST_PEER,
  };
}

export function compareSessionsConverged(
  a: IGameSession,
  b: IGameSession,
): void {
  // The host and guest construct their `GameCreated` event independently
  // (each call to `createGameSession` mints a fresh UUID + ISO
  // timestamp), so byte-equality on the FULL event list is impossible
  // without seeding both sides — and the production reconnect path
  // ships the host's GameCreated verbatim, which IS byte-identical.
  // The property the spec depends on (§ "Two sessions converge under
  // identical events") is currentState equality, mirrored here.
  expect(JSON.stringify(b.currentState)).toBe(JSON.stringify(a.currentState));
  // Every event past the local GameCreated must have arrived from the
  // host, so the guest's tail (events[1..]) is byte-identical to the
  // host's. This catches the spec scenario "Event ordering preserved".
  expect(b.events.slice(1)).toEqual(a.events.slice(1));
  expect(b.id).toBe(a.id);
  expect(b.matchId).toBe(a.matchId);
}
