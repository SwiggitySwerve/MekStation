/**
 * The orders of an aircraft in flight: velocity, altitude, turns and, for one
 * coming back, where it enters. It stands where the movement composer stands.
 * The draft is in the gameplay store, so the map shows the same path.
 */
import React, { useState } from 'react';

import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';

import {
  Button,
  Checkbox,
  IconButton,
  Notice,
  Select,
  Stepper,
} from '@/components/ui';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { plural } from '@/utils/formatting/plural';
import {
  BOMB_TYPES,
  bombBattleValue,
  bombCount,
  bombsOf,
  bombsInStores,
  bombsToLoad,
} from '@/utils/gameplay/aerospace/bombs';
import {
  MAX_ALTITUDE,
  SPHEROID_HEXES,
} from '@/utils/gameplay/aerospace/flight';

import { BOMB_LABELS } from '../bombTexts';
import { FACING_LABELS } from '../FacingPicker.model';
import {
  clampOrders,
  defaultOrders,
  entryChoices,
  flightPlan,
  steeringRefusal,
  turnHexes,
  velocityLimits,
  type IFlightSummary,
} from './flightOrders.model';

export interface IFlightOrdersProps {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unitId: string;
  /** While orders may not be given, such as before the server answers. */
  readonly disabled?: boolean;
  /** Names the text that says why the buttons are off. */
  readonly describedBy?: string;
  /**
   * Gives the order, or null to fly straight on. Without it the store's
   * `commitFlight` does.
   */
  readonly onCommit?: (orders: IAircraftOrders | null) => void;
}

/** A control under its drawn caption; the control names itself for readers. */
function Field({
  caption,
  children,
}: {
  readonly caption: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-0.5">
      <span aria-hidden="true" className="text-tactical-text-secondary text-xs">
        {caption}
      </span>
      {children}
    </div>
  );
}

/** Thrust, end altitude, the way off the map and whom the path flies over. */
function Summary({
  summary,
  leavesForGood,
}: {
  readonly summary: IFlightSummary;
  readonly leavesForGood: boolean;
}): React.ReactElement {
  const { thrust, safeThrust, maxThrust, strikes, passed } = summary;
  const { controlRolls, strainRolls } = summary;
  const aboveSafe = thrust > safeThrust;
  return (
    <>
      <p data-testid="flight-summary">
        Thrust {thrust} of {safeThrust} safe, {maxThrust} maximum.{' '}
        {summary.fuel &&
          `Burns ${summary.fuel.burnt} of ${summary.fuel.held} fuel. `}
        Ends at altitude {summary.altitude}.
        {summary.leftMap &&
          (leavesForGood
            ? ' Leaves the battle at the end of the turn.'
            : ` Leaves the map, back in turn ${summary.returnTurn}.`)}
        {strikes.length > 0 && ` Can strike: ${strikes.join(', ')}.`}
        {passed && ` Flies over ${passed.names.join(', ')}. ${passed.reason}.`}
      </p>
      <Notice tone="warning">
        {(aboveSafe || controlRolls.length + strainRolls.length > 0) && (
          <>
            {aboveSafe && 'Above safe thrust. '}
            {strainRolls.length > 0 &&
              `Rolls during the flight: ${strainRolls.join('; ')}. `}
            {controlRolls.length > 0 &&
              `Control roll at the end of the turn: ${controlRolls.join(', ')}.`}
          </>
        )}
      </Notice>
    </>
  );
}

export function FlightOrders({
  session,
  grid,
  unitId,
  disabled = false,
  describedBy,
  onCommit,
}: IFlightOrdersProps): React.ReactElement | null {
  const draft = useGameplaySelector((state) => state.flightOrders);
  const setDraft = useGameplaySelector((state) => state.setFlightOrders);
  const commitFlight = useGameplaySelector((state) => state.commitFlight);
  const [turnAt, setTurnAt] = useState(0);
  const unit = session.currentState.units[unitId];
  if (!unit) return null;

  const commit =
    onCommit ??
    ((orders: IAircraftOrders | null) => commitFlight(unitId, orders));
  const passButton = (
    <Button
      type="button"
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => commit(null)}
    >
      Fly Straight On
    </Button>
  );
  const frame = (children: React.ReactNode) => (
    <div
      role="group"
      aria-label="Flight Orders"
      data-testid="flight-orders"
      className="text-tactical-text flex w-full min-w-0 basis-full flex-col gap-2 text-[13px]"
    >
      {children}
    </div>
  );

  const unsteerable = steeringRefusal(unit, grid);
  if (unsteerable)
    return frame(
      <>
        <p role="status">{unsteerable}.</p>
        <div className="flex gap-2">{passButton}</div>
      </>,
    );

  const orders = draft ?? defaultOrders(unit, grid);
  const change = (patch: Partial<IAircraftOrders>) =>
    setDraft(clampOrders({ ...orders, ...patch }));
  const plan = flightPlan(session, grid, unit, orders);
  const spheroid = orders.hexes !== undefined;
  const speeds = spheroid ? null : velocityLimits(unit, grid, orders);
  const legal = turnHexes(unit, grid, orders);
  // The chosen hex, or the next one at which a turn is accepted.
  const afterHexes = legal.find((hex) => hex >= turnAt) ?? legal.at(-1);
  const entries = orders.entry ? entryChoices(unit, grid) : [];
  const entry = entries.find(
    ({ position }) =>
      position.q === orders.entry?.position.q &&
      position.r === orders.entry?.position.r,
  );
  const leavesForGood = orders.leaveForGood === true;
  const bombPlaces = bombsToLoad(unit);
  const stores = bombsInStores(unit);
  const bombs = orders.bombs ?? { he: 0, cluster: 0 };
  // Stores name a later type only when they hold some.
  const bombTypes = BOMB_TYPES.filter((type) => !stores || type in stores);

  return frame(
    <>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        {speeds ? (
          <Field caption="Velocity">
            <Stepper
              label="Velocity"
              className="w-36"
              value={orders.velocity}
              min={speeds.min}
              max={speeds.max}
              disabled={disabled}
              onChange={(velocity) => change({ velocity })}
            />
          </Field>
        ) : (
          <Field caption="Hexes">
            <Stepper
              label="Hexes"
              className="w-36"
              value={orders.hexes ?? 0}
              min={0}
              max={SPHEROID_HEXES}
              disabled={disabled}
              onChange={(hexes) => change({ hexes })}
            />
          </Field>
        )}
        <Field caption="Altitude">
          <Stepper
            label="Altitude"
            className="w-36"
            value={orders.altitude}
            min={1}
            max={MAX_ALTITUDE}
            disabled={disabled}
            onChange={(altitude) => change({ altitude })}
          />
        </Field>
        {afterHexes !== undefined && (
          <div className="flex flex-wrap items-end gap-2">
            <Field caption="Turn After">
              <Stepper
                label="Turn After"
                className="w-36"
                value={afterHexes}
                min={legal[0]}
                max={legal.at(-1)}
                disabled={disabled}
                onChange={(next) =>
                  setTurnAt(
                    (next > afterHexes
                      ? legal.find((hex) => hex >= next)
                      : [...legal].reverse().find((hex) => hex <= next)) ??
                      afterHexes,
                  )
                }
              />
            </Field>
            <div className="flex gap-2">
              {(['left', 'right'] as const).map((direction) => (
                <Button
                  key={direction}
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    change({
                      turns: [...orders.turns, { afterHexes, direction }],
                    })
                  }
                >
                  {direction === 'left' ? 'Turn Left' : 'Turn Right'}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>

      {orders.turns.length > 0 && (
        <ul aria-label="Ordered Turns" className="flex flex-wrap gap-2">
          {orders.turns.map((turn, index) => (
            <li
              key={index}
              className="border-tactical-border flex items-center gap-1 rounded-md border pl-2"
            >
              {turn.direction === 'left' ? 'Left' : 'Right'} after{' '}
              {plural(turn.afterHexes, 'hex', 'hexes')}
              <IconButton
                icon="close"
                label={`Remove Turn ${index + 1}`}
                disabled={disabled}
                onClick={() =>
                  change({
                    turns: orders.turns.filter((_, at) => at !== index),
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}

      {orders.entry && (
        <div className="flex flex-wrap gap-2">
          <Select
            label="Entry Hex"
            disabled={disabled}
            value={`${orders.entry.position.q},${orders.entry.position.r}`}
            options={entries.map(({ position: { q, r } }) => ({
              value: `${q},${r}`,
              label: `${q}, ${r}`,
            }))}
            onChange={(event) => {
              const next = entries.find(
                ({ position: { q, r } }) => `${q},${r}` === event.target.value,
              );
              const held = orders.entry?.facing;
              const facing =
                held !== undefined && next?.facings.includes(held)
                  ? held
                  : next?.facings[0];
              if (next && facing !== undefined)
                change({ entry: { position: next.position, facing } });
            }}
          />
          <Select
            label="Entry Facing"
            disabled={disabled}
            value={String(orders.entry.facing)}
            options={(entry?.facings ?? []).map((facing) => ({
              value: String(facing),
              label: FACING_LABELS[facing],
            }))}
            onChange={(event) => {
              const facing = entry?.facings.find(
                (each) => String(each) === event.target.value,
              );
              if (entry && facing !== undefined)
                change({ entry: { position: entry.position, facing } });
            }}
          />
        </div>
      )}

      {bombPlaces > 0 && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          {bombTypes.map((type) => (
            <Field key={type} caption={BOMB_LABELS[type]}>
              <Stepper
                label={BOMB_LABELS[type]}
                className="w-36"
                value={bombsOf(bombs, type)}
                min={0}
                max={Math.min(
                  bombsToLoad(unit, type),
                  bombPlaces - bombCount(bombs) + bombsOf(bombs, type),
                )}
                disabled={disabled}
                onChange={(count) =>
                  change({ bombs: { ...bombs, [type]: count } })
                }
              />
            </Field>
          ))}
          <p className="text-tactical-text-secondary text-xs">
            {bombCount(bombs)} of {bombPlaces} bombs aboard, loaded before this
            first flight only. Each 5 of them, or part of 5, cost 1 safe thrust.
            {bombCount(bombs) > 0 &&
              ` They add ${bombBattleValue(bombs)} to its Battle Value.`}
            {stores &&
              ` The company's stores hold ${bombTypes.map((type) => `${bombsOf(stores, type)} ${BOMB_LABELS[type]}`).join(', ')}.`}
          </p>
        </div>
      )}

      {plan.ok ? (
        <>
          <Summary summary={plan.summary} leavesForGood={leavesForGood} />
          {plan.summary.leftMap && (
            <Checkbox
              label="Leave For Good"
              checked={leavesForGood}
              disabled={disabled}
              onChange={(on) => change({ leaveForGood: on || undefined })}
            />
          )}
        </>
      ) : (
        <Notice>{plan.reason}.</Notice>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          aria-describedby={describedBy}
          disabled={disabled || !plan.ok}
          onClick={() => plan.ok && commit(plan.orders)}
        >
          Fly
        </Button>
        {passButton}
      </div>
    </>,
  );
}
