import { act, cleanup, render } from '@testing-library/react';
import React from 'react';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  Facing,
  GameEventType,
  IForwardStep,
  IGameEvent,
  IJumpStep,
  ILateralStep,
  IMovementDeclaredPayload,
  IMovementStep,
  MovementType,
} from '@/types/gameplay';

import { useReplayMovementAnimations } from '../useReplayMovementAnimations';
import { makeEvent } from './useHexMapStateFromEvents.test-helpers';

jest.mock('@/hooks/useReducedMotion', () => ({
  usePrefersReducedMotion: jest.fn(() => false),
}));

export { act, render, useAnimationQueue };

export const mockedUsePrefersReducedMotion =
  usePrefersReducedMotion as jest.MockedFunction<
    typeof usePrefersReducedMotion
  >;

export function makeMovementEvent(
  sequence: number,
  unitId: string,
  steps: readonly IMovementStep[],
  options?: {
    movementType?: MovementType;
    facing?: Facing;
  },
): IGameEvent {
  const hexSteps = steps.filter(
    (s): s is IForwardStep | ILateralStep | IJumpStep =>
      s.kind === 'forward' || s.kind === 'lateral' || s.kind === 'jump',
  );
  const from = hexSteps[0]?.from ?? { q: 0, r: 0 };
  const to = hexSteps.at(-1)?.to ?? from;

  const payload: IMovementDeclaredPayload = {
    unitId,
    from,
    to,
    facing: options?.facing ?? Facing.North,
    movementType: options?.movementType ?? MovementType.Walk,
    mpUsed: steps.length,
    heatGenerated: 0,
    steps,
  };

  return makeEvent({
    sequence,
    type: GameEventType.MovementDeclared,
    payload,
    actorId: unitId,
  });
}

export function makeLegacyMovementEvent(
  sequence: number,
  unitId: string,
  from: { q: number; r: number },
  to: { q: number; r: number },
): IGameEvent {
  const payload: IMovementDeclaredPayload = {
    unitId,
    from,
    to,
    facing: Facing.Southeast,
    movementType: MovementType.Walk,
    mpUsed: 3,
    heatGenerated: 0,
  };

  return makeEvent({
    sequence,
    type: GameEventType.MovementDeclared,
    payload,
    actorId: unitId,
  });
}

interface IHarnessProps {
  events: readonly IGameEvent[];
  currentSequence: number;
}

export function Harness({
  events,
  currentSequence,
}: IHarnessProps): React.ReactElement {
  useReplayMovementAnimations(events, currentSequence, {
    mapId: 'test-replay',
  });
  return <div data-testid="harness" />;
}

export function snapshotAllAnimations(): ReadonlyArray<{
  id: string;
  unitId?: string;
  hasPath: boolean;
  pathLength: number;
  mode?: string;
  hasInitialFacing: boolean;
  hasFinalFacing: boolean;
}> {
  const state = useAnimationQueue.getState();
  return [...state.active, ...state.queue].map((a) => ({
    id: a.id,
    unitId: a.unitId,
    hasPath: a.path !== undefined,
    pathLength: a.path?.length ?? 0,
    mode: a.mode,
    hasInitialFacing: a.initialFacing !== undefined,
    hasFinalFacing: a.finalFacing !== undefined,
  }));
}

export function hardResetQueue(): void {
  useAnimationQueue.setState({ queue: [], active: [], isActive: false });
}

export function resetReplayAnimationTest(): void {
  cleanupReplayAnimationTest();
  mockedUsePrefersReducedMotion.mockReturnValue(false);
}

export function cleanupReplayAnimationTest(): void {
  cleanup();
  hardResetQueue();
}
