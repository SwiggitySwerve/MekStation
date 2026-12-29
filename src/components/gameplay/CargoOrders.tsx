import React, { useMemo } from 'react';

import type {
  IGameSession,
  IHexCoordinate,
  IMovementCapability,
} from '@/types/gameplay';
import type { ICargoOrder } from '@/types/gameplay/CargoOrder';

import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import {
  cargoMpCost,
  cargoOffers,
} from '@/utils/gameplay/transport/cargoOrder';
import { passengersOf } from '@/utils/gameplay/transport/passengers';

import { roundWording } from './battleLog/roundLabel';
import { BattleOutlet, useBattleSurface } from './compactBattle/BattleSurface';
import { BattleRow } from './compactBattle/BattleWindow';
import { MapMenuOrders } from './compactBattle/MapMenu';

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
  /** The teammate who commands a unit, where this player does not. */
  readonly commandedBy?: (unitId: string) => string | undefined;
  readonly disabled?: boolean;
  readonly onOrder: (order: ICargoOrder) => void;
}

/**
 * Who gets on or off a vehicle at the end of its move. The orders stand with
 * those of the unit's own gear, in view on the board; who is aboard and why
 * others stay behind is told with the move. Renders nothing for a unit that
 * carries nobody or has nobody near.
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
  commandedBy,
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
    commandedBy,
  );
  const name = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? id;
  const aboard = passengersOf(session.currentState, unitId);
  const surface = useBattleSurface();
  if (offers.length === 0) return null;
  const open = offers.flatMap(({ order, refusal }) =>
    refusal
      ? []
      : [
          {
            id: `cargo.${order.kind}.${order.unitIds.join()}`,
            label: cargoLabel(order, name),
            run: () => onOrder(order),
          },
        ],
  );
  const shown = (
    <>
      <BattleOutlet into="systems">
        {open.map(({ id, label, run }) => (
          <BattleRow key={id}>
            <button
              title={label}
              type="button"
              data-command-id={id}
              className="min-h-11 w-full text-left"
              disabled={disabled}
              onClick={run}
            >
              {label}
            </button>
          </BattleRow>
        ))}
      </BattleOutlet>
      <BattleOutlet into="posture">
        <div className="text-text-theme-secondary flex basis-full flex-col text-xs">
          {aboard.length > 0 && (
            <p>{`Aboard: ${aboard.map(({ unit }) => name(unit.id)).join(', ')}.`}</p>
          )}
          {offers.map(({ order, refusal }) =>
            refusal ? (
              <p key={order.unitIds.join()}>
                {`${order.unitIds.map(name).join(', ')}: ${roundWording(refusal)}.`}
              </p>
            ) : null,
          )}
        </div>
      </BattleOutlet>
    </>
  );
  return surface ? (
    <>
      <MapMenuOrders items={disabled ? [] : open} />
      {shown}
    </>
  ) : (
    <div className="flex flex-wrap items-center gap-2">{shown}</div>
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
