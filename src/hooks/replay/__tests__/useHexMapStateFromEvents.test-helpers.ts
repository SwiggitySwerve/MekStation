import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  ArmorPipState,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
  IMechToken,
  IUnitGameState,
  IUnitToken,
  LockState,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';

export function makeUnit(
  overrides: Partial<IGameUnit> & Pick<IGameUnit, 'id' | 'name' | 'side'>,
): IGameUnit {
  return {
    unitRef: 'atlas-as7-d',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

export function makeEvent(
  overrides: Partial<IGameEvent> &
    Pick<IGameEvent, 'type' | 'payload' | 'sequence'>,
): IGameEvent {
  return {
    id: `evt-${overrides.sequence}`,
    gameId: 'test-game',
    timestamp: '2026-05-07T00:00:00.000Z',
    turn: 1,
    phase: GamePhase.Movement,
    side: GameSide.Player,
    ...overrides,
  };
}

export function makeStandardGameCreatedEvent(): IGameEvent {
  const payload: IGameCreatedPayload = {
    config: {
      mapRadius: 17,
      turnLimit: 0,
      victoryConditions: ['destruction'],
      optionalRules: [],
    },
    units: [
      makeUnit({ id: 'player-1', name: 'Atlas AS7-D', side: GameSide.Player }),
      makeUnit({
        id: 'opponent-2',
        name: 'Stalker STK-3F',
        side: GameSide.Opponent,
      }),
    ],
  };
  return makeEvent({
    sequence: 0,
    type: GameEventType.GameCreated,
    payload,
  });
}

export function requireMechToken(
  token: IUnitToken | undefined,
  unitId: string,
): IMechToken {
  if (token?.unitType !== TokenUnitType.Mech) {
    throw new Error(`Expected ${unitId} to be a Mech token`);
  }

  return token;
}

export function requireHumanoidArmorPipState(
  state: ArmorPipState | undefined,
): Extract<ArmorPipState, { readonly archetype: 'humanoid' }> {
  if (state?.archetype !== 'humanoid') {
    throw new Error('Expected humanoid armor pip state');
  }

  return state;
}

/** The player-1 Mech token of a projected board, with its humanoid pips. */
export function requirePlayerPips(board: {
  readonly tokens: readonly IUnitToken[];
}) {
  const mech = requireMechToken(
    board.tokens.find((t) => t.unitId === 'player-1'),
    'player-1',
  );
  return { mech, pipState: requireHumanoidArmorPipState(mech.armorPipState) };
}

export type RecordedUnit = Partial<
  Pick<IGameUnit, 'name' | 'tonnage' | 'unitType' | 'isQuad'>
>;

/** The token a recorded battle shows for one unit. */
export function replayToken(unit: RecordedUnit) {
  const created = makeEvent({
    sequence: 0,
    type: GameEventType.GameCreated,
    payload: {
      config: {
        mapRadius: 5,
        turnLimit: 0,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units: [
        makeUnit({ id: 'u1', name: 'Unit', side: GameSide.Player, ...unit }),
      ],
    },
  });
  return deriveHexMapStateFromEvents([created], 0).tokens[0];
}

/** The token a local battle shows for the same unit. */
export function localToken({
  name = 'Unit',
  tonnage,
  unitType,
  isQuad,
}: RecordedUnit) {
  const state: IUnitGameState = {
    id: 'u1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    isQuad,
  };
  return unitStateToToken('u1', state, {
    name,
    side: GameSide.Player,
    unitType,
    tonnage,
  });
}
