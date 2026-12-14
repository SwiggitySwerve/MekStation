/**
 * MovementIntentComposer (change `tactical-movement-intent-composer`, phase 4,
 * tactical-movement-intent capability, tasks 4.1–4.5).
 *
 * The SOLE movement-composition surface on the tactical HUD (Single Movement
 * Authority). Hosted inside the `TacticalActionDock` (PRIMARY-ACTION zone), it
 * composes:
 *
 *  - a PosturePalette (legal posture actions with MP costs, Live-Intersection
 *    disabling with a non-color-only encoding),
 *  - a CostLedger (per-item rows + running total + per-budget affordability;
 *    world-change flags block Lock-In),
 *  - a BudgetResolver (affordable modes with heat + to-hit consequence lines,
 *    Forced Mode, explicit Lock-In that never auto-picks).
 *
 * It reads the `movementIntent` store slice + the phase-1 derived selectors
 * (`selectLedgerTotalMp`, `selectBudgetOptions`, `selectAffordableBudgets`) and
 * the phase-2 remaining-MP helper — EVERY MP / heat / to-hit value comes from
 * `movement-system` code paths. Lock-In records the explicit mode via `lockIn`
 * then commits the whole composed sequence atomically via `commitComposedMovement`
 * (which resets the composition). Posture hotkeys + Backspace pop live here
 * (task 4.5); waypoint placement + Backspace on the MAP is owned by phase 3.
 *
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-movement-intent/spec.md
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type { PostureActionType } from '@/types/gameplay';

import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  selectBudgetOptions,
  selectLedgerTotalMp,
  selectLedgerTotalMpForMode,
  type IBudgetProjectionContext,
} from '@/stores/useGameplayStore.movementIntent';
import { MovementType } from '@/types/gameplay';

import type { IMovementComposerContext } from './composer.types';

import { BudgetResolver } from './BudgetResolver';
import { buildCostLedgerRows, CostLedger } from './CostLedger';
import { PosturePalette } from './PosturePalette';
import { buildPosturePaletteEntries } from './posturePaletteSource';

export interface MovementIntentComposerProps {
  readonly context: IMovementComposerContext;
}

const IMPLICIT_HULL_DOWN_EXIT_ROW = {
  id: 'implicit-hull-down-exit',
  label: 'Exit Hull Down',
} as const;

const IMPLICIT_STAND_UP_ROW = {
  id: 'implicit-stand-up',
  label: 'Stand Up',
} as const;

/** Posture hotkeys — must not collide with facing (D = Rotate Right) etc. */
const POSTURE_HOTKEYS: Readonly<Record<string, PostureActionType>> = {
  e: 'EVADE',
  s: 'STAND_UP',
  c: 'CAREFUL_STAND',
  p: 'GO_PRONE',
  h: 'HULL_DOWN',
};

export function MovementIntentComposer({
  context,
}: MovementIntentComposerProps): React.ReactElement | null {
  const movementIntent = useGameplaySelector((state) => state.movementIntent);
  const addPostureAction = useGameplaySelector(
    (state) => state.addPostureAction,
  );
  const removeIntentItem = useGameplaySelector(
    (state) => state.removeIntentItem,
  );
  const lockIn = useGameplaySelector((state) => state.lockIn);
  const commitComposedMovement = useGameplaySelector(
    (state) => state.commitComposedMovement,
  );

  const [pendingMode, setPendingMode] = useState<MovementType | null>(null);

  const {
    active,
    capability,
    unit,
    movementHeatProfile,
    environmentalConditions,
    session,
    hasJustStood,
  } = context;

  const budgetContext = useMemo<IBudgetProjectionContext | null>(() => {
    if (!capability || !unit) return null;
    return {
      capability,
      currentHeat: unit.heat,
      movementHeatProfile,
      environmentalConditions,
      unit,
      unitId: unit.id,
      session,
      hasJustStood,
    };
  }, [
    capability,
    unit,
    movementHeatProfile,
    environmentalConditions,
    session,
    hasJustStood,
  ]);

  const budgetOptions = useMemo(
    () =>
      budgetContext ? selectBudgetOptions(movementIntent, budgetContext) : [],
    [movementIntent, budgetContext],
  );

  // Retained standing MP paid earlier in this Movement phase (sourced from the
  // single `selectBudgetOptions` owner so CostLedger total, rows, and chips
  // never drift or double-charge).
  const walkBudget = budgetOptions.find(
    (budget) => budget.mode === MovementType.Walk,
  );
  const retainedStandingCost = walkBudget
    ? Math.max(
        0,
        walkBudget.ledgerMp -
          selectLedgerTotalMpForMode(movementIntent, MovementType.Walk),
      )
    : 0;
  const ledgerTotalMp =
    selectLedgerTotalMp(movementIntent) + retainedStandingCost;

  const affordableBudgets = useMemo(
    () => budgetOptions.filter((budget) => budget.affordable),
    [budgetOptions],
  );

  // Live Intersection: the highest remaining MP across still-affordable budgets
  // gates the posture palette (an action costing more than this fits nowhere).
  const bestRemainingMp = useMemo(
    () =>
      affordableBudgets.reduce(
        (best, budget) => Math.max(best, budget.budgetMp - budget.ledgerMp),
        0,
      ),
    [affordableBudgets],
  );

  const postureEntries = useMemo(
    () =>
      buildPosturePaletteEntries({
        capability,
        commandContext: context.commandContext,
        bestRemainingMp,
      }),
    [capability, context.commandContext, bestRemainingMp],
  );

  const implicitStandingRow =
    unit?.hullDown && !unit.prone
      ? IMPLICIT_HULL_DOWN_EXIT_ROW
      : unit?.prone
        ? IMPLICIT_STAND_UP_ROW
        : undefined;

  const ledgerRows = useMemo(
    () =>
      buildCostLedgerRows(
        movementIntent,
        retainedStandingCost,
        implicitStandingRow,
      ),
    [movementIntent, retainedStandingCost, implicitStandingRow],
  );

  // World-change recompose state: the composed total exceeds every budget. The
  // ledger flags it and Lock-In is blocked until the player removes items.
  const overEveryBudget =
    movementIntent.items.length > 0 && affordableBudgets.length === 0;

  // Nothing composed: Lock-In commits a Stationary activation. Before, a 0 MP
  // unit (heat 20) could not lock in at all and End Phase stayed blocked (L0-04).
  // @spec openspec/specs/movement-system/spec.md (Stationary unit generates no movement heat)
  const stationaryLockIn = movementIntent.items.length === 0;

  // Synchronous validity projection: even before the cleanup effect runs after
  // a world change, a no-longer-affordable pending mode cannot enable Lock-In.
  const effectivePendingMode =
    pendingMode !== null &&
    affordableBudgets.some((budget) => budget.mode === pendingMode)
      ? pendingMode
      : null;

  // Keep the pending mode valid: if a world change makes it unaffordable, clear
  // it so Lock-In cannot fire against a stale choice (never re-pick for them).
  useEffect(() => {
    if (pendingMode !== null && effectivePendingMode === null) {
      setPendingMode(null);
    }
  }, [pendingMode, effectivePendingMode]);

  const handleAddPosture = useCallback(
    (action: PostureActionType, mpCost: number) => {
      addPostureAction(action, mpCost);
    },
    [addPostureAction],
  );

  const handleLockIn = useCallback(
    (mode: MovementType) => {
      if (overEveryBudget) return;
      if (
        !stationaryLockIn &&
        !affordableBudgets.some((budget) => budget.mode === mode)
      ) {
        return;
      }
      const committedMode = stationaryLockIn ? MovementType.Stationary : mode;
      lockIn(committedMode);
      commitComposedMovement(movementIntent, committedMode);
      setPendingMode(null);
    },
    [
      overEveryBudget,
      stationaryLockIn,
      affordableBudgets,
      lockIn,
      commitComposedMovement,
      movementIntent,
    ],
  );

  // Posture hotkeys (task 4.5). Ignored while typing in a field; only the LEGAL,
  // ENABLED posture bound to the key fires — a disabled/absent posture is a
  // no-op so a hotkey can never smuggle in an unaffordable action.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        target?.isContentEditable === true
      ) {
        return;
      }
      const action = POSTURE_HOTKEYS[event.key.toLowerCase()];
      if (!action) return;
      const entry = postureEntries.find(
        (candidate) => candidate.action === action,
      );
      if (!entry || entry.disabled) return;
      event.preventDefault();
      handleAddPosture(entry.action, entry.mpCost);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, postureEntries, handleAddPosture]);

  if (!active) return null;

  return (
    // Horizontal 3-panel band: the dock is PRIMARY-ACTION chrome, not FOCUS —
    // stacking the panels vertically tripled the dock height and squeezed the
    // hex map (FOCUS) to a sliver. Side-by-side panels use the dock's spare
    // width and keep the band compact; flex-wrap degrades to stacking only
    // when the viewport is genuinely too narrow.
    // `w-full` makes the band claim the dock's full row so the three columns
    // actually flex into the available width (without it the root sizes to
    // content and strands the right half of the band as dead space —
    // re-audit VD-03).
    <div
      className="flex w-full min-w-0 flex-wrap items-start gap-x-6 gap-y-3"
      data-testid="movement-intent-composer"
      role="group"
      aria-label="Movement intent composer"
    >
      <div className="min-w-52 flex-1">
        <PosturePalette
          entries={postureEntries}
          onAddPosture={handleAddPosture}
        />
      </div>
      <div className="min-w-64 flex-[2]">
        <CostLedger
          rows={ledgerRows}
          ledgerTotalMp={ledgerTotalMp}
          budgetOptions={budgetOptions}
          overEveryBudget={overEveryBudget}
          onRemoveRow={removeIntentItem}
        />
      </div>
      <div className="min-w-56 flex-1">
        <BudgetResolver
          affordableBudgets={affordableBudgets}
          pendingMode={effectivePendingMode}
          lockBlocked={overEveryBudget}
          stationaryLockIn={stationaryLockIn}
          // The enablement hint lives NEXT TO Lock In (re-audit VD-03/UXF-03:
          // it previously floated ~450px away in the dock's trailing region).
          hint={
            overEveryBudget
              ? 'Over budget — remove items.'
              : stationaryLockIn
                ? 'Lock In to stay stationary (no movement heat), or pick a path or posture.'
                : effectivePendingMode === null
                  ? 'Choose a budget, then lock in.'
                  : null
          }
          onPickMode={setPendingMode}
          onLockIn={handleLockIn}
        />
      </div>
    </div>
  );
}

export default MovementIntentComposer;
