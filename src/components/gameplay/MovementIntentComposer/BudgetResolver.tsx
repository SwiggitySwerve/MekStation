/**
 * BudgetResolver
 *
 * Presents every Movement Budget that affords the composed intent, each with
 * its consequence lines (heat generated, attacker to-hit
 * modifier). The resolver NEVER auto-selects a mode — not even the cheapest —
 * because heat can be a strategic resource (TSM); mode choice is an explicit
 * player click that sets the pending mode, and an explicit Lock-In button
 * commits the whole composed sequence atomically. When exactly one budget
 * affords the intent it renders as Forced Mode (a single option that STILL
 * requires the explicit Lock-In). All heat / to-hit values originate from the
 * `selectBudgetOptions` selector — no UI-local math.
 *
 * Each option also states the mode's defensive evasion and own-attack cost,
 * and any piloting roll its route forecasts is listed under the modes (with
 * hex and target number when known) before a mode is picked or locked.
 * Each option's description states the route cost against the mode's
 * capacity. In the compact battle layout Lock In moves into the commit slot,
 * away from the mode rows, so a short cost, heat and roll summary of the
 * picked mode travels beside it and describes it.
 *
 * On the shared battle surface the modes are individual round effort stops in
 * natural effort order (`effortOrder`), picked by tap, by a reversible
 * left-right drag across the stops, or by arrow keys (`useEffortStops`).
 */

import React, { useId } from 'react';

import type { Facing, IBudgetOption } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { MovementType } from '@/types/gameplay';

import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { sortBudgetsByEffort } from './effortOrder';
import effortStyles from './EffortStops.module.css';
import { useLockInFocusReturn } from './lockInFocusReturn';
import { LockInSummary } from './LockInSummary';
import {
  describeConsequences,
  formatCheckWarning,
  formatConsequenceLine,
  signed,
} from './movementConsequences';
import { MovementSpeed } from './MovementSpeed';
import { useEffortStops } from './useEffortStops';

export interface BudgetResolverProps {
  /** The affordable budgets. */
  readonly affordableBudgets: readonly IBudgetOption[];
  /** The player's currently-highlighted mode (null until they pick one). */
  readonly pendingMode: MovementType | null;
  readonly finalFacing?: Facing | null;
  /**
   * `true` when Lock-In must be blocked despite an affordable budget existing —
   * the world-change recompose state (ledger over every budget).
   */
  readonly lockBlocked: boolean;
  /** Nothing composed: Lock-In needs no budget pick and commits Stationary. */
  readonly stationaryLockIn?: boolean;
  /** Pick (highlight) a mode — never auto-called; explicit player choice. */
  readonly onPickMode: (mode: MovementType) => void;
  /** Commit the composed sequence at `pendingMode` atomically. */
  readonly onLockIn: (mode: MovementType) => void;
  /**
   * Player-facing enablement hint rendered directly beside Lock In (what to
   * do next for it to enable). Null when Lock In is actionable.
   */
  readonly hint?: string | null;
  /**
   * Outcome notice for the last Lock In (e.g. a declined order). Announced
   * politely and shown in the hint slot in place of `hint`.
   */
  readonly feedback?: string | null;
}

function checksIdFor(baseId: string, mode: MovementType): string {
  return `${baseId}-${mode}-checks`;
}

/** `Route uses 4 of 5 MP.` — the route's cost against the mode's capacity. */
function describeRouteCost(budget: IBudgetOption): string {
  return `Route uses ${budget.ledgerMp} of ${budget.budgetMp} MP.`;
}

function BudgetOptionRow({
  budget,
  selected,
  forced,
  checksId,
  preview = false,
  onPickMode,
}: {
  readonly budget: IBudgetOption;
  readonly selected: boolean;
  readonly forced: boolean;
  /** Under a drag on the effort stops, before release picks it. */
  readonly preview?: boolean;
  /** Id of this mode's piloting-roll warning list, when it has one. */
  readonly checksId: string | undefined;
  readonly onPickMode: (mode: MovementType) => void;
}): React.ReactElement {
  const descriptionId = useId();
  const surface = useBattleSurface();
  const compact = surface !== null;
  const consequences = compact
    ? formatConsequenceLine(budget, 'Fire', 'Def')
    : formatConsequenceLine(budget);
  return (
    <>
      <button
        type="button"
        onClick={() => onPickMode(budget.mode)}
        data-testid={`budget-option-${budget.mode}`}
        data-budget-mode={budget.mode}
        title={surface ? consequences : undefined}
        data-budget-selected={selected ? 'true' : undefined}
        data-budget-forced={forced ? 'true' : undefined}
        data-effort-preview={preview ? 'true' : undefined}
        data-budget-heat={budget.heatGenerated}
        data-budget-to-hit={budget.attackerToHitModifier}
        data-budget-evasion={budget.evasion}
        data-budget-checks={checksId ? budget.checks?.length : undefined}
        aria-pressed={selected}
        aria-describedby={
          checksId ? `${descriptionId} ${checksId}` : descriptionId
        }
        aria-label={`${MOVEMENT_TYPE_LABEL[budget.mode]} budget ${budget.budgetMp} MP; heat +${budget.heatGenerated}; ${budget.mode === MovementType.Sprint ? 'no attacks' : `your fire ${signed(budget.attackerToHitModifier)}`}`}
        // Two tight lines (mode + MP, then heat + to-hit): 40px for fine
        // pointers, 44px for coarse ones.
        // The shared battle marks the selected mode with a ring.
        className={
          compact
            ? effortStyles.stop
            : `focus-visible:ring-tactical-primary flex min-h-11 flex-col items-start justify-center rounded-md border px-2.5 py-1 text-left text-xs leading-4 transition-colors focus-visible:ring-2 focus-visible:outline-none motion-reduce:transition-none pointer-fine:min-h-10 ${
                selected
                  ? 'border-tactical-primary bg-tactical-primary/10 text-tactical-text-strong'
                  : 'border-tactical-border bg-tactical-surface-raised text-tactical-text hover:border-tactical-primary/60 hover:bg-tactical-surface-hover'
              }`
        }
      >
        {compact && (
          <>
            <MovementSpeed budget={budget} />
            <span data-button-word aria-hidden="true">
              {MOVEMENT_TYPE_LABEL[budget.mode]}
            </span>
          </>
        )}
        <span
          className={
            compact ? 'sr-only' : 'flex items-center gap-1.5 font-semibold'
          }
        >
          {selected && (
            <AppIcon
              name="check"
              size="inline"
              className="text-tactical-primary"
            />
          )}
          {MOVEMENT_TYPE_LABEL[budget.mode]}
          <span
            className="text-tactical-text-muted font-normal tabular-nums"
            data-route-price
          >
            {budget.ledgerMp} of {budget.budgetMp} MP
          </span>
          {forced && (
            <span
              className="bg-tactical-warning/15 text-tactical-warning rounded px-1 text-[10px]"
              data-testid={`budget-forced-badge-${budget.mode}`}
            >
              Forced
            </span>
          )}
          {checksId && (
            <span
              className="bg-tactical-warning/15 text-tactical-warning rounded px-1 text-[10px]"
              data-testid={`budget-roll-badge-${budget.mode}`}
            >
              <AppIcon name="warning" size="inline" />
              {!compact && ' Roll'}
            </span>
          )}
        </span>
        <span
          className={
            compact
              ? 'sr-only'
              : 'text-tactical-text-secondary text-[11px] tabular-nums'
          }
          data-testid={`budget-consequences-${budget.mode}`}
        >
          {consequences}
        </span>
      </button>
      <span id={descriptionId} className="sr-only">
        {`${describeRouteCost(budget)} ${describeConsequences(budget)}`}
      </span>
    </>
  );
}

/** Per-mode piloting-roll warnings, visible before any mode is picked. */
function BudgetCheckWarnings({
  budgets,
  baseId,
  selected,
}: {
  readonly selected?: MovementType | null;
  readonly budgets: readonly IBudgetOption[];
  readonly baseId: string;
}): React.ReactElement | null {
  const withChecks = budgets.filter(
    (budget) => (budget.checks?.length ?? 0) > 0,
  );
  if (withChecks.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5" data-testid="movement-budget-checks">
      {withChecks.map((budget) => (
        <ul
          key={`budget-checks-${budget.mode}`}
          id={checksIdFor(baseId, budget.mode)}
          hidden={selected != null && selected !== budget.mode}
          data-testid={`budget-checks-${budget.mode}`}
          aria-label={`${MOVEMENT_TYPE_LABEL[budget.mode]} piloting rolls`}
          className="flex flex-col gap-0.5"
        >
          {(budget.checks ?? []).map((check, index) => (
            <li
              key={`budget-check-${budget.mode}-${index}`}
              data-testid={`budget-check-${budget.mode}-${index}`}
              data-check-reason-code={check.reasonCode}
              data-check-step={check.step}
              data-check-target-number={check.targetNumber}
              className="text-tactical-warning bg-tactical-warning/10 flex gap-1 rounded px-1.5 py-0.5 text-[11px] leading-4 break-words"
            >
              <AppIcon name="warning" size="inline" />
              <span className="min-w-0">
                {formatCheckWarning(budget, check)}
              </span>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

export function BudgetResolver({
  affordableBudgets,
  pendingMode,
  finalFacing,
  lockBlocked,
  stationaryLockIn = false,
  onPickMode,
  onLockIn,
  hint = null,
  feedback = null,
}: BudgetResolverProps): React.ReactElement {
  const forced = affordableBudgets.length === 1;
  const surface = useBattleSurface();
  const refusal =
    surface?.commandGate?.available === false
      ? surface.commandGate.reason
      : null;
  const lockInDisabled =
    refusal !== null ||
    lockBlocked ||
    (pendingMode === null && !stationaryLockIn);
  const hintId = useId();
  const feedbackId = useId();
  const checksBaseId = useId();
  const summaryId = useId();
  const visibleHint = feedback ? null : (refusal ?? hint);
  // An accepted keyboard Lock In unmounts this button; focus goes to the map.
  const lockInFocus = useLockInFocusReturn(feedback);
  const compact = Boolean(surface?.commit);
  const effortStops = surface !== null;
  const shownBudgets = effortStops
    ? sortBudgetsByEffort(affordableBudgets)
    : affordableBudgets;
  const effort = useEffortStops({
    modes: shownBudgets.map((budget) => budget.mode),
    pendingMode,
    onPickMode,
  });
  const summaryBudget =
    compact && !lockBlocked && !stationaryLockIn && pendingMode !== null
      ? affordableBudgets.find((budget) => budget.mode === pendingMode)
      : undefined;
  const lockInLabel = lockBlocked
    ? 'Lock in movement (blocked: no valid movement mode)'
    : stationaryLockIn
      ? 'Hold Position (lock in as Stationary)'
      : pendingMode === null
        ? 'Lock in movement (select a budget first)'
        : `Lock in movement at ${MOVEMENT_TYPE_LABEL[pendingMode]}`;
  const lockInDescribedBy =
    [
      summaryBudget ? (surface?.directSummaryId ?? summaryId) : null,
      feedback ? feedbackId : visibleHint ? hintId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div
      className="flex min-w-0 flex-col gap-1"
      data-testid="movement-budget-resolver"
      data-resolver-forced={forced ? 'true' : undefined}
      data-resolver-affordable-count={affordableBudgets.length}
      role="group"
      aria-label="Movement budget resolver"
    >
      <span className="text-tactical-text-muted text-[10px] font-semibold tracking-wider uppercase">
        Mode
      </span>
      {/* Modes and Lock In share one aligned row so the next choice and the
          commit sit together; Lock In wraps beneath only when narrow. */}
      <div
        className={
          effortStops
            ? effortStyles.track
            : 'flex flex-wrap items-stretch gap-1.5'
        }
        data-budget-options
        data-effort-stops={effortStops ? '' : undefined}
        data-effort-preview={effort.preview ?? undefined}
        {...(effortStops ? effort.trackProps : undefined)}
      >
        {affordableBudgets.length === 0 && (
          <span
            className="text-tactical-text-muted self-center text-xs"
            data-testid="movement-budget-resolver-none"
          >
            No mode can complete this order.
          </span>
        )}
        {shownBudgets.map((budget) => (
          <BudgetOptionRow
            key={`budget-${budget.mode}`}
            budget={budget}
            selected={pendingMode === budget.mode}
            forced={forced}
            preview={effort.preview === budget.mode}
            checksId={
              (budget.checks?.length ?? 0) > 0
                ? checksIdFor(checksBaseId, budget.mode)
                : undefined
            }
            onPickMode={onPickMode}
          />
        ))}
        <BattleOutlet into="commit">
          {summaryBudget && !surface?.directSummaryId && (
            <LockInSummary
              id={summaryId}
              budget={summaryBudget}
              facing={finalFacing}
              placement="orders"
            />
          )}
          <button
            type="button"
            disabled={lockInDisabled}
            onBlur={lockInFocus.onBlur}
            onClick={(event) => {
              lockInFocus.armFromClick(event);
              if (stationaryLockIn) onLockIn(MovementType.Stationary);
              else if (pendingMode !== null) onLockIn(pendingMode);
            }}
            data-testid="movement-lock-in-btn"
            data-lock-tone={
              lockInDisabled
                ? 'disabled'
                : stationaryLockIn
                  ? 'secondary'
                  : 'primary'
            }
            aria-disabled={lockInDisabled}
            aria-describedby={lockInDescribedBy}
            aria-label={lockInLabel}
            // A round button shows only the first word of a long name
            // (CompactBattle.module.css); the tooltip has all of it.
            title={
              surface?.holdFor && stationaryLockIn
                ? `Hold Position · ${surface.holdFor}`
                : effortStops
                  ? lockInLabel
                  : undefined
            }
            // Override the global button fade. A newly enabled commit must
            // show its actionable state on the same frame as the chosen mode.
            className={`focus-visible:ring-tactical-primary focus-visible:ring-offset-tactical-surface ml-auto inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border px-4 text-sm !font-semibold !transition-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none pointer-fine:min-h-10 ${
              lockInDisabled
                ? 'border-tactical-border bg-tactical-surface-raised/60 text-tactical-text-muted cursor-not-allowed'
                : stationaryLockIn
                  ? // One choice among others until a route is planned.
                    'border-tactical-border-strong bg-tactical-surface-raised text-tactical-text-strong hover:bg-tactical-surface-hover cursor-pointer'
                  : 'border-tactical-primary bg-tactical-primary text-tactical-surface hover:bg-tactical-primary-hover cursor-pointer'
            }`}
          >
            {effortStops && (
              <AppIcon
                name={stationaryLockIn ? 'pause' : 'check'}
                className="size-6"
              />
            )}
            <span data-commit-name>
              {stationaryLockIn ? (
                <>
                  Hold<span data-long-name> Position</span>
                </>
              ) : (
                'Lock In'
              )}
            </span>
          </button>
        </BattleOutlet>
      </div>
      <BattleOutlet into="checks">
        <BudgetCheckWarnings
          budgets={affordableBudgets}
          baseId={checksBaseId}
          selected={effortStops ? pendingMode : null}
        />
      </BattleOutlet>
      {/* The enablement hint sits directly under Lock In and describes it. */}
      {visibleHint && (
        <span
          id={hintId}
          className="text-tactical-text-secondary text-[11px] leading-4"
          data-testid="movement-lock-in-hint"
        >
          {visibleHint}
        </span>
      )}
      {/* Always mounted so screen readers announce a new outcome; when empty
          it is sr-only (out of flow), so it adds no row or gap. */}
      <BattleOutlet into="feedback">
        <span
          id={feedbackId}
          role="status"
          aria-live="polite"
          className={
            feedback ? 'text-tactical-warning text-[11px] leading-4' : 'sr-only'
          }
          data-testid="movement-lock-in-feedback"
        >
          {feedback}
        </span>
      </BattleOutlet>
    </div>
  );
}
