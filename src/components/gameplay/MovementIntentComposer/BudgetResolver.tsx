/**
 * BudgetResolver (change `tactical-movement-intent-composer`, phase 4,
 * tactical-movement-intent capability, task 4.4).
 *
 * Presents every Movement Budget that affords the composed intent, each with
 * its consequence lines (heat generated per `movement-system`, attacker to-hit
 * modifier). The resolver NEVER auto-selects a mode — not even the cheapest —
 * because heat can be a strategic resource (TSM); mode choice is an explicit
 * player click that sets the pending mode, and an explicit Lock-In button
 * commits the whole composed sequence atomically. When exactly one budget
 * affords the intent it renders as Forced Mode (a single option that STILL
 * requires the explicit Lock-In). All heat / to-hit values originate from the
 * phase-1 `selectBudgetOptions` selector — no UI-local math.
 *
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-movement-intent/spec.md
 */

import React, { useId } from 'react';

import type { IBudgetOption } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';

export interface BudgetResolverProps {
  /** The affordable budgets (Live Intersection's affordable set). */
  readonly affordableBudgets: readonly IBudgetOption[];
  /** The player's currently-highlighted mode (null until they pick one). */
  readonly pendingMode: MovementType | null;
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

// "enemy to-hit +N" — the modifier applies to ENEMIES shooting at this
// unit (movement makes it harder to hit). The old "attacker to-hit" left
// ambiguous whose attacks it modified (re-audit DC-08).
function formatToHit(modifier: number): string {
  if (modifier === 0) return 'enemy to-hit +0';
  return `enemy to-hit ${modifier > 0 ? '+' : ''}${modifier}`;
}

function BudgetOptionRow({
  budget,
  selected,
  forced,
  onPickMode,
}: {
  readonly budget: IBudgetOption;
  readonly selected: boolean;
  readonly forced: boolean;
  readonly onPickMode: (mode: MovementType) => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={() => onPickMode(budget.mode)}
      data-testid={`budget-option-${budget.mode}`}
      data-budget-mode={budget.mode}
      data-budget-selected={selected ? 'true' : undefined}
      data-budget-forced={forced ? 'true' : undefined}
      data-budget-heat={budget.heatGenerated}
      data-budget-to-hit={budget.attackerToHitModifier}
      aria-pressed={selected}
      aria-label={`${MOVEMENT_TYPE_LABEL[budget.mode]} budget ${budget.budgetMp} MP; heat +${budget.heatGenerated}; ${formatToHit(budget.attackerToHitModifier)}`}
      // Two tight lines (mode + MP, then heat + to-hit): 40px for fine
      // pointers, 44px for coarse ones.
      // Selection is amber with a check glyph, never colour alone.
      className={`focus-visible:ring-tactical-primary flex min-h-11 flex-col items-start justify-center rounded-md border px-2.5 py-1 text-left text-xs leading-4 transition-colors focus-visible:ring-2 focus-visible:outline-none pointer-fine:min-h-10 ${
        selected
          ? 'border-tactical-primary bg-tactical-primary/10 text-tactical-text-strong'
          : 'border-tactical-border bg-tactical-surface-raised text-tactical-text hover:border-tactical-primary/60 hover:bg-tactical-surface-hover'
      }`}
    >
      <span className="flex items-center gap-1.5 font-semibold">
        {selected && (
          <span aria-hidden="true" className="text-tactical-primary">
            {'✓'}
          </span>
        )}
        {MOVEMENT_TYPE_LABEL[budget.mode]}
        <span className="text-tactical-text-muted font-normal tabular-nums">
          {budget.budgetMp} MP
        </span>
        {forced && (
          <span
            className="bg-tactical-warning/15 text-tactical-warning rounded px-1 text-[10px]"
            data-testid={`budget-forced-badge-${budget.mode}`}
          >
            Forced
          </span>
        )}
      </span>
      <span
        className="text-tactical-text-secondary text-[11px] tabular-nums"
        data-testid={`budget-consequences-${budget.mode}`}
      >
        {`Heat +${budget.heatGenerated} · ${formatToHit(budget.attackerToHitModifier)}`}
      </span>
    </button>
  );
}

export function BudgetResolver({
  affordableBudgets,
  pendingMode,
  lockBlocked,
  stationaryLockIn = false,
  onPickMode,
  onLockIn,
  hint = null,
  feedback = null,
}: BudgetResolverProps): React.ReactElement {
  const forced = affordableBudgets.length === 1;
  const lockInDisabled =
    lockBlocked || (pendingMode === null && !stationaryLockIn);
  const hintId = useId();
  const feedbackId = useId();
  const visibleHint = feedback ? null : hint;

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
      <div className="flex flex-wrap items-stretch gap-1.5">
        {affordableBudgets.length === 0 && (
          <span
            className="text-tactical-text-muted self-center text-xs"
            data-testid="movement-budget-resolver-none"
          >
            No mode can complete this order.
          </span>
        )}
        {affordableBudgets.map((budget) => (
          <BudgetOptionRow
            key={`budget-${budget.mode}`}
            budget={budget}
            selected={pendingMode === budget.mode}
            forced={forced}
            onPickMode={onPickMode}
          />
        ))}
        <button
          type="button"
          disabled={lockInDisabled}
          onClick={() => {
            if (lockBlocked) return;
            if (stationaryLockIn) onLockIn(MovementType.Stationary);
            else if (pendingMode !== null) onLockIn(pendingMode);
          }}
          data-testid="movement-lock-in-btn"
          data-lock-tone={lockInDisabled ? 'disabled' : 'primary'}
          aria-disabled={lockInDisabled}
          aria-describedby={
            feedback ? feedbackId : visibleHint ? hintId : undefined
          }
          aria-label={
            lockBlocked
              ? 'Lock in movement (blocked: no valid movement mode)'
              : stationaryLockIn
                ? 'Hold position (lock in as Stationary)'
                : pendingMode === null
                  ? 'Lock in movement (select a budget first)'
                  : `Lock in movement at ${MOVEMENT_TYPE_LABEL[pendingMode]}`
          }
          // Disabled state keeps BUTTON chrome (border + fill) so it reads as
          // a disabled control, not stray dim text (re-audit VD-03/A11Y-R8).
          className={`focus-visible:ring-tactical-primary focus-visible:ring-offset-tactical-surface ml-auto min-h-11 shrink-0 rounded-md border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none pointer-fine:min-h-10 ${
            lockInDisabled
              ? 'border-tactical-border bg-tactical-surface-raised/60 text-tactical-text-muted cursor-not-allowed'
              : 'border-tactical-primary bg-tactical-primary text-tactical-surface hover:bg-tactical-primary-hover cursor-pointer'
          }`}
        >
          {stationaryLockIn ? 'Hold position' : 'Lock In'}
        </button>
      </div>
      {/* The enablement hint sits directly under Lock In and describes it
          (re-audit VD-03/UXF-03). */}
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
    </div>
  );
}

export default BudgetResolver;
