/**
 * Sequenced-turn battles (producer 4) take one running-and-turning skid check
 * per hex the unit turns in, not one per hexside. Pinned MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `megamek/src/megamek/server/totalWarfare/MovePathHandler.java:5164-5167`
 *   updates `prevFacing` only when the unit changes hex, and
 *   `MovePathHandler.java:3621-3632` calls `checkSkid` with it, so the turns
 *   made in one hex produce a single check.
 * - `megamek/src/megamek/common/units/Entity.java:9478-9480`: no skid while
 *   `prevStep.isHasJustStood()`. `GetUpStep.java:63` sets it,
 *   `MoveStep.java:1002` copies it through turns and `MoveStep.java:575`
 *   clears it on the first hex entered.
 * - `megamek/src/megamek/common/Hex.java:528-534`: `hasPavement` includes a
 *   bridge, and `MoveStep.java:1122-1127` makes a step in that hex a pavement
 *   step.
 * - `megamek/src/megamek/common/units/Entity.java:9512` (`isMoveAndTurn`): a
 *   turn skids only when the unit then leaves the hex, in every battle.
 */

import { describe, expect, it } from '@jest/globals';

import {
  MovementType,
  PSRTrigger,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  planMovementTerrainEffectSteps,
  type TerrainBearingMovementStep,
} from '@/utils/gameplay/movement/terrainPsrTriggers';

const A = { q: 0, r: 0 };
const B = { q: 1, r: 0 };
const C = { q: 2, r: 0 };
const D = { q: 3, r: 0 };

const PAVEMENT = JSON.stringify([{ type: TerrainType.Pavement, level: 1 }]);
const BRIDGE = JSON.stringify([{ type: TerrainType.Bridge, level: 1 }]);

function grid(terrain: Readonly<Record<string, string>>): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  for (const [key, tag] of Object.entries(terrain)) {
    const hex = base.hexes.get(key);
    if (hex) base.hexes.set(key, { ...hex, terrain: tag });
  }
  return base;
}

function forward(
  index: number,
  from: IHexCoordinate,
  to: IHexCoordinate,
): TerrainBearingMovementStep {
  return { kind: 'forward', index, from, to };
}

function turn(index: number, at: IHexCoordinate): TerrainBearingMovementStep {
  return { kind: 'turn', index, at };
}

function skids(options: {
  readonly terrain: Readonly<Record<string, string>>;
  readonly steps: readonly TerrainBearingMovementStep[];
  readonly sequenced: boolean;
  readonly startsAfterStanding?: boolean;
}) {
  return planMovementTerrainEffectSteps({
    grid: grid(options.terrain),
    unitId: 'm1',
    unit: { unitType: 'BattleMech' },
    movementType: MovementType.Run,
    ...(options.sequenced ? { sequencedTurnSkids: true } : {}),
    ...(options.startsAfterStanding ? { startsAfterStanding: true } : {}),
    steps: options.steps,
  }).flatMap(({ effect, step }) =>
    effect.kind === 'psr' && effect.psr.reasonCode === PSRTrigger.Skidding
      ? [
          {
            at: step.at,
            source: effect.psr.triggerSource,
            modifier: effect.psr.additionalModifier,
          },
        ]
      : [],
  );
}

describe('planSkiddingPSRs in sequenced-turn battles', () => {
  it('takes one check for a two-hexside turn in one hex, at its last turn step', () => {
    const steps = [forward(0, A, B), turn(1, B), turn(2, B), forward(3, B, C)];
    const terrain = { [coordToKey(B)]: PAVEMENT };

    expect(skids({ terrain, steps, sequenced: true })).toEqual([
      { at: B, source: 'movement-step:2', modifier: -1 },
    ]);
    // Producers 1-3 keep one check per hexside.
    expect(skids({ terrain, steps, sequenced: false })).toHaveLength(2);
  });

  it('does not skid on a turn that ends the move', () => {
    const steps = [forward(0, A, B), turn(1, B), turn(2, B)];
    const terrain = { [coordToKey(B)]: PAVEMENT };

    expect(skids({ terrain, steps, sequenced: true })).toEqual([]);
    expect(skids({ terrain, steps, sequenced: false })).toEqual([]);
    // One more hex and the same turns are rolled for.
    expect(
      skids({ terrain, steps: [...steps, forward(3, B, C)], sequenced: true }),
    ).toHaveLength(1);
  });

  it('keeps a check for each turn that movement separates', () => {
    const steps = [
      forward(0, A, B),
      turn(1, B),
      forward(2, B, C),
      turn(3, C),
      turn(4, C),
      forward(5, C, D),
    ];
    const terrain = { [coordToKey(B)]: PAVEMENT, [coordToKey(C)]: PAVEMENT };

    expect(skids({ terrain, steps, sequenced: true })).toEqual([
      { at: B, source: 'movement-step:1', modifier: -1 },
      { at: C, source: 'movement-step:4', modifier: -1 },
    ]);
  });

  it('does not skid on rotations made right after standing, only on later turns', () => {
    const steps = [
      turn(0, A),
      turn(1, A),
      forward(2, A, B),
      turn(3, B),
      forward(4, B, C),
    ];
    const terrain = { [coordToKey(A)]: PAVEMENT, [coordToKey(B)]: PAVEMENT };

    expect(
      skids({ terrain, steps, sequenced: true, startsAfterStanding: true }),
    ).toEqual([{ at: B, source: 'movement-step:3', modifier: -1 }]);
    expect(skids({ terrain, steps, sequenced: true })).toEqual([
      { at: A, source: 'movement-step:1', modifier: -1 },
      { at: B, source: 'movement-step:3', modifier: -1 },
    ]);
    // Producers 1-3 skip the starting rotations too.
    expect(
      skids({ terrain, steps, sequenced: false, startsAfterStanding: true }),
    ).toEqual([{ at: B, source: 'movement-step:3', modifier: -1 }]);
  });

  it('treats a bridge hex as pavement only in sequenced-turn battles', () => {
    const steps = [forward(0, A, B), turn(1, B), forward(2, B, C)];
    const terrain = { [coordToKey(B)]: BRIDGE };

    expect(skids({ terrain, steps, sequenced: true })).toEqual([
      { at: B, source: 'movement-step:1', modifier: -1 },
    ]);
    expect(skids({ terrain, steps, sequenced: false })).toEqual([]);
  });

  it('still treats a paved road, but not dirt or gravel, as pavement', () => {
    const steps = [forward(0, A, B), turn(1, B), forward(2, B, C)];
    const road = (level: number) => ({
      [coordToKey(B)]: JSON.stringify([{ type: TerrainType.Road, level }]),
    });

    expect(skids({ terrain: road(1), steps, sequenced: true })).toHaveLength(1);
    expect(skids({ terrain: road(3), steps, sequenced: true })).toEqual([]);
    expect(skids({ terrain: road(4), steps, sequenced: true })).toEqual([]);
    expect(skids({ terrain: road(1), steps, sequenced: false })).toEqual([]);
  });
});
