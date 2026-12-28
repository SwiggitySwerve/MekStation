import {
  type Facing,
  GameEventType,
  GamePhase,
  type IConvertModeStep,
  type IGameEvent,
  type IFlownMove,
  type IGoProneStep,
  type IHexCoordinate,
  type IMovementDeclaredPayload,
  type ILandingMove,
  type ITakeOffMove,
  MovementType,
  type StandUpMode,
} from '@/types/gameplay';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { normalizeNonNegativeInteger } from '@/utils/gameplay/movement/altitudeControlAccounting';
import {
  movementAnimationModeForType,
  normalizeMovementEventPath,
} from '@/utils/gameplay/movement/eventPath';
import { calculateMovementHeat } from '@/utils/gameplay/movement/modifiers';

import type { IGameplayEventContext } from './eventContext';

import { createEventBase } from './base';

type MovementEventContext = Omit<IGameplayEventContext, 'phase'>;

type MovementDeclaredLegacyArgs = [
  sequence: number,
  turn: number,
  unitId: string,
  from: IHexCoordinate,
  to: IHexCoordinate,
  facing: Facing,
  movementType: MovementType,
  mpUsed: number,
  heatGenerated: number,
  path?: readonly IHexCoordinate[],
  options?: IMovementDeclaredEventOptions,
];

export interface IMovementDeclaredEventOptions {
  /** The unit walked backwards. Recorded only when it entered a hex. */
  readonly backward?: boolean;
  /** Path indexes entered backwards in a mixed move. */
  readonly backwardHexes?: readonly number[];
  /** The move shakes swarming infantry off a vehicle. */
  readonly shakeOffSwarm?: boolean;
  readonly standUpAttempt?: boolean;
  readonly standUpSucceeded?: boolean;
  readonly standUpMode?: StandUpMode;
  /** A prone unit turns in its hex and stays prone. */
  readonly stayProne?: boolean;
  readonly hullDownExitAttempt?: boolean;
  readonly afterFall?: true;
  readonly hullDownEntryAttempt?: boolean;
  readonly goProneAttempt?: boolean;
  /** MP the drop takes, part of the move's MP. */
  readonly goProneMpCost?: number;
  readonly conversionStepCount?: number;
  readonly conversionMpCost?: number;
  readonly altitudeControlStepCount?: number;
  readonly altitudeControlMpCost?: number;
  /** Hexes entered along the path (MegaMek `delta_distance`). */
  readonly hexesMoved?: number;
  readonly flight?: IFlownMove;
  readonly takeOff?: ITakeOffMove;
  readonly landing?: ILandingMove;
}

interface ICreateMovementDeclaredEventInput extends MovementEventContext {
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly mpUsed: number;
  readonly heatGenerated: number;
  readonly path?: readonly IHexCoordinate[];
  readonly options?: IMovementDeclaredEventOptions;
}

export function createMovementDeclaredEvent(
  input: ICreateMovementDeclaredEventInput | string,
  ...legacy: [] | MovementDeclaredLegacyArgs
): IGameEvent {
  const declaration = movementDeclaredInput(input, legacy);
  const { gameId, sequence, turn, unitId } = declaration;
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.MovementDeclared,
      turn,
      GamePhase.Movement,
      unitId,
    ),
    payload: movementDeclaredPayload(declaration),
  };
}

/**
 * Build exactly the payload Lock In records without creating an event, ID or clock reading.
 */
export function movementDeclaredPayload(
  input: Omit<
    ICreateMovementDeclaredEventInput,
    'gameId' | 'sequence' | 'turn'
  >,
): IMovementDeclaredPayload {
  const {
    facing,
    from,
    heatGenerated,
    movementType,
    mpUsed,
    options,
    path,
    to,
    unitId,
  } = input;
  const mode = movementAnimationModeForType(movementType);
  const conversionStepCount = normalizedStepCount(
    options?.conversionStepCount,
    options?.conversionMpCost,
  );
  const conversionMpCost = normalizeNonNegativeInteger(
    options?.conversionMpCost,
  );
  const altitudeControlStepCount = normalizedStepCount(
    options?.altitudeControlStepCount,
    options?.altitudeControlMpCost,
  );
  const altitudeControlMpCost = normalizeNonNegativeInteger(
    options?.altitudeControlMpCost,
  );
  const conversionSteps = buildConversionSteps(
    from,
    conversionStepCount,
    conversionMpCost,
  );
  // A choice made in place: its step after any conversion, and no displacement.
  const inPlace = (kind: 'goProne' | 'hullDown', mpCost: number) => ({
    steps: [
      ...conversionSteps,
      { kind, index: conversionSteps.length, at: from, mpCost },
    ],
    // The hexes of an order cut short earlier in the turn stay
    // (MovePathHandler.java:1070).
    hexesMoved: options?.hexesMoved ?? 0,
    straightHexes: 0,
    turningMpCost: 0,
    netDisplacement: 0,
  });
  // Going prone is the last step (GoProneStep.java:55-59). A move that leaves
  // its hex keeps its own distance figures; otherwise the MP left over is the
  // turn's.
  const goProneFigures = () => {
    const mpCost = options?.goProneMpCost ?? 0;
    if ((path?.length ?? 0) > 1) {
      return {
        steps: [
          ...conversionSteps,
          {
            kind: 'goProne' as const,
            index: conversionSteps.length,
            at: to,
            mpCost,
          },
        ],
      };
    }
    return {
      ...inPlace('goProne', mpCost),
      turningMpCost: Math.max(
        0,
        mpUsed - mpCost - conversionMpCost - altitudeControlMpCost,
      ),
    };
  };
  return {
    unitId,
    from,
    to,
    facing,
    movementType,
    ...(mode ? { mode } : {}),
    path: normalizeMovementEventPath(from, to, path),
    ...(options?.backward && !hexEquals(from, to) ? { backward: true } : {}),
    ...(options?.backwardHexes?.length
      ? { backwardHexes: options.backwardHexes }
      : {}),
    ...(options?.shakeOffSwarm ? { shakeOffSwarm: true as const } : {}),
    mpUsed,
    heatGenerated,
    ...(conversionStepCount > 0
      ? { conversionStepCount, conversionMpCost }
      : {}),
    ...(altitudeControlStepCount > 0
      ? { altitudeControlStepCount, altitudeControlMpCost }
      : {}),
    ...(conversionSteps.length > 0 ? { steps: conversionSteps } : {}),
    ...(options?.hexesMoved !== undefined
      ? { hexesMoved: options.hexesMoved }
      : {}),
    ...(options?.flight ? { flight: options.flight } : {}),
    ...(options?.takeOff ? { takeOff: options.takeOff } : {}),
    ...(options?.landing ? { landing: options.landing } : {}),
    ...(options?.standUpAttempt ? { standUpAttempt: true } : {}),
    ...(options?.standUpAttempt && options.standUpSucceeded !== undefined
      ? { standUpSucceeded: options.standUpSucceeded }
      : {}),
    ...(options?.standUpAttempt && options.standUpMode
      ? { standUpMode: options.standUpMode }
      : {}),
    ...(options?.stayProne ? { stayProne: true as const } : {}),
    ...(options?.hullDownExitAttempt ? { hullDownExitAttempt: true } : {}),
    ...(options?.afterFall ? { afterFall: true as const } : {}),
    ...(options?.hullDownEntryAttempt
      ? {
          hullDownEntryAttempt: true,
          // A move that ends hull down keeps its own distance figures.
          ...((path?.length ?? 0) > 1 ? {} : inPlace('hullDown', mpUsed)),
        }
      : {}),
    ...(options?.goProneAttempt
      ? { goProneAttempt: true, ...goProneFigures() }
      : {}),
  };
}

export function createGoProneMovementDeclaredEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
  at: IHexCoordinate,
  facing: Facing,
  mpCost = 1,
): IGameEvent {
  // From its feet the drop is 1 MP walked, with a walk's heat.
  const walked = mpCost > 0;
  const step: IGoProneStep = {
    kind: 'goProne',
    index: 0,
    at: { q: at.q, r: at.r },
    mpCost,
  };
  const payload: IMovementDeclaredPayload = {
    unitId,
    from: { q: at.q, r: at.r },
    to: { q: at.q, r: at.r },
    facing,
    movementType: walked ? MovementType.Walk : MovementType.Stationary,
    path: [{ q: at.q, r: at.r }],
    mpUsed: mpCost,
    heatGenerated: walked ? calculateMovementHeat(MovementType.Walk, 0) : 0,
    goProneAttempt: true,
    hexesMoved: 0,
    straightHexes: 0,
    turningMpCost: 0,
    netDisplacement: 0,
    steps: [step],
  };

  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.MovementDeclared,
      turn,
      GamePhase.Movement,
      unitId,
    ),
    payload,
  };
}

function normalizedStepCount(
  stepCount: number | undefined,
  mpCost: number | undefined,
): number {
  if (stepCount !== undefined && Number.isFinite(stepCount)) {
    return Math.max(0, Math.floor(stepCount));
  }
  return mpCost !== undefined && mpCost > 0 ? 1 : 0;
}

function movementDeclaredInput(
  input: ICreateMovementDeclaredEventInput | string,
  legacy: [] | MovementDeclaredLegacyArgs,
): ICreateMovementDeclaredEventInput {
  if (typeof input !== 'string') return input;

  const [
    sequence,
    turn,
    unitId,
    from,
    to,
    facing,
    movementType,
    mpUsed,
    heatGenerated,
    path,
    options,
  ] = legacy as MovementDeclaredLegacyArgs;

  return {
    gameId: input,
    sequence,
    turn,
    unitId,
    from,
    to,
    facing,
    movementType,
    mpUsed,
    heatGenerated,
    path,
    options,
  };
}

function buildConversionSteps(
  at: IHexCoordinate,
  stepCount: number,
  mpCost: number,
): readonly IConvertModeStep[] {
  return Array.from({ length: stepCount }, (_, index) => ({
    kind: 'convertMode' as const,
    index,
    at,
    mpCost: index === 0 ? mpCost : 0,
    stepNumber: index + 1,
    stepCount,
  }));
}
