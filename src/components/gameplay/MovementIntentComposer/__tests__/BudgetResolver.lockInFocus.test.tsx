/**
 * Keyboard focus after Lock In. An accepted order unmounts the composer, and
 * the focused Lock In button goes with it, so focus fell to the page body.
 * A keyboard Lock In that succeeds now hands focus to the tactical map, the
 * same anchor the inspector returns focus to. A held Enter's repeats then land
 * on the map, where the turn rail ignores repeats. Pointer activation, a
 * declined order and focus the player already moved are left alone.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { IBudgetOption } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { BudgetResolver } from '../BudgetResolver';

const RUN: IBudgetOption = {
  mode: MovementType.Run,
  budgetMp: 6,
  ledgerMp: 4,
  affordable: true,
  heatGenerated: 2,
  attackerToHitModifier: 2,
};

const DECLINED = 'Move declined. Your draft is kept.';

type Outcome = 'accept' | 'decline' | 'pending';

/**
 * Accepting unmounts the resolver; declining keeps it with feedback; pending
 * (an order awaiting a server reply) keeps it with no feedback yet.
 */
function Harness({
  outcome,
  mapHidden = false,
}: {
  readonly outcome: Outcome;
  readonly mapHidden?: boolean;
}): React.ReactElement {
  const [mounted, setMounted] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  return (
    <>
      <div aria-hidden={mapHidden ? true : undefined}>
        <svg
          tabIndex={0}
          data-testid="hex-grid"
          aria-label="Tactical map battlefield"
        />
      </div>
      <button type="button" data-testid="elsewhere">
        Elsewhere
      </button>
      <button
        type="button"
        data-testid="unmount"
        onClick={() => setMounted(false)}
      >
        Unmount
      </button>
      {mounted && (
        <BudgetResolver
          affordableBudgets={[RUN]}
          pendingMode={MovementType.Run}
          lockBlocked={false}
          feedback={feedback}
          onPickMode={() => {}}
          onLockIn={() => {
            if (outcome === 'accept') setMounted(false);
            else if (outcome === 'decline') setFeedback(DECLINED);
          }}
        />
      )}
    </>
  );
}

/** Keyboard activation: focused button, click with `detail` 0. */
function keyboardLockIn(): void {
  const button = screen.getByTestId('movement-lock-in-btn');
  act(() => button.focus());
  fireEvent.click(button, { detail: 0 });
}

describe('BudgetResolver Lock In focus', () => {
  it('moves focus to the map after an accepted keyboard Lock In', () => {
    render(<Harness outcome="accept" />);
    keyboardLockIn();
    expect(screen.queryByTestId('movement-lock-in-btn')).toBeNull();
    expect(screen.getByTestId('hex-grid')).toHaveFocus();
  });

  it('does not move focus after a pointer Lock In', () => {
    render(<Harness outcome="accept" />);
    const button = screen.getByTestId('movement-lock-in-btn');
    act(() => button.focus());
    fireEvent.click(button, { detail: 1 });
    expect(screen.queryByTestId('movement-lock-in-btn')).toBeNull();
    expect(screen.getByTestId('hex-grid')).not.toHaveFocus();
  });

  it('keeps focus on Lock In when the order is declined', () => {
    render(<Harness outcome="decline" />);
    keyboardLockIn();
    expect(screen.getByTestId('movement-lock-in-feedback')).toHaveTextContent(
      DECLINED,
    );
    expect(screen.getByTestId('movement-lock-in-btn')).toHaveFocus();
  });

  it('does not move focus on a later unmount after a declined order', () => {
    render(<Harness outcome="decline" />);
    keyboardLockIn();
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.click(screen.getByTestId('unmount'));
    expect(screen.getByTestId('hex-grid')).not.toHaveFocus();
  });

  it('preserves focus the player moved before the composer closed', () => {
    render(<Harness outcome="decline" />);
    keyboardLockIn();
    act(() => screen.getByTestId('elsewhere').focus());
    fireEvent.click(screen.getByTestId('unmount'));
    expect(screen.getByTestId('elsewhere')).toHaveFocus();
  });

  it('moves focus to the map when a pending order is accepted later', () => {
    render(<Harness outcome="pending" />);
    keyboardLockIn();
    fireEvent.click(screen.getByTestId('unmount'));
    expect(screen.getByTestId('hex-grid')).toHaveFocus();
  });

  it('does not reclaim focus once the player tabbed away', () => {
    render(<Harness outcome="pending" />);
    keyboardLockIn();
    act(() => screen.getByTestId('elsewhere').focus());
    act(() => screen.getByTestId('elsewhere').blur());
    fireEvent.click(screen.getByTestId('unmount'));
    expect(screen.getByTestId('hex-grid')).not.toHaveFocus();
  });

  it('does not reclaim focus once the player used the pointer', () => {
    render(<Harness outcome="pending" />);
    keyboardLockIn();
    fireEvent.pointerDown(document.body);
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.click(screen.getByTestId('unmount'));
    expect(screen.getByTestId('hex-grid')).not.toHaveFocus();
  });

  it('leaves focus alone when the map is hidden', () => {
    render(<Harness outcome="accept" mapHidden />);
    keyboardLockIn();
    expect(screen.getByTestId('hex-grid')).not.toHaveFocus();
  });
});
