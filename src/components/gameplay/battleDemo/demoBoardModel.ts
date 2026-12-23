/** Pure board rules for the scripted battle demo: which units stand where,
 * and where the moving unit is at a normalized cue progress.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type {
  MovementTweenFrame,
  TweenPoint,
} from '@/components/gameplay/animation/useMovementTween';

import {
  createFrameAtElapsed,
  durationForPath,
} from '@/components/gameplay/animation/useMovementTween';
import {
  GamePhase,
  GameSide,
  MovementType,
  type Facing,
  type IHexCoordinate,
  type IMechToken,
} from '@/types/gameplay';

import type { IMovementTrace } from '../turnSequence/movementTraceModel';
import type { IDemoMove, IDemoScenario, IDemoStep, IDemoUnit } from './types';

import { isDemoUnitDestroyed } from './demoInspectorModel';
import { clampDemoFraction } from './demoPlaybackModel';
import { DEMO_MOVE_DONE, demoFrames } from './types';

/** One board id the live animation queue never targets. */
export const DEMO_BOARD_MAP_ID = 'guided-battle-demo';

/** The unit holds its start pose until here, then moves until DEMO_MOVE_DONE. */
export const DEMO_MOVE_START = 0.1;

export interface IDemoBoardTokenOptions {
  /** True from demoResultProgress(step): the step's after state applies. */
  readonly resolved: boolean;
  readonly selectedId: string | null;
  /** The unit the moving layer draws; the board leaves it out. */
  readonly omitId: string | null;
}

/**
 * Units the scenario showed earlier but this state no longer lists stay as
 * wrecks at their last scripted hex.
 */
function droppedWrecks(
  scenario: IDemoScenario,
  step: IDemoStep,
  current: readonly IDemoUnit[],
  resolved: boolean,
): readonly IDemoUnit[] {
  const index = scenario.steps.findIndex((s) => s.id === step.id);
  const history = index < 0 ? [step] : scenario.steps.slice(0, index + 1);
  const lastSeen = new Map<string, IDemoUnit>();
  for (const seen of history) {
    const states =
      seen === step && !resolved ? [seen.before] : [seen.before, seen.after];
    for (const units of states) {
      for (const unit of units) lastSeen.set(unit.token.unitId, unit);
    }
  }
  const present = new Set(current.map((unit) => unit.token.unitId));
  return [...lastSeen.values()]
    .filter((unit) => !present.has(unit.token.unitId))
    .map((unit) => ({
      ...unit,
      token: { ...unit.token, isDestroyed: true },
    }));
}

export function demoBoardTokens(
  scenario: IDemoScenario,
  step: IDemoStep,
  { resolved, selectedId, omitId }: IDemoBoardTokenOptions,
): readonly IMechToken[] {
  const frames = demoFrames(step);
  const current = resolved ? frames.after : frames.before;
  return [...current, ...droppedWrecks(scenario, step, current, resolved)]
    .filter((unit) => unit.token.unitId !== omitId)
    .map((unit) => {
      const destroyed = isDemoUnitDestroyed(unit);
      return {
        ...unit.token,
        isDestroyed: destroyed,
        isSelected: unit.token.unitId === selectedId,
        isActiveUnit: !destroyed && unit.token.unitId === step.actorId,
      };
    });
}

/** This turn's routes so far. A unit's move commits when its own step
 * resolves (the live game's per-unit lock); until then it stays pending.
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md */
export function demoMovementTraces(
  scenario: IDemoScenario,
  step: IDemoStep,
  resolved: boolean,
): readonly IMovementTrace[] {
  if (
    step.phase !== GamePhase.Movement ||
    (step.lock === 'movement' && resolved)
  )
    return [];
  const traces: IMovementTrace[] = [];
  for (const s of scenario.steps) {
    if (s.turn === step.turn && s.move && s.actorId) {
      traces.push({
        id: s.actorId,
        path: s.move.path,
        jumping: s.move.mode === MovementType.Jump,
        mode: s.move.mode,
        draft: s.id === step.id && !resolved,
        friendly:
          s.before.find((u) => u.token.unitId === s.actorId)?.token.side ===
          GameSide.Player,
      });
    }
    if (s.id === step.id) break;
  }
  return traces;
}

export function demoMovingUnit(
  step: IDemoStep,
  reducedMotion: boolean,
): IDemoUnit | null {
  if (reducedMotion || !step.move || step.move.path.length < 2) return null;
  return step.before.find((unit) => unit.token.unitId === step.actorId) ?? null;
}

/** The actor's facing once the move completes. */
export function demoFinalFacing(step: IDemoStep, unit: IDemoUnit): Facing {
  const after = step.after.find(
    (candidate) => candidate.token.unitId === unit.token.unitId,
  );
  return after?.token.facing ?? unit.token.facing;
}

/** Maps the move window of a cue onto the existing tween duration. */
export function demoMoveElapsedMs(progress: number, move: IDemoMove): number {
  const fraction = clampDemoFraction(
    (progress - DEMO_MOVE_START) / (DEMO_MOVE_DONE - DEMO_MOVE_START),
  );
  return fraction * durationForPath(move.path, move.mode);
}

/** The existing movement tween, sampled at a cue progress (no clock of its own). */
export function demoMoveFrame(
  progress: number,
  move: IDemoMove,
  options: {
    readonly initialFacing: Facing;
    readonly finalFacing: Facing;
    readonly projectHex: (hex: IHexCoordinate) => TweenPoint;
  },
): MovementTweenFrame {
  return createFrameAtElapsed({
    path: move.path,
    mode: move.mode,
    reducedMotion: false,
    elapsedMs: demoMoveElapsedMs(progress, move),
    projectHex: options.projectHex,
    initialFacing: options.initialFacing,
    finalFacing: options.finalFacing,
  });
}

/** The path hex whose projected centre is closest to a ground point. */
export function nearestPathHex(
  path: readonly IHexCoordinate[],
  projectHex: (hex: IHexCoordinate) => TweenPoint,
  point: TweenPoint,
): IHexCoordinate {
  let best = path[0];
  let bestDistance = Infinity;
  for (const hex of path) {
    const centre = projectHex(hex);
    const distance = Math.hypot(centre.x - point.x, centre.y - point.y);
    if (distance < bestDistance) {
      best = hex;
      bestDistance = distance;
    }
  }
  return best;
}
