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
 *  - a BudgetResolver (affordable modes with heat + to-hit consequence lines,
 *    Forced Mode, explicit Lock-In that never auto-picks).
 *
 * The price of a draft is on the map and in each speed. The map supplies the
 * checked options for this draft. Lock In commits the
 * chosen mode, clearing the draft only when the session accepts the order.
 * This panel owns posture shortcuts. The map owns waypoints and Backspace.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  IMovementIntentState,
  PostureActionType,
  TacticalActionHandler,
} from '@/types/gameplay';

import {
  intentToMovementDeclaration,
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
import { backwardCapability } from '@/utils/gameplay/movement/backwardMove';

import type { IMovementComposerContext } from './composer.types';

import { CargoOrders } from '../CargoOrders';
import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { MapMenuOrders } from '../compactBattle/MapMenu';
import {
  isOneShotShortcutBlocked,
  postureActionForKey,
} from '../help/tacticalShortcuts';
import { ShakeOffSwarmOrder } from '../ShakeOffSwarmOrder';
import { TunnelOrder } from '../TunnelOrder';
import { BudgetResolver } from './BudgetResolver';
import {
  draftRefusalText,
  movementDecision,
  type ComposerNextStep,
} from './movementDecision';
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
  /** Takes the orders of a battle that a server runs. */
  readonly onAction?: TacticalActionHandler;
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

export function MovementIntentComposer({
  context,
  onAction,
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
  const lockIn = useGameplaySelector((state) => state.lockIn);
  const handleAction = useGameplaySelector((state) => state.handleAction);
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
    refusal,
  } = useMemo(
    () =>
      movementDecision(
        movementIntent.items.length,
        budgetOptions,
        pendingMode,
        draftRefusalText(movementIntent, unit),
      ),
    [movementIntent, budgetOptions, pendingMode, unit],
  );

  // What the draft costs at the speed being composed for: the picked mode, else
  // a Forced Mode, else Walk. `ledgerMp` also has the standing MP paid earlier
  // in this phase.
  const pricedMode = preview?.mode ?? MovementType.Walk;
  const pricedBudget =
    budgetOptions.find((budget) => budget.mode === pricedMode) ??
    budgetOptions.find((budget) => budget.mode === MovementType.Walk);
  const draftMp = pricedBudget
    ? Math.max(
        selectLedgerTotalMpForMode(movementIntent, pricedBudget.mode),
        pricedBudget.ledgerMp,
      )
    : selectLedgerTotalMp(movementIntent);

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
      unit,
    )?.destination;

  const stayingProne = turnsWhileProne(movementIntent);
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

  const dropOf = (action: PostureActionType) => {
    const at = movementIntent.items.findIndex(
      (item) => item.kind === 'posture' && item.action === action,
    );
    return at < 0 ? undefined : () => removeIntentItem(at);
  };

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

  const cargoOrders = session && unit && (
    <CargoOrders
      session={session}
      unitId={unit.id}
      to={cargoEnd ?? unit.position}
      driveMp={draftMp}
      capabilityOf={(id) => context.capabilityOf?.(id) ?? null}
      commandedBy={context.commandedBy}
      disabled={blocked || overEveryBudget}
      onOrder={(cargo) =>
        commitComposedMovement(movementIntent, cargoMode, { cargo })
      }
    />
  );

  return (
    <div
      className="text-tactical-text w-full min-w-0"
      data-testid="movement-intent-composer"
      data-composer-next-step={nextStep}
      role="group"
      aria-label="Movement intent composer"
    >
      <MapMenuOrders
        items={[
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
        <StandAgain context={context} entries={postureEntries} />
      )}
      {/* The board shows these with the order sheet closed too. */}
      {cargoOrders}
      {session && unit && (
        <TunnelOrder
          session={session}
          unitId={unit.id}
          capability={capability}
          disabled={blocked}
          onEnter={(hex) =>
            (onAction ?? handleAction)('enter-tunnel', { unitId: unit.id, hex })
          }
        />
      )}
      <BattleOutlet into="posture">
        <div className="min-w-0">
          <PosturePalette
            entries={postureEntries}
            refusal={refusal}
            onAddPosture={handleAddPosture}
            dropOf={dropOf}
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
        </div>
      </BattleOutlet>
      <div className="min-w-0">
        <BudgetResolver
          affordableBudgets={affordableBudgets}
          pendingMode={effectivePendingMode}
          finalFacing={context.finalFacing}
          lockBlocked={overEveryBudget}
          blockedReason={refusal}
          stationaryLockIn={stationaryLockIn}
          hint={
            stayingProne && !selectSameHexTurn(movementIntent)
              ? 'Pick a new facing to turn while prone.'
              : (refusal ??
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
