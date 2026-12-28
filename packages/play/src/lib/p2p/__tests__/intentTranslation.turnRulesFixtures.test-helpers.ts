/** A host-and-guest battle with both units placed, for the translator suites. */

import {
  GameSide,
  type IEnvironmentalConditions,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { type DiceRoller } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { type IIntentTranslationAuthorityContext } from '../intentTranslation';

export const HOST_PEER = 'host-peer';
export const GUEST_PEER = 'guest-peer';
export const ORIGIN: IHexCoordinate = { q: 0, r: 0 };

/**
 * Turn 1 Movement with `host-0` placed at (-4,0) and `guest-0` at the origin,
 * both locked. The guest unit's name, chassis and overrides are the caller's.
 */
export function placedDuel(options: {
  readonly matchId: string;
  readonly createdAt: string;
  readonly guest: Pick<IGameUnit, 'name' | 'unitRef'> & Partial<IGameUnit>;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly guestHullDown?: boolean;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
      ...(options.environmentalConditions
        ? { environmentalConditions: options.environmentalConditions }
        : {}),
    },
    [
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
        side: GameSide.Opponent,
        pilotRef: 'p-guest',
        gunnery: 4,
        piloting: 5,
        ...options.guest,
      },
    ],
    {
      id: options.matchId,
      createdAt: options.createdAt,
      hostPeerId: HOST_PEER,
      guestPeerId: GUEST_PEER,
      sideOwners: {
        [GameSide.Player]: HOST_PEER,
        [GameSide.Opponent]: GUEST_PEER,
      },
    },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // Turn 1 Movement

  const hostPos = session.currentState.units['host-0'].position;
  session = declareMovement(
    session,
    'host-0',
    hostPos,
    { q: -4, r: 0 },
    Facing.North,
    MovementType.Stationary,
    0,
    0,
    [{ q: -4, r: 0 }],
  );
  session = lockMovement(session, 'host-0');

  const guestPos = session.currentState.units['guest-0'].position;
  session = declareMovement(
    session,
    'guest-0',
    guestPos,
    ORIGIN,
    Facing.North,
    MovementType.Stationary,
    0,
    0,
    [ORIGIN],
    options.guestHullDown ? { hullDownEntryAttempt: true } : undefined,
  );
  return lockMovement(session, 'guest-0');
}

/** From one turn's Movement phase to the next turn's. */
export function advanceToNextMovementPhase(
  session: IGameSession,
): IGameSession {
  let next = session;
  // Movement -> WeaponAttack -> PhysicalAttack -> Heat -> End -> Initiative -> Movement
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = rollInitiative(next, GameSide.Player, () => 6);
  return advancePhase(next);
}

export function authorityFor(
  capability: IMovementCapability,
  grid: IHexGrid = createHexGrid({ radius: 6 }),
  diceRoller?: DiceRoller,
): IIntentTranslationAuthorityContext {
  return {
    grid,
    movementByUnit: new Map([['guest-0', capability]]),
    ...(diceRoller ? { diceRoller } : {}),
  };
}
