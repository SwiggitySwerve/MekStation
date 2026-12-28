import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { CargoOrders } from '@/components/gameplay/CargoOrders';
import {
  BareFacingDial,
  useFacingHeading,
} from '@/components/gameplay/FacingPicker.dial';
import { FlightOrders } from '@/components/gameplay/FlightOrders/FlightOrders';
import { TakeOffButtons } from '@/components/gameplay/FlightOrders/RunwayOrders';
import { useFlightDraft } from '@/components/gameplay/FlightOrders/useFlightDraft';
import {
  MOVEMENT_TYPE_LABEL,
  backwardLabel,
} from '@/components/gameplay/movementTypeLabels';
import { ShakeOffSwarmOrder } from '@/components/gameplay/ShakeOffSwarmOrder';
import { Button } from '@/components/ui/Button';
import {
  declareMovementIntent,
  flyIntent,
  passActivationIntent,
  standIntent,
} from '@/lib/multiplayer/gameIntentMap';
import {
  goesBackward,
  isJumpRefused,
  offeredMoves,
} from '@/lib/multiplayer/hostedMovementModes';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  MovementType,
  type Facing,
  type IMovementCapability,
} from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { shakeOffSwarmOffer } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { validateCommitReadiness } from '@/utils/gameplay/movement/commitValidationContext';
import {
  orderStaysDown,
  validateProneTurn,
} from '@/utils/gameplay/movement/proneTurn';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement/standaloneStandUp';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import type { IActionControlContext } from './NetworkedGameSurface.actionContext';

import { OrderSelect } from './NetworkedOrderSelect';

/** The select value of a mode declared backwards. */
const backwardOption = (movementType: MovementType) =>
  `${movementType}-backwards`;

/** Mode and facing owned by the surface, which forecasts the chosen move. */
export interface IMoveDraftControl {
  readonly movementType: MovementType;
  readonly backward?: boolean;
  readonly facing: Facing;
  readonly onMovementTypeChange: (
    movementType: MovementType,
    backward?: boolean,
  ) => void;
  readonly onFacingChange: (facing: Facing) => void;
  /**
   * The mover's runtime capability when known. With it, Jump is offered only
   * for a unit with jump MP; without it, every mode stays offered and the
   * server decides.
   */
  readonly capability?: IMovementCapability;
  /** What the move costs, once it is known. */
  readonly mpCost?: number;
  /** The capability of every unit the seat commands. */
  readonly capabilities?: ReadonlyMap<string, IMovementCapability>;
  /** The battle's optional rules; Sprint is offered only under its rule. */
  readonly optionalRules?: readonly string[];
  /** The known MP allowance or an impossible stand rules this draft out. */
  readonly blocked?: boolean;
}

/** Short text at phone width; the button's aria-label keeps the full name. */
export function PhoneLabel({
  short,
  full,
}: {
  readonly short: string;
  readonly full: string;
}): React.ReactElement {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{full}</span>
    </>
  );
}

interface IMoveOrderProps {
  readonly id: string;
  readonly context: IActionControlContext;
  readonly draft?: IMoveDraftControl;
}

/**
 * Flight orders for an aircraft in flight or about to take off, movement
 * buttons for the rest.
 */
export function MoveOrder(props: IMoveOrderProps): React.ReactElement {
  const { id, context } = props;
  const { session } = context;
  const unit = session.currentState.units[id];
  const takesOff = useFlightDraft(unit)?.takeOff !== undefined;
  const setFlightOrders = useGameplaySelector((state) => state.setFlightOrders);
  // This surface installs no session in the store, so the draft is dropped
  // here when the turn or the unit changes.
  useEffect(
    () => () => setFlightOrders(null),
    [session.id, session.currentState.turn, id, setFlightOrders],
  );
  return takesOff || isInFlight(unit) ? (
    <FlightOrder {...props} />
  ) : (
    <>
      <GroundMoveOrder {...props} />
      <TakeOffButtons unit={unit} disabled={!context.enabled} />
    </>
  );
}

/** The flight panel, sending its orders to the server. */
function FlightOrder({ id, context }: IMoveOrderProps): React.ReactElement {
  const { session, authorPeerId, onSendIntent, enabled, describedBy } = context;
  const grid = useMemo(
    () => createRecoveredGridFromSession(session),
    [session],
  );
  return (
    <FlightOrders
      session={session}
      grid={grid}
      unitId={id}
      disabled={!enabled}
      describedBy={describedBy}
      onCommit={(orders) =>
        onSendIntent(
          orders
            ? flyIntent(authorPeerId, { unitId: id, orders })
            : passActivationIntent(authorPeerId, id),
        )
      }
    />
  );
}

function GroundMoveOrder({
  id,
  context,
  draft,
}: IMoveOrderProps): React.ReactElement {
  const {
    session,
    authorPeerId,
    onSendIntent,
    selectedHex,
    enabled,
    describedBy,
  } = context;
  const unit = session.currentState.units[id];
  const { headingFor } = useFacingHeading();
  const [ownMode, setOwnMode] = useState(MovementType.Walk);
  const [ownBackward, setOwnBackward] = useState(false);
  const [ownFacing, setOwnFacing] = useState(unit.facing);
  const mode = draft?.movementType ?? ownMode;
  const setOwnMove = useCallback((next: MovementType, back = false) => {
    setOwnMode(next);
    setOwnBackward(back);
  }, []);
  const setMode = draft?.onMovementTypeChange ?? setOwnMove;
  const facing = draft?.facing ?? ownFacing,
    setFacing = draft?.onFacingChange ?? setOwnFacing;
  const capability = draft?.capability;
  const moves = offeredMoves(
    capability,
    draft?.optionalRules,
    !unit.prone && hasPendingStandaloneStandUp(session, id),
  );
  const jumpRefused = isJumpRefused(mode, capability);
  // A Jump drafted before the capability arrived would be refused: return
  // the shared draft to Walk so the forecast and the declaration agree.
  useEffect(() => {
    if (jumpRefused) setMode(MovementType.Walk);
  }, [jumpRefused, setMode]);
  const movementType = jumpRefused ? MovementType.Walk : mode;
  const backward =
    goesBackward(movementType, capability) &&
    ((draft ? draft.backward : ownBackward) ?? false);
  // Hold is a stationary declaration at the unit's own hex and facing; the
  // shared commit readiness check refuses a locked, immobile or stuck unit.
  const canHold =
    validateCommitReadiness({
      unit,
      movementType: MovementType.Stationary,
    }) === null;
  // A prone turn is a run when Run is picked, else a walk. Without a known
  // capability the server prices it.
  const turnMode =
    movementType === MovementType.Run ? MovementType.Run : MovementType.Walk;
  const turn = unit.prone
    ? validateProneTurn({
        unit,
        to: unit.position,
        facing,
        movementType: turnMode,
        capability,
        environmentalConditions: session.config.environmentalConditions,
        optionalRules: session.config.optionalRules,
      })
    : null;
  const turnRefusal =
    turn && !turn.valid && turn.reason !== 'NoMovementCapability'
      ? turn.details
      : undefined;
  return (
    <>
      <div
        data-testid="networked-move-inputs"
        className="flex basis-full gap-2 sm:basis-auto"
      >
        <OrderSelect
          className="w-[5.25rem]"
          caption="Mode"
          aria-label="Movement mode"
          aria-describedby={describedBy}
          disabled={!enabled}
          value={backward ? backwardOption(movementType) : movementType}
          onChange={(e) => {
            const next = moves[e.currentTarget.selectedIndex];
            setMode(next.movementType, next.backward);
          }}
        >
          {moves.map((move) => {
            const value = move.backward
              ? backwardOption(move.movementType)
              : move.movementType;
            return (
              <option key={value} value={value}>
                {move.backward
                  ? backwardLabel(move.movementType)
                  : MOVEMENT_TYPE_LABEL[move.movementType]}
              </option>
            );
          })}
        </OrderSelect>
        {(selectedHex || unit.prone) && (
          <BareFacingDial
            selected={facing}
            onSelect={setFacing}
            headingFor={headingFor}
            disabled={!enabled}
            describedBy={describedBy}
          />
        )}
        <Button
          type="button"
          className="min-w-0 flex-1 whitespace-nowrap"
          aria-describedby={describedBy}
          data-testid="declare-movement-button"
          disabled={!enabled || !selectedHex || draft?.blocked}
          onClick={() =>
            selectedHex &&
            onSendIntent(
              declareMovementIntent(authorPeerId, {
                unitId: id,
                to: selectedHex,
                facing,
                movementType,
                ...(backward ? { backward } : {}),
                // In its own hex a turn or an Evade does not get it up.
                ...(hexEquals(selectedHex, unit.position) &&
                orderStaysDown(unit, {
                  evades: movementType === MovementType.Evade,
                  turns: facing !== unit.facing,
                })
                  ? { stayProne: true }
                  : {}),
              }),
            )
          }
        >
          {selectedHex
            ? 'Move to ' + selectedHex.q + ', ' + selectedHex.r
            : 'Select a hex'}
        </Button>
      </div>
      <Button
        type="button"
        aria-label="Hold Position"
        aria-describedby={describedBy}
        data-testid="hold-position-button"
        disabled={!enabled || !canHold}
        onClick={() =>
          onSendIntent(
            declareMovementIntent(authorPeerId, {
              unitId: id,
              to: unit.position,
              facing: unit.facing,
              movementType: MovementType.Stationary,
            }),
          )
        }
      >
        <PhoneLabel short="Hold" full="Hold Position" />
      </Button>
      <ShakeOffSwarmOrder
        offer={shakeOffSwarmOffer(session, id, capability)}
        disabled={!enabled}
        onOrder={() =>
          onSendIntent(
            declareMovementIntent(authorPeerId, {
              unitId: id,
              to: selectedHex ?? unit.position,
              facing: selectedHex ? facing : unit.facing,
              movementType: MovementType.Run,
              shakeOffSwarm: true,
            }),
          )
        }
      />
      <CargoOrders
        session={session}
        unitId={id}
        to={selectedHex ?? unit.position}
        driveMp={draft?.mpCost ?? 0}
        capabilityOf={(unitId) => draft?.capabilities?.get(unitId)}
        commandedBy={context.commandedBy}
        // Until the drive is priced nobody knows whether its MP are enough.
        disabled={
          !enabled ||
          draft?.blocked ||
          (selectedHex !== null && draft?.mpCost === undefined)
        }
        onOrder={({ kind, unitIds }) =>
          onSendIntent(
            declareMovementIntent(authorPeerId, {
              unitId: id,
              to: selectedHex ?? unit.position,
              facing: selectedHex ? facing : unit.facing,
              movementType,
              ...(backward && selectedHex ? { backward } : {}),
              cargo: { kind, unitIds: [...unitIds] },
            }),
          )
        }
      />
      {unit.prone && (
        <Button
          type="button"
          aria-describedby={describedBy}
          data-testid="stand-button"
          disabled={!enabled}
          onClick={() =>
            onSendIntent(standIntent(authorPeerId, { unitId: id }))
          }
        >
          Stand Up
        </Button>
      )}
      {unit.prone && (
        <Button
          type="button"
          aria-describedby={describedBy}
          data-testid="turn-while-prone-button"
          disabled={!enabled || turnRefusal !== undefined}
          title={turnRefusal}
          onClick={() =>
            onSendIntent(
              declareMovementIntent(authorPeerId, {
                unitId: id,
                to: unit.position,
                facing,
                movementType: turnMode,
                stayProne: true,
              }),
            )
          }
        >
          Turn While Prone
        </Button>
      )}
    </>
  );
}
