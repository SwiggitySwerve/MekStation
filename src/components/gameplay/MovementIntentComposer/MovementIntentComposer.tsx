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
 * The map supplies the checked options for this draft. Lock In commits the
 * chosen mode, clearing the draft only when the session accepts the order.
 * This panel owns posture shortcuts. The map owns waypoints and Backspace.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type { IMovementIntentState, PostureActionType } from '@/types/gameplay';

import {
  draftRefusal,
  intentToMovementDeclaration,
  isProneTurnItem,
  selectBudgetOptions,
  selectLedgerTotalMp,
  selectLedgerTotalMpForMode,
  selectSameHexTurn,
  turnsWhileProne,
} from '@/lib/battle-session/planning/movementIntent';
import {
  useGameplaySelector,
  useBattleDraftStore,
} from '@/stores/useGameplayStore';
import { MovementType } from '@/types/gameplay';
import { shakeOffSwarmOffer } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import {
  backwardCapability,
  canWalkBackwards,
} from '@/utils/gameplay/movement/backwardMove';

import type { IMovementComposerContext } from './composer.types';

import { CargoOrders } from '../CargoOrders';
import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { MapMenuOrders } from '../compactBattle/MapMenu';
import {
  isOneShotShortcutBlocked,
  postureActionForKey,
} from '../help/tacticalShortcuts';
import { WALK_BACKWARDS_LABEL } from '../movementTypeLabels';
import { ShakeOffSwarmOrder } from '../ShakeOffSwarmOrder';
import { BudgetResolver } from './BudgetResolver';
import { buildCostLedgerRows, CostLedger } from './CostLedger';
import { movementDecision, type ComposerNextStep } from './movementDecision';
import { posturePrice, PosturePalette } from './PosturePalette';
import { buildPosturePaletteEntries } from './posturePaletteSource';
import { StandAgain } from './StandAgain';

function lockInHint(
  step: ComposerNextStep,
  turningInPlace: boolean,
): string | null {
  switch (step) {
    case 'recompose':
      return 'Change the route or remove an order to continue.';
    case 'plot-or-stay':
      return 'Hold position to stay stationary with no movement heat, or choose a path, facing or posture.';
    case 'choose-mode':
      return turningInPlace
        ? 'Choose a ground mode. A destination replaces this turn.'
        : 'Choose a budget, then lock in.';
    case 'lock-in':
      return turningInPlace
        ? 'Lock in to turn here. A destination replaces this turn.'
        : null;
  }
}

export interface MovementIntentComposerProps {
  readonly context: IMovementComposerContext;
}

// The draft lives in memory only, so it is "kept", not "saved". No engine
// detail or coordinates: under fog the reason itself can leak hidden units.
const DECLINED_LOCK_IN_FEEDBACK =
  'Move declined. Your draft is kept. Adjust the route and try again.';

/** The draft (by `items` identity) and unit a declined Lock-In left behind. */
interface IDeclinedLockIn {
  readonly items: IMovementIntentState['items'];
  readonly unitId: string | undefined;
}

const IMPLICIT_HULL_DOWN_EXIT_ROW = {
  id: 'implicit-hull-down-exit',
  label: 'Exit Hull Down',
} as const;

/** A unit that stays prone pays no stand: only MP it used before a fall. */
const USED_BEFORE_FALL_ROW = {
  id: 'used-before-fall',
  label: 'Used Before Fall',
} as const;

/** A vehicle moving on after a sideslip: the MP its move had used. */
const USED_BEFORE_SIDESLIP_ROW = {
  id: 'used-before-sideslip',
  label: 'Used Before Sideslip',
} as const;

/** A unit still up after a mine: the MP its move had used. */
const USED_BEFORE_MINE_ROW = {
  id: 'used-before-mine',
  label: 'Used Over The Mine',
} as const;

const USED_BEFORE_FIND_ROW = {
  id: 'used-before-find',
  label: 'Used Finding Mines',
} as const;

const IMPLICIT_STAND_UP_ROW = {
  id: 'implicit-stand-up',
  label: 'Stand Up',
} as const;

export function MovementIntentComposer({
  context,
}: MovementIntentComposerProps): React.ReactElement | null {
  const surface = useBattleSurface();
  const remote = !!surface?.serverMode;
  const blocked = surface?.commandGate?.available === false;
  const draftStore = useBattleDraftStore();
  const movementIntent = useGameplaySelector((state) => state.movementIntent);
  const addPostureAction = useGameplaySelector(
    (state) => state.addPostureAction,
  );
  const removeIntentItem = useGameplaySelector(
    (state) => state.removeIntentItem,
  );
  const setBackward = useGameplaySelector((state) => state.setBackward);
  const lockIn = useGameplaySelector((state) => state.lockIn);
  const commitComposedMovement = useGameplaySelector(
    (state) => state.commitComposedMovement,
  );

  const standaloneChoice = useState<MovementType | null>(null);
  const [pendingMode, setPendingMode] = context.choice ?? standaloneChoice;
  const [declinedLockIn, setDeclinedLockIn] = useState<IDeclinedLockIn | null>(
    null,
  );

  const {
    active,
    capability,
    unit,
    movementHeatProfile,
    environmentalConditions,
    session,
    hasJustStood,
  } = context;

  // In a game, use the exact same verdict the map computed for this draft.
  // Standalone previews without a board can only compare costs against MP.
  const budgetOptions = useMemo(() => {
    if (context.budgetOptions) return context.budgetOptions;
    if (!capability || !unit) return [];
    return selectBudgetOptions(movementIntent, {
      capability: movementIntent.backward
        ? backwardCapability(capability, session?.config.optionalRules)
        : capability,
      currentHeat: unit.heat,
      movementHeatProfile,
      environmentalConditions,
      unit,
      unitId: unit.id,
      session,
      hasJustStood,
    });
  }, [
    context.budgetOptions,
    movementIntent,
    capability,
    unit,
    movementHeatProfile,
    environmentalConditions,
    session,
    hasJustStood,
  ]);

  // `pendingMode` is what the player picked; `effectivePendingMode` is that pick
  // while the draft can pay for it. Lock-In only sees the second, so undoing an
  // edit that cost too much brings the pick back.
  const {
    affordableBudgets,
    preview,
    effectivePendingMode,
    stationaryLockIn,
    overEveryBudget,
    nextStep,
  } = useMemo(
    () =>
      movementDecision(movementIntent.items.length, budgetOptions, pendingMode),
    [movementIntent.items.length, budgetOptions, pendingMode],
  );

  // The ledger prices the budget being composed for: the picked mode, else a
  // Forced Mode, else ground (Walk). Totals and rows come from the budget
  // owner (`ledgerMp`, `selectLedgerTotalMpForMode`), never local pricing.
  const ledgerMode = preview?.mode ?? MovementType.Walk;
  const ledgerBudget =
    budgetOptions.find((budget) => budget.mode === ledgerMode) ??
    budgetOptions.find((budget) => budget.mode === MovementType.Walk);
  const ledgerModeTotal = ledgerBudget
    ? selectLedgerTotalMpForMode(movementIntent, ledgerBudget.mode)
    : selectLedgerTotalMp(movementIntent);

  // Retained standing MP paid earlier in this Movement phase: the part of
  // the budget's total not composed here, so total, rows, and chips never
  // drift or double-charge.
  const retainedStandingCost = ledgerBudget
    ? Math.max(0, ledgerBudget.ledgerMp - ledgerModeTotal)
    : 0;
  const ledgerTotalMp = ledgerModeTotal + retainedStandingCost;
  const jumpLedger = ledgerBudget?.mode === MovementType.Jump;

  // Live Intersection: the highest remaining MP across still-affordable budgets
  // gates the posture palette (an action costing more than this fits nowhere).
  // A new non-Evade posture replaces any drafted non-Evade posture, so its MP
  // is not double-charged against replacement options.
  const draftedNonEvadeMp = movementIntent.items.reduce(
    (sum, item) =>
      item.kind === 'posture' && item.action !== 'EVADE'
        ? sum + item.mpCost
        : sum,
    0,
  );
  const bestRemainingMp = useMemo(
    () =>
      affordableBudgets.reduce(
        (best, budget) =>
          Math.max(
            best,
            budget.budgetMp - Math.max(0, budget.ledgerMp - draftedNonEvadeMp),
          ),
        0,
      ),
    [affordableBudgets, draftedNonEvadeMp],
  );

  const draftedPostures = useMemo(
    () =>
      new Set(
        movementIntent.items
          .filter(
            (item): item is Extract<typeof item, { kind: 'posture' }> =>
              item.kind === 'posture',
          )
          .map((item) => item.action),
      ),
    [movementIntent.items],
  );

  const handleDropPosture = useCallback(
    (action: PostureActionType) => {
      const idx = movementIntent.items.findIndex(
        (item) => item.kind === 'posture' && item.action === action,
      );
      if (idx >= 0) removeIntentItem(idx);
    },
    [movementIntent.items, removeIntentItem],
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

  // Whoever gets on or off does so where the draft ends, or here.
  const cargoMode =
    effectivePendingMode ?? affordableBudgets[0]?.mode ?? MovementType.Walk;
  const cargoEnd =
    unit &&
    intentToMovementDeclaration(
      movementIntent,
      cargoMode,
      unit.position,
      unit.facing,
    )?.destination;

  // Say which order stands in the way of the draft.
  const postureRefusal = draftRefusal(movementIntent);
  const hasRoute = movementIntent.items.some(
    (item) => item.kind === 'locomotion' && item.legs.length > 0,
  );
  const blockedOrderHint = postureRefusal
    ? `${postureRefusal}. ${hasRoute ? 'Remove the route or the order.' : 'Remove an order to continue.'}`
    : null;

  const stayingProne = turnsWhileProne(movementIntent);
  const implicitStandingRow = stayingProne
    ? USED_BEFORE_FALL_ROW
    : unit?.hullDown && !unit.prone
      ? IMPLICIT_HULL_DOWN_EXIT_ROW
      : unit?.prone
        ? IMPLICIT_STAND_UP_ROW
        : !unit?.movingOnAfterFall
          ? undefined
          : unit.movingOnAfterFall.mine
            ? USED_BEFORE_MINE_ROW
            : unit.movingOnAfterFall.probe
              ? USED_BEFORE_FIND_ROW
              : unit.combatState?.kind === 'vehicle'
                ? USED_BEFORE_SIDESLIP_ROW
                : USED_BEFORE_FALL_ROW;

  const ledgerRows = useMemo(
    () =>
      buildCostLedgerRows(
        movementIntent,
        retainedStandingCost,
        implicitStandingRow,
        ledgerMode,
      ),
    [movementIntent, retainedStandingCost, implicitStandingRow, ledgerMode],
  );

  const handleAddPosture = useCallback(
    (action: PostureActionType, mpCost: number) => {
      addPostureAction(action, mpCost);
      // Its next step is the facing to turn to.
      if (action === 'TURN_PRONE' && !surface?.turning) {
        surface?.toggleTurning?.();
      }
    },
    [addPostureAction, surface],
  );

  // The picked mode may be one a backward walk does not have.
  const handleBackward = useCallback(
    (backward: boolean) => {
      setDeclinedLockIn(null);
      setPendingMode(null);
      setBackward(backward);
    },
    [setBackward, setPendingMode],
  );

  const handleLockIn = useCallback(
    (mode: MovementType) => {
      if (blocked || overEveryBudget) return;
      if (
        !stationaryLockIn &&
        !affordableBudgets.some((budget) => budget.mode === mode)
      ) {
        return;
      }
      const committedMode = stationaryLockIn ? MovementType.Stationary : mode;
      // A server refusal leaves the same activation editable. A new
      // authoritative activation supplies a fresh draft and clears the mode.
      if (remote) {
        commitComposedMovement(movementIntent, committedMode);
        return;
      }
      lockIn(committedMode);
      commitComposedMovement(movementIntent, committedMode);
      setPendingMode(null);
      // The commit is synchronous. Acceptance resets the draft; a decline
      // keeps its items and drops the lock; a commit that never reached the
      // engine leaves the lock in place (no outcome to report).
      const after = draftStore.getState().movementIntent;
      const declined = after.items.length > 0 && after.lockedMode === null;
      setDeclinedLockIn(
        declined ? { items: after.items, unitId: unit?.id } : null,
      );
    },
    [
      blocked,
      remote,
      overEveryBudget,
      stationaryLockIn,
      affordableBudgets,
      lockIn,
      draftStore,
      commitComposedMovement,
      setPendingMode,
      movementIntent,
      unit?.id,
    ],
  );

  const handlePickMode = useCallback(
    (mode: MovementType) => {
      setDeclinedLockIn(null);
      setPendingMode(mode);
    },
    [setPendingMode],
  );

  // Any edit replaces `items`, and a unit, phase or session change resets the
  // draft, so the notice only shows for the exact draft that was declined.
  const showDeclinedFeedback =
    declinedLockIn !== null &&
    declinedLockIn.items === movementIntent.items &&
    declinedLockIn.unitId === unit?.id;

  // Posture hotkeys (task 4.5), owned by `tacticalShortcuts` and disjoint from
  // the board's camera keys. Form fields, dialogs, chords, held keys and
  // already-handled events are ignored; only the LEGAL,
  // ENABLED posture bound to the key fires — a disabled/absent posture is a
  // no-op so a hotkey can never smuggle in an unaffordable action.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isOneShotShortcutBlocked(event)) return;
      const action = postureActionForKey(event.key);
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

  const onBackward =
    capability && canWalkBackwards(capability) ? handleBackward : undefined;
  const cargoOrders = session && unit && (
    <CargoOrders
      session={session}
      unitId={unit.id}
      to={cargoEnd ?? unit.position}
      driveMp={ledgerTotalMp}
      capabilityOf={(id) => context.capabilityOf?.(id) ?? null}
      commandedBy={context.commandedBy}
      disabled={blocked || overEveryBudget}
      onOrder={(cargo) =>
        commitComposedMovement(movementIntent, cargoMode, { cargo })
      }
    />
  );

  return (
    // Compact dock row: posture | cost | mode + Lock In. The dock is
    // PRIMARY-ACTION chrome, not FOCUS, so the row targets ~120-155px at
    // 1280-1920 wide; the posture list and ledger rows are bounded scroll
    // regions so they can never push the resolver or the board offscreen.
    // Below `lg` the sections stack (posture and cost side by side from `sm`,
    // the resolver spanning full width) in the same DOM / tab order.
    <div
      className="text-tactical-text lg:divide-tactical-border grid w-full min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1.35fr)] lg:gap-0 lg:divide-x"
      data-testid="movement-intent-composer"
      data-composer-layout="compact-row"
      data-composer-next-step={nextStep}
      role="group"
      aria-label="Movement intent composer"
    >
      <MapMenuOrders
        items={[
          ...(onBackward
            ? [
                {
                  id: 'walk-backwards',
                  label: movementIntent.backward
                    ? 'Walk Forwards'
                    : WALK_BACKWARDS_LABEL,
                  run: () => onBackward(!movementIntent.backward),
                },
              ]
            : []),
          ...postureEntries
            .filter((entry) => !entry.disabled)
            .map((entry) => ({
              id: `posture.${entry.action}`,
              label: entry.label,
              detail: posturePrice(entry),
              run: () => handleAddPosture(entry.action, entry.mpCost),
            })),
        ]}
      />
      {movementIntent.items.length === 0 && (
        <StandAgain
          context={context}
          entries={postureEntries}
          onAddPosture={handleAddPosture}
        />
      )}
      {/* The board shows these with the order sheet closed too. */}
      {surface && cargoOrders}
      <BattleOutlet into="posture">
        <div className="min-w-0 lg:pr-4">
          <PosturePalette
            entries={postureEntries}
            draftedActions={draftedPostures}
            onAddPosture={handleAddPosture}
            onDropPosture={handleDropPosture}
            onDropProneTurn={
              stayingProne
                ? () =>
                    removeIntentItem(
                      movementIntent.items.findIndex(isProneTurnItem),
                    )
                : undefined
            }
            backward={movementIntent.backward === true}
            onBackward={onBackward}
          />
          <ShakeOffSwarmOrder
            offer={
              session && unit
                ? shakeOffSwarmOffer(session, unit.id, capability)
                : null
            }
            disabled={blocked}
            onOrder={() =>
              commitComposedMovement(movementIntent, MovementType.Run, {
                shakeOffSwarm: true,
              })
            }
          />
          {!surface && cargoOrders}
        </div>
      </BattleOutlet>
      <BattleOutlet into="ledger">
        <div className="min-w-0 lg:px-4">
          <CostLedger
            rows={ledgerRows}
            ledgerTotalMp={ledgerTotalMp}
            totalLabel={jumpLedger ? 'Jump total' : undefined}
            jumpLandingMp={ledgerBudget?.jumpLandingMp}
            budgetOptions={budgetOptions}
            overEveryBudget={overEveryBudget}
            onRemoveRow={removeIntentItem}
          />
        </div>
      </BattleOutlet>
      <div className="min-w-0 sm:col-span-2 lg:col-span-1 lg:pl-4">
        <BudgetResolver
          affordableBudgets={affordableBudgets}
          pendingMode={effectivePendingMode}
          finalFacing={context.finalFacing}
          lockBlocked={overEveryBudget}
          stationaryLockIn={stationaryLockIn}
          hint={
            stayingProne && !selectSameHexTurn(movementIntent)
              ? 'Pick a new facing to turn while prone.'
              : ((overEveryBudget ? blockedOrderHint : null) ??
                lockInHint(
                  nextStep,
                  Boolean(selectSameHexTurn(movementIntent)),
                ))
          }
          feedback={showDeclinedFeedback ? DECLINED_LOCK_IN_FEEDBACK : null}
          onPickMode={handlePickMode}
          onLockIn={handleLockIn}
        />
      </div>
    </div>
  );
}
