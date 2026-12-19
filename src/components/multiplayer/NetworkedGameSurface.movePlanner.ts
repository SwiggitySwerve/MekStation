/**
 * Hosted v4 movement planning for the viewer's own active mover: contours,
 * the controlled mode and facing, and the pre-submit preview. Pure previews
 * from the mirror, the viewer's tokens and supplied capabilities; the
 * declaration still goes to the server, which decides.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */
import { useMemo } from 'react';

import type { IMovementBandCell } from '@/components/gameplay/turnSequence/movementBands';
import type {
  Facing,
  GameSide,
  IGameSession,
  IHexCoordinate,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import type { IMoveDraftControl } from './NetworkedMoveOrder';

import {
  activeLocalMoverId,
  networkedGroundRange,
  networkedJumpRange,
  networkedMovementBands,
  networkedMoverContext,
  previewNetworkedMove,
  type INetworkedMoverContext,
  type NetworkedMovementCapabilities,
  type NetworkedMovePreview,
} from './NetworkedGameSurface.movementPlan';
import { offeredMovementType } from './NetworkedGameSurface.moveModes';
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
  const context = useMemo(
    () =>
      session && moverId
        ? networkedMoverContext(session, tokens, viewer, capabilities)
        : null,
    [session, moverId, tokens, viewer, capabilities],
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
  // The selected gait gets the label on shared hexes. A destination
  // reachable only by running still shows Run even with Walk drafted.
  const groundMode =
    movementType === MovementType.Walk ? MovementType.Walk : MovementType.Run;
  const groundRange = useMemo(
    () =>
      session && context
        ? networkedGroundRange(session, context, groundMode)
        : EMPTY_RANGE,
    [session, context, groundMode],
  );
  const bands = useMemo(
    () =>
      context ? networkedMovementBands(groundRange, context) : EMPTY_BANDS,
    [groundRange, context],
  );

  const jumping = movementType === MovementType.Jump;
  const range = useMemo(
    () =>
      jumping && session && context
        ? networkedJumpRange(session, context)
        : groundRange,
    [jumping, session, context, groundRange],
  );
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
      });
    } catch (error) {
      logger.warn('Hosted move forecast failed', error);
      return null;
    }
  }, [session, context, destination, facing, movementType]);

  const draft =
    moverId && facing !== null
      ? {
          movementType,
          facing,
          onMovementTypeChange: (next: MovementType) =>
            setState({ unitId: moverId, movementType: next, facing }),
          onFacingChange: (next: Facing) =>
            setState({ unitId: moverId, movementType, facing: next }),
          capability: context?.capability,
          blocked:
            preview?.kind === 'refused' && preview.blockedBy !== undefined,
        }
      : undefined;

  return { moverId, context, range, bands, movementType, draft, preview };
}
