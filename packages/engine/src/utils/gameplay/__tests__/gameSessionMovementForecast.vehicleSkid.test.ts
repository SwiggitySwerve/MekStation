/** The forecast of a vehicle's skid roll, before the move is locked. */
import { describe, expect, it } from '@jest/globals';

import { AXIAL_DIRECTION_DELTAS } from '@/types/gameplay';
import {
  Facing,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import {
  forecastMovementChecks,
  type IInteractiveMovementTerrainInput,
} from '@/utils/gameplay/gameSessionMovementTerrain';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { createMotiveDamageState } from '@/utils/gameplay/motiveDamage';

const CAPABILITY: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 4 };

function makeGrid(paved: readonly IHexCoordinate[]): IHexGrid {
  const pavedKeys = new Set(paved.map(coordToKey));
  const hexes = new Map<string, IHex>();
  for (let q = -8; q <= 8; q++) {
    for (let r = -8; r <= 8; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: pavedKeys.has(key) ? TerrainType.Pavement : TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 8 }, hexes };
}

function step(origin: IHexCoordinate, direction: Facing): IHexCoordinate {
  const delta = AXIAL_DIRECTION_DELTAS[direction];
  return { q: origin.q + delta.q, r: origin.r + delta.r };
}

function rotate(facing: Facing, by: number): Facing {
  return (((facing + by) % 6) + 6) % 6;
}

function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

function sessionAtMovement(sequencedTurns: boolean): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [makeUnit('m1', GameSide.Player), makeUnit('opp', GameSide.Opponent)],
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  return sequencedTurns
    ? {
        ...session,
        currentState: { ...session.currentState, sequencedTurns: true },
      }
    : session;
}

function movement(
  session: IGameSession,
  grid: IHexGrid,
  declared: Omit<
    IMovementDeclaredPayload,
    'unitId' | 'movementType' | 'heatGenerated'
  >,
): IInteractiveMovementTerrainInput {
  const mover = session.currentState.units.m1;
  return {
    grid,
    declared: {
      unitId: 'm1',
      movementType: MovementType.Run,
      heatGenerated: 2,
      ...declared,
    },
    fromFacing: mover.facing,
    mover: { ...mover, position: declared.to, facing: declared.facing },
    capability: CAPABILITY,
  };
}

describe("forecast of a vehicle's skid roll", () => {
  it('shows the roll in the hex turned in, with its target number', () => {
    const session = sessionAtMovement(false);
    const { position, facing } = session.currentState.units.m1;
    const a = step(position, facing);
    const turned = rotate(facing, 1);
    const b = step(a, turned);
    const input = movement(session, makeGrid([a]), {
      from: position,
      to: b,
      facing: turned,
      mpUsed: 3,
      path: [position, a, b],
    });
    const tank: IInteractiveMovementTerrainInput = {
      ...input,
      mover: {
        ...input.mover,
        unitType: 'Vehicle' as typeof input.mover.unitType,
        combatState: {
          kind: 'vehicle',
          state: {
            motionType: GroundMotionType.TRACKED,
            motive: createMotiveDamageState(6),
          },
        } as unknown as typeof input.mover.combatState,
      },
      capability: { walkMP: 6, runMP: 9, jumpMP: 0, movementMode: 'tracked' },
    };

    expect(forecastMovementChecks(session, tank)).toEqual([
      expect.objectContaining({
        reasonCode: PSRTrigger.Skidding,
        hex: a,
        // Driving 5, -1 for one hex moved.
        targetNumber: 4,
      }),
    ]);
  });
});
