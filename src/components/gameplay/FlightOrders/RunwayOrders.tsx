/**
 * The orders that take an aircraft from the air to the ground and back. They
 * are drafted like a flight, so the map shows the hexes they need. Every roll
 * and refusal comes from the engine's plans, which the order asks as well.
 */
import React, { useMemo } from 'react';

import type {
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';

import {
  BattleAction,
  BattleRow,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { planLanding } from '@/utils/gameplay/aerospace/landing';
import {
  isLandedAircraft,
  planRunwayTakeOff,
  planVerticalTakeOff,
  takeOffOrders,
} from '@/utils/gameplay/aerospace/takeOff';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { BoardButton } from '../BoardButton';
import { BattleOutlet } from '../compactBattle/BattleSurface';
import { MapMenuOrders } from '../compactBattle/MapMenu';
import { PhysicalAttackIntentArrow } from '../overlays/PhysicalAttackIntentArrow';
import { BombLoads } from './BombLoads';
import { useFlightDraft } from './useFlightDraft';

const KINDS = ['runway', 'vertical'] as const;
const LANDING_LABELS = { runway: 'Land', vertical: 'Vertical Landing' };
const TAKE_OFF_LABELS = { runway: 'Take Off', vertical: 'Vertical Take-Off' };

/** What the drafted order does and costs, or why it is refused. */
type Forecast =
  | { readonly ok: true; readonly text: string }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly obstacle?: { readonly hex: IHexCoordinate };
    };

const needs = (target: number): string =>
  `Needs ${Math.max(2, target)}+ (${getTwoD6HitProbability(target)}%).`;

function forecast(
  session: IGameSession,
  unit: IUnitGameState,
  orders: IAircraftOrders,
  grid: IHexGrid,
): Forecast {
  if (orders.landing) {
    const plan = planLanding(session, unit, orders.landing, grid);
    if (!plan.ok) return plan;
    const where =
      orders.landing === 'vertical'
        ? 'Lands in its own hex.'
        : `Lands over the ${plan.strip.length} hexes ahead.`;
    return {
      ok: true,
      text: `${where} ${needs(plan.targetNumber)} A miss costs 10 damage to the front for each point; it lands either way.${plan.gearHit ? ' The ground here breaks the landing gear.' : ''}`,
    };
  }
  if (orders.takeOff === 'runway') {
    const plan = planRunwayTakeOff(session, unit, orders, grid);
    return plan.ok
      ? {
          ok: true,
          text: `Takes off over the ${plan.strip.length} hexes ahead, without a roll.`,
        }
      : plan;
  }
  const plan = planVerticalTakeOff(unit, orders, grid);
  return plan.ok
    ? {
        ok: true,
        text: `${needs(plan.targetNumber)} A miss damages the landing gear; by 3 or more it can also stay down with 20 to 100 damage.`,
      }
    : plan;
}

/** The drafted landing or take-off, in place of the flight orders. */
export function RunwayPanel({
  session,
  grid,
  unit,
  orders,
  disabled,
  describedBy,
  onChange,
  onCommit,
}: {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unit: IUnitGameState;
  readonly orders: IAircraftOrders;
  readonly disabled: boolean;
  readonly describedBy?: string;
  /** The next draft; null for none, which gives the ground moves back. */
  readonly onChange: (orders: IAircraftOrders | null) => void;
  readonly onCommit: () => void;
}): React.ReactElement {
  const plan = forecast(session, unit, orders, grid);
  const { landing, takeOff = 'vertical', ...flight } = orders;
  return (
    <>
      {plan.ok ? (
        <p data-testid="runway-forecast">{plan.text}</p>
      ) : (
        <BattleRow role="alert">{plan.reason}.</BattleRow>
      )}
      <div className="flex flex-wrap gap-2">
        <BattleAction
          icon="check"
          tone="primary"
          label={landing ? LANDING_LABELS[landing] : TAKE_OFF_LABELS[takeOff]}
          aria-describedby={describedBy}
          disabled={disabled || !plan.ok}
          onClick={onCommit}
        />
        <BattleAction
          icon="arrow-left"
          label="Back"
          disabled={disabled}
          onClick={() => onChange(landing ? flight : null)}
        />
      </div>
      {!landing && (
        <BombLoads
          unit={unit}
          orders={orders}
          disabled={disabled}
          onChange={(load) => onChange({ ...orders, ...load })}
        />
      )}
    </>
  );
}

/** The two ways to land, among the flight orders. */
export function LandingButtons({
  disabled,
  onChoose,
}: {
  readonly disabled: boolean;
  readonly onChoose: (landing: NonNullable<IAircraftOrders['landing']>) => void;
}): React.ReactElement {
  return (
    <>
      {KINDS.map((kind) => (
        <BattleAction
          label={LANDING_LABELS[kind]}
          icon={kind === 'runway' ? 'landed' : 'arrow-down'}
          key={kind}
          type="button"
          disabled={disabled}
          onClick={() => onChoose(kind)}
        />
      ))}
    </>
  );
}

/** The two ways to take off, on the board and in the orders menu. */
export function TakeOffButtons({
  unit,
  disabled,
}: {
  readonly unit: IUnitGameState | null | undefined;
  readonly disabled: boolean;
}): React.ReactElement | null {
  const setFlightOrders = useGameplaySelector((state) => state.setFlightOrders);
  if (!unit || !isLandedAircraft(unit)) return null;
  const items = KINDS.map((kind) => ({
    id: `take-off-${kind}`,
    label: TAKE_OFF_LABELS[kind],
    run: () =>
      setFlightOrders({ unitId: unit.id, orders: takeOffOrders(kind) }),
  }));
  return (
    <>
      <BattleOutlet into="systems">
        {items.map(({ id, label, run }) => (
          <BoardButton
            key={id}
            id={id}
            label={label}
            disabled={disabled}
            onClick={run}
          />
        ))}
      </BattleOutlet>
      {!disabled && <MapMenuOrders items={items} />}
    </>
  );
}

/** The first thing in the way of the drafted runway, marked on the map. */
export function RunwayObstacleMark({
  session,
  unit,
}: {
  readonly session: IGameSession;
  /** The aircraft that waits for its orders. */
  readonly unit: IUnitGameState | null;
}): React.ReactElement | null {
  const draft = useFlightDraft(unit);
  const hex = useMemo(() => {
    if (!unit || !(draft?.landing ?? draft?.takeOff)) return undefined;
    const grid = createRecoveredGridFromSession(session);
    const plan = forecast(session, unit, draft, grid);
    return plan.ok ? undefined : plan.obstacle?.hex;
  }, [session, unit, draft]);
  return hex ? (
    <PhysicalAttackIntentArrow
      variant="push"
      from={hex}
      to={hex}
      pushDestination={hex}
      pushDestinationValid={false}
      testId="runway-obstacle"
    />
  ) : null;
}
