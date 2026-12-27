/** Scripted board fixture for DemoBoard tests: raised hexes, three mechs.
 */
import { act } from '@testing-library/react';

import type { IHexTerrain, IMechToken } from '@/types/gameplay';

import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type {
  IDemoClock,
  IDemoPlayback,
  IDemoScenario,
  IDemoStep,
  IDemoUnit,
} from '../types';

function mech(
  unitId: string,
  name: string,
  side: GameSide,
  position: { q: number; r: number },
  facing: Facing,
): IMechToken {
  return {
    unitId,
    name,
    designation: unitId.slice(0, 3).toUpperCase(),
    side,
    unitType: TokenUnitType.Mech,
    position,
    facing,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
  };
}

export function demoUnit(
  token: IMechToken,
  structure = 20,
  armor = 60,
): IDemoUnit {
  return {
    token,
    armor,
    maxArmor: 60,
    structure,
    maxStructure: 20,
    heat: 0,
    loadout: ['Medium Laser'],
  };
}

export const ALPHA = mech(
  'alpha',
  'Alpha Wolverine',
  GameSide.Player,
  { q: -2, r: 0 },
  Facing.Northeast,
);
export const BRAVO = mech(
  'bravo',
  'Bravo Griffin',
  GameSide.Player,
  { q: -2, r: 2 },
  Facing.North,
);
export const OGRE = mech(
  'ogre',
  'Ogre Hunchback',
  GameSide.Opponent,
  { q: 2, r: -1 },
  Facing.South,
);

const TERRAIN: readonly IHexTerrain[] = [
  { coordinate: { q: -2, r: 0 }, elevation: 1, features: [] },
  { coordinate: { q: -1, r: 0 }, elevation: 2, features: [] },
  { coordinate: { q: 0, r: 0 }, elevation: 3, features: [] },
  { coordinate: { q: 0, r: 1 }, elevation: 1, features: [] },
  { coordinate: { q: 2, r: -1 }, elevation: 2, features: [] },
];

const START = [demoUnit(ALPHA), demoUnit(BRAVO), demoUnit(OGRE)] as const;

export const WALK_PATH = [
  { q: -2, r: 0 },
  { q: -1, r: 0 },
  { q: 0, r: 0 },
] as const;

const ALPHA_MOVED = demoUnit({
  ...ALPHA,
  position: { q: 0, r: 0 },
  facing: Facing.Southeast,
});

export const MOVE_STEP: IDemoStep = {
  id: 'alpha-walks',
  turn: 1,
  phase: GamePhase.Movement,
  title: 'Alpha walks',
  description: 'Alpha climbs to the ridge.',
  durationMs: 2000,
  actorId: 'alpha',
  move: { mode: MovementType.Walk, path: WALK_PATH },
  before: START,
  after: [ALPHA_MOVED, START[1], START[2]],
};

export const JUMP_PATH = [
  { q: -2, r: 2 },
  { q: 0, r: 1 },
] as const;

export const JUMP_STEP: IDemoStep = {
  id: 'bravo-jumps',
  turn: 1,
  phase: GamePhase.Movement,
  title: 'Bravo jumps',
  description: 'Bravo jumps forward.',
  durationMs: 1600,
  actorId: 'bravo',
  move: { mode: MovementType.Jump, path: JUMP_PATH },
  before: MOVE_STEP.after,
  after: [
    ALPHA_MOVED,
    demoUnit({ ...BRAVO, position: { q: 0, r: 1 } }),
    START[2],
  ],
};

/** The Ogre is destroyed: at zero structure. */
export const KILL_STEP: IDemoStep = {
  id: 'ogre-falls',
  turn: 1,
  phase: GamePhase.WeaponAttack,
  title: 'Ogre falls',
  description: 'The Ogre is destroyed.',
  durationMs: 1200,
  actorId: 'alpha',
  before: JUMP_STEP.after,
  after: [JUMP_STEP.after[0], JUMP_STEP.after[1], demoUnit(OGRE, 0, 0)],
};

export const SCENARIO: IDemoScenario = {
  teamSize: 1,
  radius: 3,
  terrain: TERRAIN,
  steps: [MOVE_STEP, JUMP_STEP, KILL_STEP],
};

export interface ITestClock extends IDemoClock {
  readonly set: (value: number) => void;
}

/** A seekable normalized clock; `set` notifies inside act(). */
export function testClock(initial = 0): ITestClock {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => value,
    set: (next) => {
      act(() => {
        value = next;
        listeners.forEach((listener) => listener());
      });
    },
  };
}

/** The tabletop projection of a board of `radius` with these raised hexes. */
export function projectionFor(
  radius: number,
  terrain: readonly IHexTerrain[],
  rotation: Parameters<typeof createTabletopProjection>[2] = 0,
) {
  return createTabletopProjection(
    generateHexesInRadius(radius),
    new Map(terrain.map((row) => [coordToKey(row.coordinate), row])),
    rotation,
  );
}

/** The kill step redrawn as an early-window melee against the Ogre. */
export function contact(attack: 'punch' | 'charge' | 'dfa'): IDemoStep {
  return {
    ...KILL_STEP,
    phase: GamePhase.PhysicalAttack,
    after: KILL_STEP.before,
    melee: {
      window: 'early',
      attack,
      targetId: OGRE.unitId,
      damage: 10,
      selfDamage: attack === 'punch' ? 0 : 4,
    },
  };
}

/** An idle playback on the second step, with fresh spies. */
export function demoPlayback(
  overrides: Partial<IDemoPlayback> = {},
): IDemoPlayback {
  return {
    clock: testClock(),
    index: 1,
    playing: false,
    speed: 1,
    loop: false,
    pauseAtStepEnd: false,
    ended: false,
    reducedMotion: false,
    toggle: jest.fn(),
    setLoop: jest.fn(),
    setPauseAtStepEnd: jest.fn(),
    setSpeed: jest.fn(),
    playStep: jest.fn(),
    seek: jest.fn(),
    restart: jest.fn(),
    ...overrides,
  };
}
