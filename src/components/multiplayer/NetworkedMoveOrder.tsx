import React, { useCallback, useEffect, useState } from 'react';

import {
  BareFacingDial,
  useFacingHeading,
} from '@/components/gameplay/FacingPicker.dial';
import {
  MOVEMENT_TYPE_LABEL,
  RUN_BACKWARDS_LABEL,
  WALK_BACKWARDS_LABEL,
} from '@/components/gameplay/movementTypeLabels';
import { ShakeOffSwarmOrder } from '@/components/gameplay/ShakeOffSwarmOrder';
import { Button } from '@/components/ui/Button';
import {
  declareMovementIntent,
  standIntent,
} from '@/lib/multiplayer/gameIntentMap';
import {
  isJumpRefused,
  offeredMoves,
} from '@/lib/multiplayer/hostedMovementModes';
import {
  MovementType,
  type Facing,
  type IMovementCapability,
} from '@/types/gameplay';
import { shakeOffSwarmOffer } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { validateCommitReadiness } from '@/utils/gameplay/movement/commitValidationContext';

import type { IActionControlContext } from './NetworkedGameSurface.actionContext';

import { OrderSelect } from './NetworkedOrderSelect';

const BACKWARD_OPTION = 'walk-backwards';
const backwardValue = (movementType: MovementType): string =>
  movementType === MovementType.Walk ? BACKWARD_OPTION : 'run-backwards';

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

export function MoveOrder({
  id,
  context,
  draft,
}: {
  readonly id: string;
  readonly context: IActionControlContext;
  readonly draft?: IMoveDraftControl;
}): React.ReactElement {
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
  const moves = offeredMoves(capability, draft?.optionalRules);
  const jumpRefused = isJumpRefused(mode, capability);
  // A Jump drafted before the capability arrived would be refused: return
  // the shared draft to Walk so the forecast and the declaration agree.
  useEffect(() => {
    if (jumpRefused) setMode(MovementType.Walk);
  }, [jumpRefused, setMode]);
  const movementType = jumpRefused ? MovementType.Walk : mode;
  const backward =
    moves.some((m) => m.backward && m.movementType === movementType) &&
    ((draft ? draft.backward : ownBackward) ?? false);
  // Hold is a stationary declaration at the unit's own hex and facing; the
  // shared commit readiness check refuses a locked, immobile or stuck unit.
  const canHold =
    validateCommitReadiness({
      unit,
      movementType: MovementType.Stationary,
    }) === null;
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
          value={backward ? backwardValue(movementType) : movementType}
          onChange={(e) => {
            const next = moves[e.currentTarget.selectedIndex];
            setMode(next.movementType, next.backward);
          }}
        >
          {moves.map((move) =>
            move.backward ? (
              <option
                key={backwardValue(move.movementType)}
                value={backwardValue(move.movementType)}
              >
                {move.movementType === MovementType.Walk
                  ? WALK_BACKWARDS_LABEL
                  : RUN_BACKWARDS_LABEL}
              </option>
            ) : (
              <option key={move.movementType} value={move.movementType}>
                {MOVEMENT_TYPE_LABEL[move.movementType]}
              </option>
            ),
          )}
        </OrderSelect>
        {selectedHex && (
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
          size="sm"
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
        size="sm"
        aria-label="Hold position"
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
        <PhoneLabel short="Hold" full="Hold position" />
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
      {unit.prone && (
        <Button
          type="button"
          aria-describedby={describedBy}
          data-testid="stand-button"
          size="sm"
          disabled={!enabled}
          onClick={() =>
            onSendIntent(standIntent(authorPeerId, { unitId: id }))
          }
        >
          Stand up
        </Button>
      )}
    </>
  );
}
