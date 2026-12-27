import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameSession,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
  type IUnitGameState,
  type IUnitToken,
} from '@/types/gameplay';

import { buildGameplayTokens } from '../gameplayTokens';

function unitState(
  id: string,
  side: GameSide,
  position: IHexCoordinate,
): IUnitGameState {
  return {
    id,
    side,
    position,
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
  };
}

/** What differs between the battles the token tests draw. */
interface ITokenBattle {
  readonly id: string;
  readonly wolverineTonnage?: number;
  readonly waspTonnage?: number;
  /** Adds a unit to the battle that the session roster does not list. */
  readonly stray?: boolean;
  readonly tonnageFallbackByUnitId?: Readonly<Record<string, number>>;
  readonly fogView?: IGameState['fogView'];
}

/** The player's tokens of a Wolverine facing a Wasp on a fogged map. */
export function buildTokens(
  grid: IHexGrid,
  {
    id,
    wolverineTonnage,
    waspTonnage,
    stray = false,
    tonnageFallbackByUnitId,
    fogView,
  }: ITokenBattle,
) {
  const currentState: IGameState = {
    gameId: id,
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      wolverine: unitState('wolverine', GameSide.Player, { q: 0, r: 0 }),
      wasp: unitState('wasp', GameSide.Opponent, { q: 3, r: 0 }),
      ...(stray
        ? { stray: unitState('stray', GameSide.Player, { q: -1, r: 0 }) }
        : {}),
    },
    turnEvents: [],
    fogView,
  };
  const sideOwners = {
    [GameSide.Player]: 'player-1',
    [GameSide.Opponent]: 'opponent-1',
  } as unknown as IGameSession['sideOwners'];
  const session = {
    id: `session-${id}`,
    config: { mapRadius: 4, fogOfWar: true } as IGameSession['config'],
    currentState,
    units: [
      {
        id: 'wolverine',
        name: 'Wolverine WVR-6R',
        side: GameSide.Player,
        unitType: 'BattleMech',
        ...(wolverineTonnage !== undefined
          ? { tonnage: wolverineTonnage }
          : {}),
      },
      {
        id: 'wasp',
        name: 'Wasp WSP-1A',
        side: GameSide.Opponent,
        unitType: 'BattleMech',
        ...(waspTonnage !== undefined ? { tonnage: waspTonnage } : {}),
      },
    ],
    events: [
      {
        type: GameEventType.GameCreated,
        payload: {
          units: [
            { id: 'wolverine', side: GameSide.Player },
            { id: 'wasp', side: GameSide.Opponent },
            ...(stray ? [{ id: 'stray', side: GameSide.Player }] : []),
          ],
        },
      },
    ],
    sideOwners,
  } as unknown as IGameSession;

  return buildGameplayTokens({
    currentState,
    config: session.config,
    session,
    unitInfoLookup: {
      wolverine: { name: 'Wolverine WVR-6R', side: GameSide.Player },
      wasp: { name: 'Wasp WSP-1A', side: GameSide.Opponent },
      ...(stray ? { stray: { name: 'Stray', side: GameSide.Player } } : {}),
    },
    selectedUnitId: null,
    validTargetIds: [],
    activeTargetId: null,
    playerSide: GameSide.Player,
    localFogPlayerId: 'player-1',
    visibilityState: { ...currentState, sideOwners, grid },
    tonnageFallbackByUnitId,
  });
}

export function weightOf(tokens: readonly IUnitToken[], unitId: string) {
  const token = tokens.find((candidate) => candidate.unitId === unitId);
  return (token as unknown as Record<string, unknown> | undefined)?.weightClass;
}
