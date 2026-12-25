import React, { useMemo } from 'react';

import type {
  IGameSession,
  IHexCoordinate,
  IMovementCapability,
} from '@/types/gameplay';
import type { ICargoOrder } from '@/types/gameplay/CargoOrder';

import { Button } from '@/components/ui/Button';
import { passengersOf } from '@/utils/gameplay/gameState/passengerState';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import {
  cargoMpCost,
  cargoOffers,
} from '@/utils/gameplay/transport/cargoOrder';

interface ICargoOrdersProps {
  readonly session: IGameSession;
  readonly unitId: string;
  /** Where the drafted move ends; its own hex when none is drafted. */
  readonly to: IHexCoordinate;
  /** What the drafted move costs before anybody gets on. */
  readonly driveMp: number;
  readonly capabilityOf: (
    unitId: string,
  ) => IMovementCapability | null | undefined;
  readonly disabled?: boolean;
  readonly onOrder: (order: ICargoOrder) => void;
}

/**
 * Who gets on or off a vehicle at the end of its move. Renders nothing for a
 * unit that carries nobody or has nobody near.
 */
export function CargoOrders(
  props: ICargoOrdersProps,
): React.ReactElement | null {
  const carrier = props.session.currentState.units[props.unitId];
  return carrier?.troopRooms?.length ? <Offers {...props} /> : null;
}

function Offers({
  session,
  unitId,
  to,
  driveMp,
  capabilityOf,
  disabled,
  onOrder,
}: ICargoOrdersProps): React.ReactElement | null {
  const grid = useMemo(
    () => createRecoveredGridFromSession(session),
    [session],
  );
  const offers = cargoOffers(
    {
      session,
      unitId,
      to,
      grid,
      movementByUnit: { get: (id) => capabilityOf(id) ?? undefined },
    },
    driveMp,
  );
  const name = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? id;
  const aboard = passengersOf(session.currentState, unitId);
  if (offers.length === 0) return null;
  return (
    <div
      className="flex flex-wrap items-center gap-2"
      data-testid="cargo-orders"
    >
      {offers.map(({ order, refusal }) =>
        refusal ? null : (
          <Button
            key={`${order.kind}:${order.unitIds.join()}`}
            type="button"
            size="sm"
            className="min-h-11 sm:min-h-0"
            disabled={disabled}
            onClick={() => onOrder(order)}
          >
            {cargoLabel(order, name)}
          </Button>
        ),
      )}
      <div className="text-text-theme-secondary flex basis-full flex-col text-xs">
        {aboard.length > 0 && (
          <p>{`Aboard: ${aboard.map(({ unit }) => name(unit.id)).join(', ')}.`}</p>
        )}
        {offers.map(({ order, refusal }) =>
          refusal ? (
            <p key={order.unitIds.join()}>
              {`${order.unitIds.map(name).join(', ')}: ${refusal}.`}
            </p>
          ) : null,
        )}
      </div>
    </div>
  );
}

function cargoLabel(
  order: ICargoOrder,
  name: (unitId: string) => string,
): string {
  const who = order.unitIds.length > 1 ? 'All' : name(order.unitIds[0]);
  return order.kind === 'load'
    ? `Load ${who} (${cargoMpCost(order)} MP)`
    : `Unload ${who}`;
}
