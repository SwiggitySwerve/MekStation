/**
 * The interactive movement planner applies the producer-4 skid rules to the
 * canonical decomposition of a declared move: a multi-hexside turn in one
 * hex is one check, and rotations made right after standing up do not skid.
 * Producers 1-3 keep their recorded checks. Pinned MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `megamek/src/megamek/server/totalWarfare/MovePathHandler.java:5164-5167`
 *   (`prevFacing` changes only when the unit changes hex)
 * - `megamek/src/megamek/common/units/Entity.java:9478-9480` (no skid after
 *   `hasJustStood`), `megamek/src/megamek/common/moves/GetUpStep.java:63`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:575,1002`
 *
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import {
  AXIAL_DIRECTION_DELTAS,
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
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import {
  buildInteractiveMovementTerrainEvents,
  forecastMovementChecks,
  type IInteractiveMovementTerrainInput,
} from '@/utils/gameplay/gameSessionMovementTerrain';
import { coordToKey } from '@/utils/gameplay/hexMath';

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

function skidSteps(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
) {
  return forecastMovementChecks(session, input)
    .filter((check) => check.reasonCode === PSRTrigger.Skidding)
    .map(({ hex, step: n }) => ({ hex, step: n }));
}

function committedSkidCount(
  session: IGameSession,
  input: IInteractiveMovementTerrainInput,
): number {
  return buildInteractiveMovementTerrainEvents(
    session,
    input,
    session.events.length,
  ).filter(
    (event) =>
      (event.payload as { reasonCode?: string }).reasonCode ===
      PSRTrigger.Skidding,
  ).length;
}

describe('forecastMovementChecks: producer-4 skid grouping', () => {
  it('forecasts and commits one skid for a two-hexside turn on pavement', () => {
    for (const sequenced of [true, false]) {
      const session = sessionAtMovement(sequenced);
      const { position, facing } = session.currentState.units.m1;
      const a = step(position, facing);
      const turned = rotate(facing, 2);
      const b = step(a, turned);
      const input = movement(session, makeGrid([a]), {
        from: position,
        to: b,
        facing: turned,
        mpUsed: 4,
        path: [position, a, b],
      });

      const expected = sequenced ? 1 : 2;
      expect(skidSteps(session, input)).toHaveLength(expected);
      expect(committedSkidCount(session, input)).toBe(expected);
      if (sequenced) {
        expect(skidSteps(session, input)).toEqual([{ hex: a, step: 2 }]);
      }
    }
  });

  it('does not skid on rotations made right after standing up in producer 4', () => {
    for (const sequenced of [true, false]) {
      const session = sessionAtMovement(sequenced);
      const { position, facing } = session.currentState.units.m1;
      const turned = rotate(facing, 1);
      const a = step(position, turned);
      const input = movement(session, makeGrid([position]), {
        from: position,
        to: a,
        facing: turned,
        mpUsed: 3,
        path: [position, a],
        standUpAttempt: true,
        standUpSucceeded: true,
      });

      expect(skidSteps(session, input)).toHaveLength(sequenced ? 0 : 1);
      expect(committedSkidCount(session, input)).toBe(sequenced ? 0 : 1);
    }
  });
});
