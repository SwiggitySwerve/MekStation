import { useMemo } from 'react';

import type { IMovementBandCell } from '@/lib/battle-session/planning/movementBands';
import type {
  Facing,
  GameSide,
  IGameSession,
  IHexCoordinate,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';

import {
  goesBackward,
  offeredMovementType,
} from '@/lib/multiplayer/hostedMovementModes';
import {
  activeLocalMoverId,
  backwardMoverContext,
  networkedGroundRange,
  networkedJumpRange,
  networkedSprintRange,
  networkedMovementBands,
  networkedMoverContext,
  previewNetworkedMove,
  type INetworkedMoverContext,
  type NetworkedMovementCapabilities,
  type NetworkedMovePreview,
} from '@/lib/multiplayer/hostedMovementPlan';
import { MovementType } from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
/**
 * Hosted v4 movement planning for the viewer's own active mover: contours,
 * the controlled mode and facing, and the pre-submit preview. Pure previews
 * from the mirror, the viewer's tokens and supplied capabilities; the
 * declaration still goes to the server, which decides.
 */
import { logger } from '@/utils/logger';

import type { IMoveDraftControl } from './NetworkedMoveOrder';

import {
  sequencedActivationKey,
  useActivationScoped,
} from './NetworkedGameSurface.targetScope';

const EMPTY_RANGE: readonly IMovementRangeHex[] = [];
const EMPTY_BANDS: readonly IMovementBandCell[] = [];

export interface INetworkedMovePlannerInput {
  readonly session: IGameSession | null;
  readonly tokens: readonly IUnitToken[];
  readonly viewer: GameSide | null;
  readonly spectator: boolean;
  readonly capabilities: NetworkedMovementCapabilities | undefined;
  readonly destination: IHexCoordinate | null;
}

export interface INetworkedMovePlanner {
  /** The viewer's active mover, whether or not its capability was supplied. */
  readonly moverId: string | null;
  readonly context: INetworkedMoverContext | null;
  /** Legal destinations for the drafted mode: ground, or jump when chosen. */
  readonly range: readonly IMovementRangeHex[];
  /** Walk and run contours, whatever mode is drafted. */
  readonly bands: readonly IMovementBandCell[];
  readonly movementType: MovementType;
  readonly draft: IMoveDraftControl | undefined;
  /** Undefined with no destination; null when the forecast failed. */
  readonly preview: NetworkedMovePreview | null | undefined;
}

interface IDraftState {
  readonly unitId: string;
  readonly movementType: MovementType;
  readonly backward: boolean;
  readonly facing: Facing;
}

export function useNetworkedMovePlanner({
  session,
  tokens,
  viewer,
  spectator,
  capabilities,
  destination,
}: INetworkedMovePlannerInput): INetworkedMovePlanner {
  const moverId =
    session && !spectator ? activeLocalMoverId(session, viewer) : null;
  // An aircraft in flight takes flight orders: no range, contour or forecast.
  const flying = Boolean(
    moverId && isInFlight(session?.currentState.units[moverId]),
  );
  const context = useMemo(
    () =>
      session && moverId && !flying
        ? networkedMoverContext(session, tokens, viewer, capabilities)
        : null,
    [session, moverId, flying, tokens, viewer, capabilities],
  );
  // Mode and facing belong to one sequenced activation and are forgotten
  // when it ends, so re-entering it starts a fresh plan.
  const [state, setState] = useActivationScoped<IDraftState>(
    sequencedActivationKey(session),
  );
  const current = moverId && state?.unitId === moverId ? state : null;
  // A Jump drafted before a jetless capability arrived is not offered any
  // more; plan Walk so the preview matches what the order will declare.
  const movementType = offeredMovementType(
    current?.movementType ?? MovementType.Walk,
    context?.capability,
  );
  const backward =
    goesBackward(movementType, context?.capability) && !!current?.backward;
  const optionalRules = session?.config.optionalRules;
  const rangeContext = useMemo(
    () =>
      context && backward
        ? backwardMoverContext(context, optionalRules)
        : context,
    [context, backward, optionalRules],
  );
  // The selected gait gets the label on shared hexes. A destination
  // reachable only by running still shows Run even with Walk drafted.
  const groundMode =
    movementType === MovementType.Walk ? MovementType.Walk : MovementType.Run;
  const groundRange = useMemo(
    () =>
      session && rangeContext
        ? networkedGroundRange(session, rangeContext, groundMode)
        : EMPTY_RANGE,
    [session, rangeContext, groundMode],
  );
  const bands = useMemo(
    () =>
      context ? networkedMovementBands(groundRange, context) : EMPTY_BANDS,
    [groundRange, context],
  );

  const jumping = movementType === MovementType.Jump;
  const sprinting = movementType === MovementType.Sprint;
  const range = useMemo(() => {
    if (!session || !context) return groundRange;
    if (jumping) return networkedJumpRange(session, context);
    return sprinting ? networkedSprintRange(session, context) : groundRange;
  }, [jumping, sprinting, session, context, groundRange]);
  const facing =
    current?.facing ??
    (moverId && session ? session.currentState.units[moverId].facing : null);
  const preview = useMemo((): NetworkedMovePreview | null | undefined => {
    if (!session || !context || !destination || facing === null) {
      return undefined;
    }
    try {
      return previewNetworkedMove(session, context, {
        to: destination,
        facing,
        movementType,
        backward,
      });
    } catch (error) {
      logger.warn('Hosted move forecast failed', error);
      return null;
    }
  }, [session, context, destination, facing, movementType, backward]);

  const draft =
    moverId && !flying && facing !== null
      ? {
          movementType,
          backward,
          facing,
          onMovementTypeChange: (next: MovementType, nextBackward = false) =>
            setState({
              unitId: moverId,
              movementType: next,
              backward: nextBackward,
              facing,
            }),
          onFacingChange: (next: Facing) =>
            setState({ unitId: moverId, movementType, backward, facing: next }),
          capability: context?.capability,
          capabilities,
          mpCost: preview?.kind === 'accepted' ? preview.mpCost : undefined,
          optionalRules,
          blocked:
            preview?.kind === 'refused' && preview.blockedBy !== undefined,
        }
      : undefined;

  return { moverId, context, range, bands, movementType, draft, preview };
}
