/**
 * Withdraw Control
 *
 * Unit-action control that lets a human player declare withdrawal for
 * an owned unit and choose the target map edge. Wires the
 * `InteractiveSession.declareWithdrawal(unitId, edge)` engine action
 * into a real user flow: the player picks an edge, clicks "Withdraw",
 * and the unit is then routed toward that edge and exits via the
 * existing `UnitRetreated` machinery.
 *
 * Withdrawal is a sticky, one-way declaration — once a unit is
 * withdrawing the control renders a non-interactive "Withdrawing"
 * badge instead of the picker (the player cannot cancel it).
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

// =============================================================================
// Types
// =============================================================================

/** The four map edges a unit can withdraw toward. */
export type WithdrawEdge = 'north' | 'south' | 'east' | 'west';

const WITHDRAW_EDGES: readonly WithdrawEdge[] = [
  'north',
  'south',
  'east',
  'west',
];

const IRREVERSIBLE_NOTE = 'Withdrawal cannot be cancelled once declared.';

export interface WithdrawControlProps {
  /** Unit this control declares withdrawal for. */
  readonly unitId: string;
  /**
   * Whether the unit has already declared (or been forced into)
   * withdrawal. When `true` the picker is replaced by a static badge.
   */
  readonly isWithdrawing: boolean;
  /** The map edge a withdrawing unit has to reach, named in the badge. */
  readonly edge?: WithdrawEdge;
  /**
   * Whether the control is interactive. `false` disables the picker
   * and button — e.g. the unit is destroyed, has already retreated, or
   * it is not the player's turn to act.
   */
  readonly enabled: boolean;
  /**
   * Declares withdrawal for `unitId` toward `edge`. Wired by the host
   * to `InteractiveSession.declareWithdrawal`.
   */
  readonly onDeclareWithdrawal: (unitId: string, edge: WithdrawEdge) => void;
  /** Optional className for layout overrides. */
  readonly className?: string;
}

// =============================================================================
// Component
// =============================================================================

/**
 * Renders an edge picker (radio-style segmented buttons) plus a
 * "Withdraw" action button. Once `isWithdrawing` is true, the control
 * collapses to a read-only "Withdrawing to {Edge} Edge" badge.
 */
export function WithdrawControl({
  unitId,
  isWithdrawing,
  edge,
  enabled,
  onDeclareWithdrawal,
  className = '',
}: WithdrawControlProps): React.ReactElement {
  const [selectedEdge, setSelectedEdge] = useState<WithdrawEdge>('north');
  const noteId = useId();

  const handleDeclare = useCallback(() => {
    if (!enabled || isWithdrawing) return;
    onDeclareWithdrawal(unitId, selectedEdge);
  }, [enabled, isWithdrawing, onDeclareWithdrawal, unitId, selectedEdge]);

  if (isWithdrawing) {
    return (
      <div
        className={`border-tactical-primary/40 flex h-9 items-center gap-2 rounded-md border px-2.5 text-[13px] ${className}`}
        data-testid="withdraw-control"
      >
        <span
          className="text-tactical-primary font-medium"
          data-testid="withdraw-status"
        >
          {edge ? (
            <>
              Withdrawing to <span className="capitalize">{edge}</span> Edge
            </>
          ) : (
            'Withdrawing'
          )}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col gap-2 ${className}`}
      data-testid="withdraw-control"
    >
      <span className="text-tactical-text-muted text-[10px] font-semibold tracking-[0.12em] uppercase">
        Withdraw toward
      </span>
      <div
        className="flex gap-1"
        role="radiogroup"
        aria-label="Withdrawal edge"
        data-testid="withdraw-edge-picker"
      >
        {WITHDRAW_EDGES.map((edge) => (
          <button
            key={edge}
            type="button"
            role="radio"
            aria-checked={selectedEdge === edge}
            disabled={!enabled}
            onClick={() => setSelectedEdge(edge)}
            data-testid={`withdraw-edge-${edge}`}
            className={`focus-visible:ring-tactical-primary/70 min-h-11 flex-1 rounded-md border px-2 text-xs font-medium capitalize transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 lg:pointer-fine:min-h-9 ${
              selectedEdge === edge
                ? 'border-tactical-primary/70 bg-tactical-primary/15 text-tactical-primary'
                : 'border-tactical-border bg-tactical-surface-raised text-tactical-text-secondary hover:border-tactical-border-strong'
            }`}
          >
            {edge}
          </button>
        ))}
      </div>
      <div className="border-tactical-border mt-1 flex flex-col gap-2 border-t pt-2.5">
        <p
          id={noteId}
          className="text-tactical-danger flex items-start gap-1.5 text-xs leading-snug"
          data-testid="withdraw-irreversible-note"
        >
          <AppIcon name="warning" size="inline" className="mt-px" />
          <span>{IRREVERSIBLE_NOTE}</span>
        </p>
        <button
          type="button"
          disabled={!enabled}
          onClick={handleDeclare}
          data-testid="withdraw-declare-button"
          aria-label={`Withdraw unit toward ${selectedEdge} edge`}
          aria-describedby={noteId}
          className="border-tactical-danger/80 bg-tactical-danger/20 text-tactical-danger hover:bg-tactical-danger/30 focus-visible:ring-tactical-primary/70 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-[13px] font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 lg:pointer-fine:min-h-9"
        >
          <AppIcon name="sign-out" size="inline" />
          <span>
            Withdraw <span className="capitalize">{selectedEdge}</span>
          </span>
        </button>
      </div>
    </div>
  );
}

export interface WithdrawDisclosureProps {
  readonly unitId: string;
  readonly onDeclareWithdrawal: (unitId: string, edge: WithdrawEdge) => void;
}

/**
 * Compact entry point for the dock: one quiet button that opens the edge
 * picker above the dock. Hosts render it only when withdrawal can be
 * declared, so it is never a dead control. Escape closes the picker and
 * returns focus to the button.
 */
export function WithdrawDisclosure({
  unitId,
  onDeclareWithdrawal,
}: WithdrawDisclosureProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Withdraw unit (choose an edge)"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (open && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
        }}
        className="border-tactical-warning/45 text-tactical-warning hover:border-tactical-warning/80 hover:bg-tactical-warning/10 focus-visible:ring-tactical-primary/70 aria-expanded:border-tactical-warning/80 aria-expanded:bg-tactical-warning/10 inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none lg:pointer-fine:min-h-9"
        data-testid="withdraw-disclosure-toggle"
      >
        <AppIcon name="sign-out" size="inline" />
        Withdraw…
      </button>
      <div
        id={panelId}
        role="group"
        aria-label="Declare withdrawal"
        data-testid="withdraw-disclosure"
        hidden={!open}
        className="border-tactical-border bg-tactical-surface absolute right-0 bottom-full z-30 mb-2 w-[min(18rem,calc(100vw-2rem))] rounded-lg border p-3 shadow-xl shadow-black/50"
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          setOpen(false);
          toggleRef.current?.focus();
        }}
      >
        <WithdrawControl
          unitId={unitId}
          isWithdrawing={false}
          enabled
          onDeclareWithdrawal={(id, edge) => {
            setOpen(false);
            onDeclareWithdrawal(id, edge);
          }}
        />
      </div>
    </div>
  );
}
