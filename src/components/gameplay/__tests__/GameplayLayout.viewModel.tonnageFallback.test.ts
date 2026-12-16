/**
 * The token builder accepts a display-only tonnage fallback for session units
 * that omit tonnage. The session's own tonnage wins, the fallback never
 * reaches a unit outside the session roster, and fogged contacts still carry
 * no size.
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

function build(
  grid: IHexGrid,
  tonnageFallbackByUnitId: Readonly<Record<string, number>>,
  waspTonnage?: number,
) {
  const currentState: IGameState = {
    gameId: 'tonnage-fallback',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      wolverine: unitState('wolverine', GameSide.Player, { q: 0, r: 0 }),
      wasp: unitState('wasp', GameSide.Opponent, { q: 3, r: 0 }),
      stray: unitState('stray', GameSide.Player, { q: -1, r: 0 }),
    },
    turnEvents: [],
  };
  const sideOwners = {
    [GameSide.Player]: 'player-1',
    [GameSide.Opponent]: 'opponent-1',
  } as unknown as IGameSession['sideOwners'];
  const session = {
    id: 'session-tonnage-fallback',
    config: { mapRadius: 4, fogOfWar: true } as IGameSession['config'],
    currentState,
    units: [
      {
        id: 'wolverine',
        name: 'Wolverine WVR-6R',
        side: GameSide.Player,
        unitType: 'BattleMech',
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
            { id: 'stray', side: GameSide.Player },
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
      stray: { name: 'Stray', side: GameSide.Player },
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

function weightOf(tokens: ReturnType<typeof build>, unitId: string) {
  const token = tokens.find((candidate) => candidate.unitId === unitId);
  return (token as unknown as Record<string, unknown> | undefined)?.weightClass;
}

const FALLBACK = { wolverine: 55, wasp: 20, stray: 100 } as const;

describe('buildGameplayTokens tonnage fallback', () => {
  it('sizes session units that omit tonnage from the fallback', () => {
    const tokens = build(createMinimalGrid(4), FALLBACK);
    expect(weightOf(tokens, 'wolverine')).toBe(WeightClass.MEDIUM);
    expect(weightOf(tokens, 'wasp')).toBe(WeightClass.LIGHT);
  });

  it('keeps the session tonnage over the fallback', () => {
    const tokens = build(createMinimalGrid(4), FALLBACK, 70);
    expect(weightOf(tokens, 'wasp')).toBe(WeightClass.HEAVY);
  });

  it('gives no fallback to a unit outside the session roster', () => {
    const tokens = build(createMinimalGrid(4), FALLBACK);
    expect(weightOf(tokens, 'stray')).toBeUndefined();
  });

  it('gives a fogged contact no size from the fallback', () => {
    let grid = createMinimalGrid(4);
    const hexes = new Map(grid.hexes);
    hexes.set(coordToKey({ q: 1, r: 0 }), {
      ...hexes.get(coordToKey({ q: 1, r: 0 }))!,
      terrain: TerrainType.HeavyWoods,
    });
    hexes.set(coordToKey({ q: 2, r: 0 }), {
      ...hexes.get(coordToKey({ q: 2, r: 0 }))!,
      terrain: TerrainType.LightWoods,
    });
    grid = { ...grid, hexes };
    const tokens = build(grid, FALLBACK);
    const wasp = tokens.find((token) => token.unitId === 'wasp');
    expect(wasp?.fogStatus).not.toBe('visible');
    expect(wasp).not.toHaveProperty('weightClass');
    expect(weightOf(tokens, 'wolverine')).toBe(WeightClass.MEDIUM);
  });
});
