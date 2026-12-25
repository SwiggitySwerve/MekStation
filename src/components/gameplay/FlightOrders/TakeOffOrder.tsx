/**
 * Take an aircraft on the ground into the air. The roll it needs and every
 * refusal come from the engine's `planVerticalTakeOff`, which the order asks
 * as well.
 */
import React, { useState } from 'react';

import type { IGameSession, IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';

import { Button, Dialog, Notice } from '@/components/ui';
import {
  isLandedAircraft,
  planVerticalTakeOff,
} from '@/utils/gameplay/aerospace/takeOff';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { BoardOrder } from '../BoardOrder';
import { BombLoads } from './BombLoads';

interface ITakeOffOrderProps {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly disabled: boolean;
  readonly onCommit: (orders: IAircraftOrders) => void;
}

function TakeOffDialog({
  session,
  grid,
  unit,
  onCommit,
  onClose,
}: Pick<ITakeOffOrderProps, 'session' | 'grid' | 'onCommit'> & {
  readonly unit: IUnitGameState;
  readonly onClose: () => void;
}): React.ReactElement {
  const [load, setLoad] = useState<Pick<IAircraftOrders, 'bombs' | 'bayBombs'>>(
    {},
  );
  const plan = planVerticalTakeOff(unit, load, grid);
  return (
    <Dialog
      isOpen
      // The controls it is drawn among let clicks through to the map.
      topLayer
      onClose={onClose}
      title="Vertical Take-Off"
      subtitle={session.units.find(({ id }) => id === unit.id)?.name}
      data-testid="take-off-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            data-testid="take-off-confirm"
            disabled={!plan.ok}
            onClick={() => {
              onCommit({
                velocity: 1,
                altitude: 1,
                turns: [],
                takeOff: 'vertical',
                ...load,
              });
              onClose();
            }}
          >
            Take Off
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {plan.ok ? (
          <p data-testid="take-off-roll" className="text-sm">
            Needs {Math.max(2, plan.targetNumber)}+ (
            {getTwoD6HitProbability(plan.targetNumber)}%). A miss damages the
            landing gear; by 3 or more it can also stay down with 20 to 100
            damage.
          </p>
        ) : (
          <Notice>{plan.reason}.</Notice>
        )}
        <BombLoads
          unit={unit}
          orders={load}
          disabled={false}
          onChange={(next) => setLoad({ ...load, ...next })}
        />
      </div>
    </Dialog>
  );
}

/** The order's button and its line in the orders menu, on the ground only. */
export function TakeOffOrder({
  session,
  grid,
  unitId,
  disabled,
  onCommit,
}: ITakeOffOrderProps): React.ReactElement | null {
  const unit = session.currentState.units[unitId];
  if (!isLandedAircraft(unit)) return null;
  return (
    <BoardOrder
      id="take-off-vertical"
      label="Vertical Take-Off"
      disabled={disabled}
      dialog={(onClose) => (
        <TakeOffDialog
          session={session}
          grid={grid}
          unit={unit}
          onCommit={onCommit}
          onClose={onClose}
        />
      )}
    />
  );
}
