/**
 * The landing of an aircraft in flight, drafted in the flight orders so that
 * the map shows its hexes. The roll and every refusal come from the engine's
 * `planLanding`, which the order asks as well.
 */
import React, { useMemo } from 'react';

import type { IGameSession, IHexGrid, IUnitGameState } from '@/types/gameplay';

import { Button, Notice } from '@/components/ui';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  planLanding,
  type LandingKind,
} from '@/utils/gameplay/aerospace/landing';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import { PhysicalAttackIntentArrow } from '../overlays/PhysicalAttackIntentArrow';

export const LANDING_LABELS: Record<LandingKind, string> = {
  runway: 'Land',
  vertical: 'Vertical Landing',
};

export function LandingOrder({
  session,
  grid,
  unit,
  kind,
  disabled,
  describedBy,
  onCommit,
  onBack,
}: {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unit: IUnitGameState;
  readonly kind: LandingKind;
  readonly disabled: boolean;
  readonly describedBy?: string;
  readonly onCommit: () => void;
  readonly onBack: () => void;
}): React.ReactElement {
  const plan = planLanding(session, unit, kind, grid);
  return (
    <>
      {plan.ok ? (
        <p data-testid="landing-roll">
          {kind === 'vertical'
            ? 'Lands in its own hex. '
            : `Lands over the ${plan.strip.length} hexes ahead. `}
          Needs {Math.max(2, plan.targetNumber)}+ (
          {getTwoD6HitProbability(plan.targetNumber)}%). A miss costs 10 damage
          to the front for each point; it lands either way.
          {plan.gearHit && ' The ground here breaks the landing gear.'}
        </p>
      ) : (
        <Notice>{plan.reason}.</Notice>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          aria-describedby={describedBy}
          disabled={disabled || !plan.ok}
          onClick={onCommit}
        >
          {LANDING_LABELS[kind]}
        </Button>
        <Button type="button" disabled={disabled} onClick={onBack}>
          Back to Flight
        </Button>
      </div>
    </>
  );
}

/** The first thing in the way of the drafted landing, marked on the map. */
export function RunwayObstacleMark({
  session,
  unit,
}: {
  readonly session: IGameSession;
  /** The aircraft that waits for its orders. */
  readonly unit: IUnitGameState | null;
}): React.ReactElement | null {
  const landing = useGameplaySelector((state) => state.flightOrders?.landing);
  const hex = useMemo(() => {
    if (!unit || !landing) return undefined;
    const grid = createRecoveredGridFromSession(session);
    const plan = planLanding(session, unit, landing, grid);
    return plan.ok ? undefined : plan.obstacle?.hex;
  }, [session, unit, landing]);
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
