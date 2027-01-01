/**
 * The orders of an aircraft in flight: velocity, altitude, turns and, for one
 * coming back, where it enters. It stands where the movement composer stands.
 * The draft is in the gameplay store, so the map shows the same path.
 */
import React, { useState } from 'react';

import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';

import {
  BattleAction,
  BattleRow,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { plural } from '@/utils/formatting/plural';
import {
  MAX_ALTITUDE,
  SPHEROID_HEXES,
} from '@/utils/gameplay/aerospace/flight';

import {
  BattleSelect,
  BattleCheck,
  BattleCount,
} from '../compactBattle/BattleFields';
import { FACING_LABELS } from '../FacingPicker.model';
import { useNamedBoard } from '../HexMapDisplay/BoardDirections';
import { shownFacing } from '../HexMapDisplay/projection';
import { BombLoads, OrdnanceButton, ordnanceFor } from './BombLoads';
import { Field } from './Field';
import { FlightOptions } from './FlightOptions';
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
import { LandingButtons, RunwayPanel } from './RunwayOrders';
import { useFlightDraft } from './useFlightDraft';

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

/** Thrust, end altitude, the way off the map and whom the path flies over. */
function Summary({
  summary,
  leavesForGood,
  showAltitude,
}: {
  readonly summary: IFlightSummary;
  readonly leavesForGood: boolean;
  readonly showAltitude: boolean;
}): React.ReactElement {
  const { thrust, safeThrust, maxThrust, strikes, passed } = summary;
  const { controlRolls, strainRolls } = summary;
  const aboveSafe = thrust > safeThrust;
  return (
    <>
      <p data-testid="flight-summary">
        Thrust {thrust} · Safe {safeThrust} · Max {maxThrust}
        {showAltitude && (
          <>
            {' · '}
            <abbr title="Altitude">Alt</abbr> {summary.altitude}
          </>
        )}
        {summary.leftMap &&
          (leavesForGood
            ? ' · Exit'
            : ' · Back in round ' + summary.returnTurn)}
      </p>
      {summary.fuel && (
        <p>
          Burns {summary.fuel.burnt} of {summary.fuel.held} fuel.
        </p>
      )}
      {summary.leftMap && leavesForGood && (
        <p>Leaves the battle at the end of the round.</p>
      )}
      {strikes.length > 0 && <p>Can strike: {strikes.join(', ')}.</p>}
      {passed && (
        <p>
          Flies over {passed.names.join(', ')}. {passed.reason}.
        </p>
      )}
      {(aboveSafe || controlRolls.length + strainRolls.length > 0) && (
        <BattleRow role="alert" className="text-tactical-warning">
          <span>
            {aboveSafe && 'Above safe thrust. '}
            {strainRolls.length > 0 &&
              `Rolls during the flight: ${strainRolls.join('; ')}. `}
            {controlRolls.length > 0 &&
              `Control roll at the end of the round: ${controlRolls.join(', ')}.`}
          </span>
        </BattleRow>
      )}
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
  const unit = session.currentState.units[unitId];
  const draft = useFlightDraft(unit);
  const board = useNamedBoard();
  const setFlightOrders = useGameplaySelector((state) => state.setFlightOrders);
  const commitFlight = useGameplaySelector((state) => state.commitFlight);
  const [turnAt, setTurnAt] = useState(0);
  const [loading, setLoading] = useState<string | null>(null);
  const restore = React.useRef(false);
  const [altitudeVisible, setAltitudeVisible] = useState(false);
  const trackAltitude = React.useCallback((field: HTMLDivElement | null) => {
    if (!field || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setAltitudeVisible(entry.intersectionRatio === 1),
      { root: field.closest('[data-flight-options]'), threshold: 1 },
    );
    observer.observe(field);
    return () => observer.disconnect();
  }, []);
  if (!unit) return null;
  const setDraft = (orders: IAircraftOrders | null) =>
    setFlightOrders(orders && { unitId, orders });

  const commit =
    onCommit ??
    ((orders: IAircraftOrders | null) => commitFlight(unitId, orders));
  const passButton = (
    <BattleAction
      label="Fly Straight On"
      icon="arrow-up"
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => commit(null)}
    />
  );
  const frame = (children: React.ReactNode) => (
    <div
      role="group"
      aria-label="Flight Orders"
      data-testid="flight-orders"
      className="text-tactical-text flex w-full min-w-0 basis-full flex-col gap-2 text-sm"
    >
      {children}
    </div>
  );

  const unsteerable =
    draft?.landing || draft?.takeOff ? null : steeringRefusal(unit, grid);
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
  const load = !orders.landing && ordnanceFor(unit, orders);
  if (load && loading === unitId)
    return frame(
      <BombLoads
        unit={unit}
        orders={orders}
        load={load}
        disabled={disabled}
        onChange={(patch) =>
          orders.takeOff ? setDraft({ ...orders, ...patch }) : change(patch)
        }
        onFinish={() => {
          restore.current = true;
          setLoading(null);
        }}
      />,
    );
  const opener = load && (
    <OrdnanceButton
      label={load.label}
      restore={restore}
      onOpen={() => setLoading(unitId)}
    />
  );
  if (orders.landing || orders.takeOff)
    return frame(
      <>
        <RunwayPanel
          session={session}
          grid={grid}
          unit={unit}
          orders={orders}
          disabled={disabled}
          describedBy={describedBy}
          onChange={setDraft}
          onCommit={() => commit(orders)}
        />
        {opener}
      </>,
    );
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

  return frame(
    <>
      <FlightOptions>
        <div
          className="flex flex-wrap items-end gap-x-4 gap-y-2"
          data-flight-settings
        >
          {speeds ? (
            <Field caption="Velocity">
              <BattleCount
                hideLabel
                label="Velocity"
                value={orders.velocity}
                min={speeds.min}
                max={speeds.max}
                disabled={disabled}
                onChange={(velocity) => change({ velocity })}
              />
            </Field>
          ) : (
            <Field caption="Hexes">
              <BattleCount
                hideLabel
                label="Hexes"
                value={orders.hexes ?? 0}
                min={0}
                max={SPHEROID_HEXES}
                disabled={disabled}
                onChange={(hexes) => change({ hexes })}
              />
            </Field>
          )}
          <Field caption="Altitude" ref={trackAltitude}>
            <BattleCount
              hideLabel
              label="Altitude"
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
                <BattleCount
                  hideLabel
                  label="Turn After"
                  value={afterHexes}
                  min={legal[0]}
                  max={legal.at(-1) ?? afterHexes}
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
              <div className="flex gap-2" data-flight-turns>
                {(['left', 'right'] as const).map((direction) => (
                  <BattleAction
                    label={direction === 'left' ? 'Turn Left' : 'Turn Right'}
                    icon={direction === 'left' ? 'flight-left' : 'flight-right'}
                    key={direction}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      change({
                        turns: [...orders.turns, { afterHexes, direction }],
                      })
                    }
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {orders.turns.length > 0 && (
          <ul aria-label="Ordered Turns">
            {orders.turns.map((turn, index) => (
              <li key={index} className="flex items-center gap-1 pl-2">
                {turn.direction === 'left' ? 'Left' : 'Right'} after{' '}
                {plural(turn.afterHexes, 'hex', 'hexes')}
                <BattleAction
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
          <div>
            <BattleSelect
              label="Entry Hex"
              disabled={disabled}
              value={`${orders.entry.position.q},${orders.entry.position.r}`}
              options={entries.map(({ position: { q, r } }) => ({
                value: `${q},${r}`,
                label: `${q}, ${r}`,
              }))}
              onChange={(event) => {
                const next = entries.find(
                  ({ position: { q, r } }) =>
                    `${q},${r}` === event.target.value,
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
            <BattleSelect
              label="Entry Facing"
              disabled={disabled}
              value={String(orders.entry.facing)}
              options={(entry?.facings ?? []).map((facing) => ({
                value: String(facing),
                label: FACING_LABELS[shownFacing(facing, board)],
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

        {plan.ok && plan.summary.leftMap && (
          <BattleCheck
            label="Leave For Good"
            checked={leavesForGood}
            disabled={disabled}
            onChange={(on) => change({ leaveForGood: on || undefined })}
          />
        )}
        {opener}
      </FlightOptions>

      <div data-flight-outcome="">
        {plan.ok ? (
          <Summary
            summary={plan.summary}
            leavesForGood={leavesForGood}
            showAltitude={
              !altitudeVisible || plan.summary.altitude !== orders.altitude
            }
          />
        ) : (
          <BattleRow role="alert">{plan.reason}.</BattleRow>
        )}
      </div>
      <div className="flex flex-wrap gap-2" data-flight-actions>
        {passButton}
        <LandingButtons
          disabled={disabled}
          onChoose={(landing) => change({ landing })}
        />
        <BattleAction
          label="Fly"
          icon="aircraft"
          tone="primary"
          aria-describedby={describedBy}
          disabled={disabled || !plan.ok}
          onClick={() => plan.ok && commit(plan.orders)}
        />
      </div>
    </>,
  );
}
