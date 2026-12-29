import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React, { useRef } from 'react';

import type { GmCombatRewindCommitResult } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GmCombatRewindPreviewResult } from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';

import { GmCombatRewindTransportError } from '@/lib/multiplayer/client/commitGmCombatRewind';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  GmRewindPreviewDialog,
  type GmRewindPreviewOutcome,
} from '../GmRewindPreviewDialog';

const PREVIEW: GmCombatRewindPreviewResult = {
  kind: 'preview',
  matchId: 'match-1',
  targetRevision: 3,
  priorHead: { branchId: 'root', revision: 7, effectiveGeneration: 1 },
  changedViewerIds: ['pid_host', 'pid_guest'],
  entries: [
    { artifactKind: 'checkpoint', artifactId: 'cp-1', sourceRevision: 5 },
  ],
};

const REFUSED: GmCombatRewindPreviewResult = {
  kind: 'refused',
  reason: 'campaign-receipt-delivered',
  detail:
    "A campaign has taken delivery of outcome 'outcome-9'; raw operator text",
};

const COMMITTED: GmCombatRewindCommitResult = {
  kind: 'committed',
  matchId: 'match-1',
  activatedBranchId: 'candidate-1',
  priorBranchId: 'root',
  effectiveGeneration: 2,
  invalidations: [
    { artifactKind: 'checkpoint', artifactId: 'cp-1', sourceRevision: 5 },
  ],
};

const COMMIT_REFUSED: GmCombatRewindCommitResult = {
  kind: 'refused',
  reason: 'campaign-receipt-delivered',
  detail: "A campaign has taken delivery of outcome 'outcome-9'",
};

const POINTS: readonly IGmRewindPoint[] = [
  {
    revision: 3,
    orderFirstRevision: 3,
    turn: 1,
    phase: GamePhase.Movement,
  },
  {
    revision: 6,
    orderFirstRevision: 4,
    turn: 2,
    phase: GamePhase.WeaponAttack,
  },
];

/**
 * A harness with a real opener and a real fallback target, because both
 * halves of the focus-restoration contract need a document to restore in.
 */
function Harness({
  outcome,
  onChoosePoint = jest.fn(),
  onConfirmRewind,
  onCancel = jest.fn(),
  onRetryPreview = jest.fn(),
  openerPresent = true,
  open = true,
  onSurfaceEvent,
}: {
  readonly outcome: GmRewindPreviewOutcome | null;
  readonly onConfirmRewind?: () => Promise<GmCombatRewindCommitResult>;
  readonly onChoosePoint?: (revision: number) => void;
  readonly onCancel?: () => void;
  readonly onRetryPreview?: () => void;
  readonly openerPresent?: boolean;
  readonly open?: boolean;
  /** Stands in for the panel and board handlers behind the dialog. */
  readonly onSurfaceEvent?: () => void;
}): React.ReactElement {
  const fallbackRef = useRef<HTMLElement | null>(null);
  return (
    <section
      ref={fallbackRef as React.RefObject<HTMLElement>}
      tabIndex={-1}
      data-testid="surface"
      onPointerDown={onSurfaceEvent}
      onClick={onSurfaceEvent}
      onKeyDown={onSurfaceEvent}
    >
      {openerPresent && (
        <button type="button" data-testid="opener">
          Preview rewind
        </button>
      )}
      {open && (
        <GmRewindPreviewDialog
          outcome={outcome}
          points={POINTS}
          events={[]}
          sideNames={{ [GameSide.Opponent]: 'Bravo' }}
          onChoosePoint={onChoosePoint}
          onCancel={onCancel}
          onRetryPreview={onRetryPreview}
          onConfirmRewind={onConfirmRewind}
          fallbackFocusRef={fallbackRef}
        />
      )}
    </section>
  );
}

describe('GmRewindPreviewDialog — the point to go back to', () => {
  it('offers the points by turn, newest first, with the newest chosen', () => {
    render(<Harness outcome={null} />);
    const select = screen.getByRole('combobox', { name: 'Go Back To' });
    expect(select).toHaveValue('6');
    expect(
      Array.from(select.querySelectorAll('optgroup')).map(({ label }) => label),
    ).toEqual(['Round 2', 'Round 1']);
  });

  it('says the chosen point in full on the picker', () => {
    render(<Harness outcome={null} />);
    const select = screen.getByRole('combobox', { name: 'Go Back To' });
    expect(select).toHaveAccessibleDescription(/^Round 2, /);
    fireEvent.change(select, { target: { value: '3' } });
    expect(select).toHaveAccessibleDescription('Round 1, Movement');
    expect(select.closest('label')).toHaveTextContent('Round 1, Movement');
    expect(select).not.toHaveClass('truncate');
  });

  it('asks for the effect of another point, and Try Again asks for it again', () => {
    const onChoosePoint = jest.fn();
    const onRetryPreview = jest.fn();
    render(
      <Harness
        outcome={REFUSED}
        onChoosePoint={onChoosePoint}
        onRetryPreview={onRetryPreview}
      />,
    );
    fireEvent.change(screen.getByTestId('gm-rewind-point'), {
      target: { value: '3' },
    });
    fireEvent.click(screen.getByTestId('gm-rewind-recovery'));
    expect(onChoosePoint.mock.calls).toEqual([[3], [3]]);
    expect(onRetryPreview).not.toHaveBeenCalled();
  });

  it('warns what players will remember and offers the point before the orders', () => {
    const onChoosePoint = jest.fn();
    render(
      <Harness
        onChoosePoint={onChoosePoint}
        onConfirmRewind={jest.fn()}
        outcome={{
          ...PREVIEW,
          targetRevision: 6,
          learned: [
            {
              side: GameSide.Opponent,
              units: [{ unitId: 'u1', then: null, now: 'identified' }],
              secrets: [
                {
                  kind: 'artillery',
                  unitId: 'u1',
                  hex: { q: 2, r: -1 },
                  given: {
                    sequence: 4,
                    turn: 2,
                    phase: GamePhase.WeaponAttack,
                  },
                },
              ],
            },
          ],
        }}
      />,
    );
    const warning = screen.getByTestId('gm-rewind-learned');
    expect(warning).toHaveTextContent('Bravo');
    expect(warning).toHaveTextContent('Found 1 unit: Unidentified unit.');
    // A unit the page cannot name is not shown by its id.
    expect(warning).not.toHaveTextContent('u1');
    fireEvent.click(screen.getByTestId('gm-rewind-before-secrets'));
    expect(onChoosePoint).toHaveBeenCalledWith(3);
    expect(screen.getByTestId('gm-rewind-point')).toHaveValue('3');
  });

  it('warns of nothing where nobody learned anything', () => {
    render(<Harness outcome={{ ...PREVIEW, learned: [] }} />);
    expect(screen.queryByTestId('gm-rewind-learned')).toBeNull();
  });

  it('describes the point the server answered for', () => {
    render(<Harness outcome={PREVIEW} />);
    const select = screen.getByTestId('gm-rewind-point');
    expect(select).toHaveValue('3');
    expect(select).toHaveAccessibleDescription('Round 1, Movement');
  });
});

describe('GmRewindPreviewDialog — the preview body', () => {
  it('names itself to a screen reader on the element carrying the role', () => {
    render(<Harness outcome={PREVIEW} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const labelId = dialog.getAttribute('aria-labelledby');
    expect(labelId).toBeTruthy();
    expect(document.getElementById(labelId as string)?.textContent).toMatch(
      /rewind/i,
    );
  });

  it('states the blast radius from the preview rows', () => {
    render(<Harness outcome={PREVIEW} />);
    const body = screen.getByTestId('gm-rewind-preview-blast-radius');
    expect(body).toHaveTextContent(/later orders/i);
    expect(body).not.toHaveTextContent('Round 1, Movement');
    expect(body).toHaveTextContent('1 saved record');
    expect(body).toHaveTextContent('Players may see a change.');
  });

  it('keeps both answers reachable on a narrow viewport', () => {
    render(<Harness outcome={PREVIEW} />);
    const actions = screen.getByTestId('gm-rewind-preview-actions');
    expect(actions.className).toContain('flex-wrap');
    expect(
      screen.getByRole('button', { name: 'Rewind Battle' }),
    ).toHaveAttribute('data-danger-confirm');
    expect(screen.getByRole('button', { name: 'Cancel' })).not.toHaveAttribute(
      'data-danger-confirm',
    );
    for (const button of Array.from(actions.querySelectorAll('button'))) {
      expect(button).toHaveAttribute('data-battle-action');
      expect(button).toHaveAccessibleName();
    }
  });
});

describe('GmRewindPreviewDialog — keyboard completeness', () => {
  it('moves initial focus from Cancel to Confirm when the preview arrives', () => {
    const onConfirmRewind = jest.fn();
    const { rerender } = render(
      <Harness outcome={null} onConfirmRewind={onConfirmRewind} />,
    );
    expect(screen.getByTestId('gm-rewind-cancel')).toHaveFocus();
    rerender(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    expect(screen.getByTestId('gm-rewind-confirm')).toHaveFocus();
    expect(onConfirmRewind).not.toHaveBeenCalled();
  });

  it('keeps keyboard focus in the dialog through a retry', () => {
    const onConfirmRewind = jest.fn();
    const { rerender } = render(
      <Harness outcome={REFUSED} onConfirmRewind={onConfirmRewind} />,
    );
    const retry = screen.getByTestId('gm-rewind-recovery');
    retry.focus();
    fireEvent.click(retry);
    rerender(<Harness outcome={null} onConfirmRewind={onConfirmRewind} />);
    expect(screen.getByTestId('gm-rewind-cancel')).toHaveFocus();
    rerender(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    expect(screen.getByTestId('gm-rewind-confirm')).toHaveFocus();
    expect(onConfirmRewind).not.toHaveBeenCalled();
  });

  it('leaves a control the GM chose alone when the arm changes', () => {
    const onConfirmRewind = jest.fn();
    const { rerender } = render(
      <Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />,
    );
    expect(screen.getByTestId('gm-rewind-confirm')).toHaveFocus();
    const cancel = screen.getByTestId('gm-rewind-cancel');
    cancel.focus();
    rerender(<Harness outcome={PREVIEW} />);
    rerender(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    expect(cancel).toHaveFocus();
  });

  it('does not let a held key that opened the dialog press Confirm', () => {
    const onConfirmRewind = jest.fn();
    render(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    const confirm = screen.getByTestId('gm-rewind-confirm');
    // fireEvent returns false when the default action was prevented; an
    // auto-repeated Enter must not activate the button it landed on.
    expect(fireEvent.keyDown(confirm, { key: 'Enter', repeat: true })).toBe(
      false,
    );
    expect(fireEvent.keyDown(confirm, { key: ' ', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(confirm, { key: 'Enter' })).toBe(true);
    expect(onConfirmRewind).not.toHaveBeenCalled();
  });

  it('holds focus on the dialog while a commit is in flight, then on Close', async () => {
    let resolveCommit: (value: GmCombatRewindCommitResult) => void = () =>
      undefined;
    const onConfirmRewind = jest.fn(
      () =>
        new Promise<GmCombatRewindCommitResult>((resolve) => {
          resolveCommit = resolve;
        }),
    );
    render(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    fireEvent.click(screen.getByTestId('gm-rewind-confirm'));
    // No live control under focus, so a second Enter presses nothing.
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
    resolveCommit(COMMITTED);
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-cancel')).toHaveFocus(),
    );
    expect(screen.getByTestId('gm-rewind-cancel')).toHaveAccessibleName(
      'Close',
    );
  });

  it('moves focus to a commit refusal', async () => {
    const onConfirmRewind = jest.fn().mockResolvedValue(COMMIT_REFUSED);
    render(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    fireEvent.click(screen.getByTestId('gm-rewind-confirm'));
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-refusal')).toHaveFocus(),
    );
  });

  it('puts focus on a control that can be used when confirm is disabled', () => {
    render(<Harness outcome={PREVIEW} />);
    expect(screen.getByTestId('gm-rewind-cancel')).toHaveFocus();
  });

  it('traps Tab inside the dialog', () => {
    render(<Harness outcome={PREVIEW} onConfirmRewind={jest.fn()} />);
    const dialog = screen.getByRole('dialog');
    const confirm = screen.getByTestId('gm-rewind-confirm');
    confirm.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByTestId('gm-rewind-point'));
  });

  it('cancels on Escape and commits nothing', () => {
    const onCancel = jest.fn();
    const onConfirmRewind = jest.fn();
    render(
      <Harness
        outcome={PREVIEW}
        onCancel={onCancel}
        onConfirmRewind={onConfirmRewind}
      />,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirmRewind).not.toHaveBeenCalled();
  });

  it('cancels once on Escape from a focused control and keeps the key from the board', () => {
    const onCancel = jest.fn();
    const onSurfaceEvent = jest.fn();
    const windowKey = jest.fn();
    window.addEventListener('keydown', windowKey);
    try {
      render(
        <Harness
          outcome={PREVIEW}
          onCancel={onCancel}
          onConfirmRewind={jest.fn()}
          onSurfaceEvent={onSurfaceEvent}
        />,
      );
      const confirm = screen.getByTestId('gm-rewind-confirm');
      fireEvent.keyDown(confirm, { key: 'Enter' });
      fireEvent.keyDown(confirm, { key: 'Escape' });
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(windowKey).not.toHaveBeenCalled();
      expect(onSurfaceEvent).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKey);
    }
  });

  it('returns focus to the opener on Escape after the preview arrived', () => {
    const onConfirmRewind = jest.fn();
    let open = true;
    const onCancel = jest.fn(() => {
      open = false;
    });
    const { rerender } = render(
      <Harness outcome={null} open={false} onCancel={onCancel} />,
    );
    const opener = screen.getByTestId('opener');
    opener.focus();
    rerender(
      <Harness
        outcome={null}
        open={open}
        onCancel={onCancel}
        onConfirmRewind={onConfirmRewind}
      />,
    );
    rerender(
      <Harness
        outcome={PREVIEW}
        open={open}
        onCancel={onCancel}
        onConfirmRewind={onConfirmRewind}
      />,
    );
    expect(screen.getByTestId('gm-rewind-confirm')).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId('gm-rewind-confirm'), {
      key: 'Escape',
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    rerender(
      <Harness
        outcome={PREVIEW}
        open={open}
        onCancel={onCancel}
        onConfirmRewind={onConfirmRewind}
      />,
    );
    expect(opener).toHaveFocus();
    expect(onConfirmRewind).not.toHaveBeenCalled();
  });
});

describe('GmRewindPreviewDialog — the overlay', () => {
  it('covers the viewport from <body>, outside the panel that opened it', () => {
    render(<Harness outcome={PREVIEW} />);
    const overlay = screen.getByTestId('gm-rewind-preview-overlay');
    // A transformed panel ancestor would make `fixed` relative to the panel;
    // the overlay must not be inside it.
    expect(overlay.parentElement).toBe(document.body);
    expect(screen.getByTestId('surface')).not.toContainElement(overlay);
    expect(overlay.className).toMatch(/\bfixed\b/);
    expect(overlay.className).toMatch(/\binset-0\b/);
    expect(overlay).toContainElement(screen.getByRole('dialog'));
  });

  it('scrolls when the dialog is taller than the viewport', () => {
    render(<Harness outcome={PREVIEW} />);
    const dialog = screen.getByRole('dialog');
    const list = dialog.querySelector('[data-battle-scroll]');
    expect(list).toHaveClass('overflow-auto');
    expect(list).not.toContainElement(
      screen.getByTestId('gm-rewind-preview-actions'),
    );
    expect(list).not.toContainElement(
      screen.getByTestId('gm-rewind-preview-blast-radius'),
    );
    expect(list).not.toContainElement(
      screen.getByTestId('gm-rewind-private-reason'),
    );
  });

  it('a press on the backdrop neither closes the dialog nor reaches the board', () => {
    const onCancel = jest.fn();
    const onSurfaceEvent = jest.fn();
    const documentPointer = jest.fn();
    document.addEventListener('pointerdown', documentPointer);
    document.addEventListener('click', documentPointer);
    try {
      render(
        <Harness
          outcome={PREVIEW}
          onCancel={onCancel}
          onSurfaceEvent={onSurfaceEvent}
        />,
      );
      const overlay = screen.getByTestId('gm-rewind-preview-overlay');
      fireEvent.pointerDown(overlay);
      expect(fireEvent.mouseDown(overlay)).toBe(false);
      fireEvent.click(overlay);
      expect(onCancel).not.toHaveBeenCalled();
      expect(onSurfaceEvent).not.toHaveBeenCalled();
      expect(documentPointer).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    } finally {
      document.removeEventListener('pointerdown', documentPointer);
      document.removeEventListener('click', documentPointer);
    }
  });
});

describe('GmRewindPreviewDialog — focus restoration', () => {
  it('returns focus to the opener', () => {
    const { rerender } = render(<Harness outcome={PREVIEW} open={false} />);
    const opener = screen.getByTestId('opener');
    opener.focus();
    // The dialog steals focus on open; closing it must give focus back to
    // the control the GM pressed, not to <body>.
    rerender(<Harness outcome={PREVIEW} open />);
    expect(opener).not.toHaveFocus();
    rerender(<Harness outcome={PREVIEW} open={false} />);
    expect(opener).toHaveFocus();
  });

  it('falls back to the surface when the opener has left the document', () => {
    const { rerender } = render(<Harness outcome={PREVIEW} open={false} />);
    screen.getByTestId('opener').focus();
    rerender(<Harness outcome={PREVIEW} open />);
    // The opener is gone by the time the dialog closes - the shape a
    // committed decision leaves behind. Focus must land on the surface,
    // which is programmatically focusable for exactly this.
    rerender(<Harness outcome={PREVIEW} open={false} openerPresent={false} />);
    expect(screen.getByTestId('surface')).toHaveFocus();
  });
});

describe('GmRewindPreviewDialog — a refusal arriving while open', () => {
  it('stays open and swaps the body to GM phrasing', () => {
    const { rerender } = render(<Harness outcome={null} />);
    rerender(<Harness outcome={REFUSED} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.queryByTestId('gm-rewind-preview-blast-radius'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('gm-rewind-refusal')).toHaveTextContent(
      /campaign has already taken delivery/i,
    );
  });

  it('never uses the server detail as the accessible description', () => {
    render(<Harness outcome={REFUSED} />);
    const describedBy = screen
      .getByRole('dialog')
      .getAttribute('aria-describedby');
    const description = document.getElementById(describedBy as string);
    expect(description?.textContent).not.toContain('raw operator text');
    expect(document.body.textContent).not.toContain('raw operator text');
  });

  it('moves focus to the refusal rather than leaving it on a dead control', () => {
    const { rerender } = render(<Harness outcome={PREVIEW} />);
    rerender(<Harness outcome={REFUSED} />);
    expect(screen.getByTestId('gm-rewind-refusal')).toHaveFocus();
  });

  it('offers asking the server again as the primary, which commits nothing', () => {
    const onRetryPreview = jest.fn();
    const onConfirmRewind = jest.fn();
    render(
      <Harness
        outcome={REFUSED}
        onRetryPreview={onRetryPreview}
        onConfirmRewind={onConfirmRewind}
      />,
    );
    fireEvent.click(screen.getByTestId('gm-rewind-recovery'));
    expect(onRetryPreview).toHaveBeenCalledTimes(1);
    expect(onConfirmRewind).not.toHaveBeenCalled();
    expect(screen.queryByTestId('gm-rewind-confirm')).not.toBeInTheDocument();
  });

  it('phrases a transport failure without leaking what threw', () => {
    render(<Harness outcome={{ kind: 'unavailable' }} />);
    expect(screen.getByTestId('gm-rewind-refusal')).toHaveTextContent(
      /could not answer/i,
    );
  });
});

describe('GmRewindPreviewDialog — the confirm arm', () => {
  it('renders confirm disabled with a reason a screen reader reaches', () => {
    render(<Harness outcome={PREVIEW} />);
    const confirm = screen.getByTestId('gm-rewind-confirm');
    expect(confirm).toBeDisabled();
    const reasonId = confirm.getAttribute('aria-describedby');
    expect(reasonId).toBeTruthy();
    expect(document.getElementById(reasonId as string)?.textContent).toMatch(
      /cannot apply one yet/i,
    );
  });

  it('confirm calls the producer once and phrases committed', async () => {
    const onConfirmRewind = jest.fn().mockResolvedValue(COMMITTED);
    render(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    fireEvent.click(screen.getByTestId('gm-rewind-confirm'));
    expect(onConfirmRewind).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-committed')).toHaveTextContent(
        /taken back/i,
      ),
    );
    expect(screen.getByTestId('gm-rewind-committed')).toHaveTextContent(
      /1 saved record of it is now out of date/i,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // Nothing is left to confirm: the answer and a way out remain.
    expect(screen.queryByTestId('gm-rewind-confirm')).not.toBeInTheDocument();
    expect(screen.getByTestId('gm-rewind-cancel')).toHaveAccessibleName(
      'Close',
    );
  });

  it('hands over the private reason and shows it nowhere', async () => {
    const onConfirmRewind = jest.fn().mockResolvedValue(COMMITTED);
    render(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    const field = screen.getByLabelText('Private Reason (GM Only)');
    expect(field).toHaveAttribute('maxlength', '2000');
    fireEvent.change(field, { target: { value: 'wrong hex' } });
    fireEvent.click(screen.getByTestId('gm-rewind-confirm'));
    await screen.findByTestId('gm-rewind-committed');
    expect(onConfirmRewind).toHaveBeenCalledWith('wrong hex');
    expect(document.body).not.toHaveTextContent('wrong hex');
    expect(field).not.toBeInTheDocument();
  });

  it('a campaign-receipt-delivered refusal keeps the dialog open with its phrasing', async () => {
    const onConfirmRewind = jest.fn().mockResolvedValue(COMMIT_REFUSED);
    render(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    fireEvent.click(screen.getByTestId('gm-rewind-confirm'));
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-refusal')).toHaveTextContent(
        /campaign has already taken delivery/i,
      ),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('gm-rewind-committed')).not.toBeInTheDocument();
  });

  it('a commit whose answer was lost is reported as unknown, not as unchanged', async () => {
    const onConfirmRewind = jest
      .fn()
      .mockRejectedValue(new GmCombatRewindTransportError(502));
    render(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    fireEvent.click(screen.getByTestId('gm-rewind-confirm'));
    const refusal = await screen.findByTestId('gm-rewind-refusal');
    expect(refusal).toHaveTextContent(/may or may not have happened/i);
    expect(refusal).not.toHaveTextContent(/nothing was changed/i);
  });

  it('confirm is disabled while in flight so a second click does not call the producer again', async () => {
    let resolveCommit: (value: GmCombatRewindCommitResult) => void = () =>
      undefined;
    const onConfirmRewind = jest.fn(
      () =>
        new Promise<GmCombatRewindCommitResult>((resolve) => {
          resolveCommit = resolve;
        }),
    );
    render(<Harness outcome={PREVIEW} onConfirmRewind={onConfirmRewind} />);
    const confirm = screen.getByTestId('gm-rewind-confirm');
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(onConfirmRewind).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(confirm).toBeDisabled());
    fireEvent.click(confirm);
    expect(onConfirmRewind).toHaveBeenCalledTimes(1);
    resolveCommit(COMMITTED);
    await waitFor(() =>
      expect(screen.getByTestId('gm-rewind-committed')).toBeInTheDocument(),
    );
  });
});
