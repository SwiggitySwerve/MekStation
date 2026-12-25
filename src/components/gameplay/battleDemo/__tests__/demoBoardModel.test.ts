import { durationForPath } from '@/components/gameplay/animation/useMovementTween';
import { Facing } from '@/types/gameplay';

import {
  DEMO_MOVE_START,
  demoBoardTokens,
  demoMoveElapsedMs,
  demoMoveFrame,
  nearestPathHex,
} from '../demoBoardModel';
import { DEMO_MOVE_DONE } from '../types';
import {
  JUMP_STEP,
  KILL_STEP,
  MOVE_STEP,
  SCENARIO,
  VANISH_STEP,
  WALK_PATH,
} from './demoBoard.fixture';

const grid = (hex: { q: number; r: number }) => ({
  x: hex.q * 10,
  y: hex.r * 10,
});

describe('demoBoardTokens', () => {
  it('flags the actor and the selected unit, and omits the moving unit', () => {
    const tokens = demoBoardTokens(SCENARIO, MOVE_STEP, {
      resolved: false,
      selectedId: 'ogre',
      omitId: 'alpha',
    });
    expect(tokens.map((t) => t.unitId)).toEqual(['bravo', 'ogre']);
    expect(tokens.find((t) => t.unitId === 'ogre')?.isSelected).toBe(true);
    const resolved = demoBoardTokens(SCENARIO, MOVE_STEP, {
      resolved: true,
      selectedId: null,
      omitId: null,
    });
    expect(resolved.filter((t) => t.isActiveUnit).map((t) => t.unitId)).toEqual(
      ['alpha'],
    );
  });

  it('leaves a destroyed unit on the board as a wreck', () => {
    const killed = demoBoardTokens(SCENARIO, KILL_STEP, {
      resolved: true,
      selectedId: null,
      omitId: null,
    });
    expect(killed.find((t) => t.unitId === 'ogre')).toMatchObject({
      isDestroyed: true,
      isActiveUnit: false,
      position: { q: 2, r: -1 },
    });
    const scenario = {
      ...SCENARIO,
      steps: [MOVE_STEP, JUMP_STEP, VANISH_STEP],
    };
    const vanished = demoBoardTokens(scenario, VANISH_STEP, {
      resolved: true,
      selectedId: null,
      omitId: null,
    });
    expect(vanished.find((t) => t.unitId === 'ogre')).toMatchObject({
      isDestroyed: true,
      position: { q: 2, r: -1 },
    });
    expect(vanished.filter((t) => t.unitId === 'ogre')).toHaveLength(1);
  });
});

describe('demo movement timing', () => {
  const move = MOVE_STEP.move!;
  const duration = durationForPath(move.path, move.mode);

  it('holds the start pose, tweens through the move window and ends at its last hex', () => {
    expect(demoMoveElapsedMs(0, move)).toBe(0);
    expect(demoMoveElapsedMs(DEMO_MOVE_START, move)).toBe(0);
    expect(
      demoMoveElapsedMs((DEMO_MOVE_START + DEMO_MOVE_DONE) / 2, move),
    ).toBeCloseTo(duration / 2);
    expect(demoMoveElapsedMs(DEMO_MOVE_DONE, move)).toBe(duration);
    expect(demoMoveElapsedMs(1, move)).toBe(duration);
  });

  it('is a pure function of progress, so scrubbing back repeats each pose exactly', () => {
    const options = {
      initialFacing: Facing.Northeast,
      finalFacing: Facing.Southeast,
      projectHex: grid,
    };
    const forward = [0, 0.3, 0.5, 0.7].map((p) =>
      demoMoveFrame(p, move, options),
    );
    const backward = [0.7, 0.5, 0.3, 0].map((p) =>
      demoMoveFrame(p, move, options),
    );
    expect(backward.reverse()).toEqual(forward);
    expect(forward[0]).toMatchObject({ x: -20, y: 0 });
    const mid = demoMoveFrame(
      (DEMO_MOVE_START + DEMO_MOVE_DONE) / 2,
      move,
      options,
    );
    expect(mid.x).toBeCloseTo(-10);
    expect(mid.y).toBeCloseTo(0);
    expect(demoMoveFrame(DEMO_MOVE_DONE, move, options)).toMatchObject({
      x: 0,
      y: 0,
      facing: Facing.Southeast,
    });
  });
});

describe('nearestPathHex', () => {
  it('anchors the moving miniature to the path hex under it', () => {
    expect(nearestPathHex(WALK_PATH, grid, { x: -14, y: 0 })).toEqual({
      q: -1,
      r: 0,
    });
    expect(nearestPathHex(WALK_PATH, grid, { x: -19, y: 1 })).toEqual({
      q: -2,
      r: 0,
    });
  });
});
