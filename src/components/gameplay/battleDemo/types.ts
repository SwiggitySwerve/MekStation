/** Scripted examples only. No game session, dice stream or campaign writes.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type {
  GamePhase,
  GameSide,
  IAttackResolvedPayload,
  IHexCoordinate,
  IHexTerrain,
  IMechToken,
  MovementAnimationMode,
} from '@/types/gameplay';

import type { DemoLocation } from './scenario.cast';

export const DEMO_TEAM_SIZES = [1, 2, 4] as const;
export type DemoTeamSize = (typeof DEMO_TEAM_SIZES)[number];

export enum DemoImpact {
  Miss = 'miss',
  Armor = 'armor',
  Internal = 'internal',
  Engine = 'engine',
}

export interface IDemoUnit {
  readonly token: IMechToken;
  readonly armor: number;
  readonly maxArmor: number;
  readonly structure: number;
  readonly maxStructure: number;
  readonly heat: number;
  readonly loadout: readonly string[];
}

/** Points actually removed at a location, excluding any excess on a kill. */
export interface IDemoDamage {
  readonly location: DemoLocation;
  readonly armor: number;
  readonly internal: number;
}

export interface IDemoShot {
  readonly weaponName: string;
  readonly payload: IAttackResolvedPayload & {
    readonly hitProjectiles?: number;
  };
  readonly impact: DemoImpact;
  readonly applied?: IDemoDamage;
}

export interface IDemoMove {
  readonly mode: MovementAnimationMode;
  /** Pending heat for this route, before end-of-turn dissipation. */
  readonly heat?: number;
  /** Includes the starting hex and destination. */
  readonly path: readonly IHexCoordinate[];
}

export type DemoDice = readonly [number, number];

export interface IDemoFrames {
  readonly before: readonly IDemoUnit[];
  readonly after: readonly IDemoUnit[];
}

export interface IDemoMelee {
  readonly window: 'early' | 'regular';
  readonly attack?: 'punch' | 'kick' | 'charge' | 'dfa';
  readonly targetId?: string;
  readonly damage?: number;
  readonly selfDamage?: number;
  readonly applied?: {
    readonly target: readonly IDemoDamage[];
    readonly attacker: readonly IDemoDamage[];
  };
}

export interface IDemoHeat {
  readonly id: string;
  readonly name: string;
  readonly start: number;
  readonly generated: number;
  readonly cooled: number;
  readonly end: number;
}

export interface IDemoStep extends IDemoFrames {
  readonly id: string;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly title: string;
  readonly description: string;
  readonly durationMs: number;
  readonly actorId?: string;
  readonly move?: IDemoMove;
  readonly shot?: IDemoShot;
  readonly heat?: readonly IDemoHeat[];
  /** On the shooting lock, the same shots the following steps inspect. */
  readonly volley?: readonly IDemoShot[];
  readonly initiative?: {
    readonly allied: DemoDice;
    readonly opposing: DemoDice;
    readonly winner: GameSide;
    readonly firstMover: GameSide;
  };
  readonly lock?: 'movement' | 'shooting';
  readonly declaration?: {
    readonly targetId: string;
    readonly weapons: readonly string[];
  };
  readonly melee?: IDemoMelee;
  /** A historical detail inside a completed volley. The battle stays settled. */
  readonly review?: IDemoFrames & {
    readonly number: number;
    readonly count: number;
  };
}

export function demoFrames(step: IDemoStep): IDemoFrames {
  return step.review ?? step;
}

export interface IDemoScenario {
  readonly teamSize: DemoTeamSize;
  readonly radius: number;
  readonly terrain: readonly IHexTerrain[];
  readonly steps: readonly IDemoStep[];
}

/** Each cue owns a normalized, seekable clock. Subscribers paint only their layer. */
export interface IDemoClock {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => number;
}

export interface IDemoPlayback {
  readonly clock: IDemoClock;
  readonly index: number;
  readonly playing: boolean;
  readonly speed: number;
  readonly loop: boolean;
  /** Stop on each finished step's result instead of continuing. Off by default. */
  readonly pauseAtStepEnd: boolean;
  readonly ended: boolean;
  readonly reducedMotion: boolean;
  readonly toggle: () => void;
  readonly setLoop: (loop: boolean) => void;
  readonly setPauseAtStepEnd: (pause: boolean) => void;
  readonly setSpeed: (speed: number) => void;
  /** Play one cue from its start, then stop at the completed result. */
  readonly playStep: (index: number) => void;
  /** Stay on this step and pause at an exact fraction of its duration. */
  readonly seek: (fraction: number) => void;
  readonly restart: () => void;
}

/** The moment a shot changes the target, and a move reaches its last hex. */
export const DEMO_IMPACT_PROGRESS = 0.46;
export const DEMO_MOVE_DONE = 0.78;

export function demoResultProgress(step: IDemoStep): number {
  if (step.shot || step.melee?.attack) return DEMO_IMPACT_PROGRESS;
  if (step.move) return DEMO_MOVE_DONE;
  return 0.5;
}
