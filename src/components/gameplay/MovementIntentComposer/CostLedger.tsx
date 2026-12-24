/**
 * CostLedger (change `tactical-movement-intent-composer`, phase 4,
 * tactical-movement-intent capability, task 4.3).
 *
 * Lists every composed Intent Item with its MP cost and a running total,
 * evaluated against each candidate Movement Budget (Walk / Run / Jump MP as
 * modified by damage + heat, supplied by the phase-1 `selectBudgetOptions`
 * selector). Per-budget affordability columns show affordable / affordable-
 * exhausted (0 MP remaining) / over-budget. A world change that makes the
 * running total exceed a previously-affordable budget flags the ledger and, via
 * `overBudgetUnderEveryBudget`, blocks Lock-In (the resolver reads the same
 * signal). All MP values originate from `movement-system` — the ledger performs
 * no cost math beyond summing the rules-derived per-item costs into a total.
 */

import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { locomotionCostsForMode } from '@/lib/battle-session/planning/movementIntent.composition';
import {
  MovementType,
  type IBudgetOption,
  type IMovementIntentState,
} from '@/types/gameplay';

import { postureShortcutFor } from '../help/tacticalShortcuts';
import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';

export interface ICostLedgerRow {
  /** Stable key + composition index (for removal). */
  readonly index: number;
  /** Key for a derived row that shares its item's index (the final facing). */
  readonly id?: string;
  readonly label: string;
  readonly mpCost: number;
  /** `true` when this row can be removed (posture and Turn in Place rows). */
  readonly removable: boolean;
  /** Presentation kind: path rows carry the blue-cyan path accent. */
  readonly kind?: 'standing' | 'posture' | 'path' | 'facing';
}

export interface CostLedgerProps {
  readonly rows: readonly ICostLedgerRow[];
  readonly ledgerTotalMp: number;
  /** Label for the total; names the budget when it differs from ground. */
  readonly totalLabel?: string;
  readonly jumpLandingMp?: number;
  readonly budgetOptions: readonly IBudgetOption[];
  /**
   * `true` when the running total exceeds every budget — a world-change
   * recompose state. Flags the ledger and blocks Lock-In.
   */
  readonly overEveryBudget: boolean;
  readonly onRemoveRow: (index: number) => void;
}

/** The per-budget affordability state for the budget's own ledger total. */
function affordabilityFor(budget: IBudgetOption): {
  readonly state: string;
  readonly label: string;
} {
  const remaining = budget.budgetMp - budget.ledgerMp;
  if (remaining < 0) return { state: 'over', label: `over by ${-remaining}` };
  if (!budget.affordable) return { state: 'blocked', label: 'route blocked' };
  if (remaining === 0) return { state: 'exhausted', label: '0 left' };
  return { state: 'affordable', label: `${remaining} left` };
}

/**
 * Derive the ledger rows from the composed intent items. Posture rows are
 * individually removable; the single locomotion item renders one summary row
 * (the map's Waypoint Layer + pop affordance owns per-leg editing), plus a
 * row for the turn to a final facing picked past the path end. A locomotion
 * item with no legs is a same-hex turn and renders one removable
 * "Turn in Place" row.
 *
 * Use the selected budget's travel and turn charges for each path.
 */
export function buildCostLedgerRows(
  intent: IMovementIntentState,
  paidStandingMp = 0,
  standingRow?: { readonly id: string; readonly label: string },
  mode: MovementType = MovementType.Walk,
): readonly ICostLedgerRow[] {
  const rows: ICostLedgerRow[] = [];
  if (paidStandingMp > 0) {
    rows.push({
      index: -1,
      id: standingRow?.id ?? 'paid-stand-up',
      label: standingRow?.label ?? 'Stand Up (paid)',
      mpCost: paidStandingMp,
      removable: false,
      kind: 'standing',
    });
  }
  intent.items.forEach((item, index) => {
    if (item.kind === 'posture') {
      rows.push({
        index,
        label: postureShortcutFor(item.action).label,
        mpCost: item.mpCost,
        removable: true,
        kind: 'posture',
      });
      return;
    }
    const { travelMp, turnMp } = locomotionCostsForMode(item, mode);
    if (item.legs.length === 0) {
      // A drafted same-hex turn: no hexes, only the turn. Removing it
      // restores the start facing.
      rows.push({
        index,
        id: 'turn-in-place',
        label: 'Turn in Place',
        mpCost: turnMp,
        removable: true,
        kind: 'facing',
      });
      return;
    }
    const jumping = mode === MovementType.Jump;
    const backing = item.legs.filter((leg) => leg.backward).length;
    const legCount = `${item.legs.length} leg${item.legs.length === 1 ? '' : 's'}`;
    rows.push({
      index,
      label: jumping
        ? 'Jump'
        : `Move (${legCount}${backing ? `, ${backing} backward` : ''})`,
      mpCost: travelMp,
      removable: false,
      kind: 'path',
    });
    if ((item.finalFacingMpCost ?? 0) > 0) {
      rows.push({
        index,
        id: 'final-facing',
        // Jumps turn free, so only the Walk and Run budgets pay this row.
        label: jumping
          ? 'Turn to Facing (free on Jump)'
          : 'Turn to Facing (Walk/Run)',
        mpCost: turnMp,
        removable: false,
        kind: 'facing',
      });
    }
  });
  return rows;
}

export function CostLedger({
  rows,
  ledgerTotalMp,
  totalLabel = 'Total',
  jumpLandingMp,
  budgetOptions,
  overEveryBudget,
  onRemoveRow,
}: CostLedgerProps): React.ReactElement {
  return (
    <div
      className="flex min-w-0 flex-col gap-1"
      data-testid="movement-cost-ledger"
      data-ledger-total={ledgerTotalMp}
      data-ledger-over-budget={overEveryBudget ? 'true' : undefined}
      role="table"
      aria-label="Movement cost ledger"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-tactical-text-muted text-[10px] font-semibold tracking-wider uppercase">
          Cost
        </span>
        {overEveryBudget && (
          <span
            className="bg-tactical-danger/15 text-tactical-danger rounded px-1.5 text-[11px] leading-5 font-semibold"
            data-testid="movement-cost-ledger-recompute-flag"
          >
            <AppIcon name="warning" size="inline" />
            {' No valid mode'}
          </span>
        )}
      </div>

      {/* Bounded item list: a long plotted path or a stack of postures
          scrolls here, so the total, budgets and the resolver never move
          offscreen. Focusable so keyboard users can scroll it. */}
      <div
        role="rowgroup"
        tabIndex={0}
        aria-label="Ledger items"
        data-testid="movement-cost-ledger-rows"
        className="focus-visible:ring-tactical-primary flex max-h-[5.5rem] flex-col overflow-y-auto rounded focus-visible:ring-1 focus-visible:outline-none pointer-fine:max-h-[3.75rem]"
      >
        {rows.length === 0 && (
          <span
            className="text-tactical-text-muted text-xs leading-5"
            data-testid="movement-cost-ledger-empty"
          >
            Compose posture actions and a path to build a turn.
          </span>
        )}
        {rows.map((row) => {
          const isPath = row.kind === 'path' || row.kind === 'facing';
          return (
            <div
              key={`ledger-row-${row.id ?? row.index}`}
              role="row"
              data-testid={`ledger-row-${row.id ?? row.index}`}
              data-ledger-row-mp={row.mpCost}
              data-ledger-row-kind={row.kind}
              className="flex min-h-5 items-center justify-between gap-2 text-xs leading-5"
            >
              <span className="text-tactical-text flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    isPath ? 'bg-tactical-allied' : 'bg-tactical-text-muted'
                  }`}
                />
                <span className="truncate">{row.label}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="text-tactical-text-secondary tabular-nums">
                  {row.mpCost} MP
                </span>
                {row.removable && (
                  <button
                    type="button"
                    onClick={() => onRemoveRow(row.index)}
                    data-testid={`ledger-row-remove-${row.index}`}
                    aria-label={`Remove ${row.label}`}
                    className="text-tactical-text-muted hover:bg-tactical-surface-hover hover:text-tactical-text focus-visible:ring-tactical-primary flex size-11 items-center justify-center rounded focus-visible:ring-1 focus-visible:outline-none pointer-fine:size-5"
                  >
                    <AppIcon name="close" size="inline" />
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>

      {/* Total and budgets share one line beneath the bounded rows. */}
      <div className="border-tactical-border flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-1">
        <div
          role="row"
          data-testid="movement-cost-ledger-total"
          className="text-tactical-text flex items-center gap-1.5 text-xs font-semibold"
        >
          <span>{jumpLandingMp !== undefined ? 'Jump route' : totalLabel}</span>
          <span className="tabular-nums">{ledgerTotalMp} MP</span>
          {jumpLandingMp !== undefined && (
            <span className="text-tactical-text-secondary tabular-nums">
              · Landing costs {jumpLandingMp} MP
            </span>
          )}
        </div>
        <div
          className="flex flex-wrap gap-1"
          data-testid="movement-cost-ledger-budgets"
        >
          {budgetOptions.map((budget) => {
            const affordability = affordabilityFor(budget);
            return (
              <span
                key={`ledger-budget-${budget.mode}`}
                data-testid={`ledger-budget-${budget.mode}`}
                data-budget-mp={budget.budgetMp}
                data-budget-affordability={affordability.state}
                className={`rounded px-1.5 text-[11px] leading-5 tabular-nums ${
                  affordability.state === 'over' ||
                  affordability.state === 'blocked'
                    ? 'bg-tactical-danger/15 text-tactical-danger'
                    : affordability.state === 'exhausted'
                      ? 'bg-tactical-warning/15 text-tactical-warning'
                      : 'bg-tactical-surface-raised text-tactical-text-secondary'
                }`}
              >
                {`${MOVEMENT_TYPE_LABEL[budget.mode]} ${budget.budgetMp} (${affordability.label})`}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
