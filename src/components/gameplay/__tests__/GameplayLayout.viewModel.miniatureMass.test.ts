/**
 * The live map passes each session unit's type and tonnage to the token
 * adapter, so a light 'Mech miniature is not drawn at the default medium
 * size. Fogged contacts still carry no size.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { WeightClass } from '@/types/enums/WeightClass';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  TerrainType,
  type IGameSession,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { buildGameplayTokens } from '../GameplayLayout.viewModel';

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

function woods(grid: IHexGrid, coord: IHexCoordinate): IHexGrid {
  const key = coordToKey(coord);
  const hexes = new Map(grid.hexes);
  const hex = hexes.get(key)!;
  hexes.set(key, { ...hex, terrain: TerrainType.HeavyWoods });
  return { ...grid, hexes };
}

function build(grid: IHexGrid) {
  const currentState: IGameState = {
    gameId: 'miniature-mass',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      wolverine: unitState('wolverine', GameSide.Player, { q: 0, r: 0 }),
      wasp: unitState('wasp', GameSide.Opponent, { q: 3, r: 0 }),
    },
    turnEvents: [],
  };
  const sideOwners = {
    [GameSide.Player]: 'player-1',
    [GameSide.Opponent]: 'opponent-1',
  } as unknown as IGameSession['sideOwners'];
  const session = {
    id: 'session-miniature-mass',
    config: { mapRadius: 4, fogOfWar: true } as IGameSession['config'],
    currentState,
    units: [
      {
        id: 'wolverine',
        name: 'Wolverine WVR-6R',
        side: GameSide.Player,
        unitType: 'BattleMech',
        tonnage: 55,
      },
      {
        id: 'wasp',
        name: 'Wasp WSP-1A',
        side: GameSide.Opponent,
        unitType: 'BattleMech',
        tonnage: 20,
      },
    ],
    events: [
      {
        type: GameEventType.GameCreated,
        payload: {
          units: [
            { id: 'wolverine', side: GameSide.Player },
            { id: 'wasp', side: GameSide.Opponent },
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
    },
    selectedUnitId: null,
    validTargetIds: [],
    activeTargetId: null,
    playerSide: GameSide.Player,
    localFogPlayerId: 'player-1',
    visibilityState: { ...currentState, sideOwners, grid },
  });
}

function weightOf(tokens: ReturnType<typeof build>, unitId: string) {
  const token = tokens.find((candidate) => candidate.unitId === unitId);
  return (token as unknown as Record<string, unknown> | undefined)?.weightClass;
}

describe('buildGameplayTokens miniature weight', () => {
  it('sizes visible mechs from the session unit tonnage', () => {
    const tokens = build(createMinimalGrid(4));
    expect(weightOf(tokens, 'wolverine')).toBe(WeightClass.MEDIUM);
    expect(weightOf(tokens, 'wasp')).toBe(WeightClass.LIGHT);
  });

  it('gives a fogged contact no size', () => {
    let grid = createMinimalGrid(4);
    grid = woods(grid, { q: 1, r: 0 });
    grid = { ...grid, hexes: new Map(grid.hexes) };
    const light = grid.hexes.get(coordToKey({ q: 2, r: 0 }))!;
    grid.hexes.set(coordToKey({ q: 2, r: 0 }), {
      ...light,
      terrain: TerrainType.LightWoods,
    });
    const tokens = build(grid);
    const wasp = tokens.find((token) => token.unitId === 'wasp');
    expect(wasp?.fogStatus).not.toBe('visible');
    expect(wasp).not.toHaveProperty('weightClass');
    expect(weightOf(tokens, 'wolverine')).toBe(WeightClass.MEDIUM);
  });
});
