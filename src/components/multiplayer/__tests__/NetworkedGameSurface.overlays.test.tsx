/**
 * IntentErrorToast notice kinds: a rewind that cleared pending orders is
 * information, not a server refusal, so it must not read as a refusal.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { PENDING_ORDERS_CLEARED_NOTICE } from '@/hooks/multiplayerNotices';
import { IntentNoticeKind } from '@/hooks/useMultiplayerSession';
import { LobbyMatchHeader } from '@/pages-modules/multiplayer/LobbyMatchFrame';

import { PauseConcession } from '../NetworkedGameSurface.concede';
import {
  IntentErrorToast,
  MatchPauseOverlay,
} from '../NetworkedGameSurface.overlays';

describe('IntentErrorToast notice kinds', () => {
  it('renders the pending-orders-cleared notice as a status without the rejection prefix', () => {
    const onDismiss = jest.fn();
    render(
      <IntentErrorToast
        kind={IntentNoticeKind.PendingOrdersCleared}
        reason={PENDING_ORDERS_CLEARED_NOTICE}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.queryByRole('alert')).toBeNull();
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(PENDING_ORDERS_CLEARED_NOTICE);
    expect(notice).not.toHaveTextContent(/rejected/i);
    expect(notice.className).not.toMatch(/rose/);
    const dismiss = within(notice).getByRole('button', {
      name: 'Dismiss notice',
    });
    expect(dismiss).toHaveAttribute('data-battle-action', 'quiet');
    fireEvent.click(dismiss);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders a host change as news, not a rejection or a warning', () => {
    render(
      <IntentErrorToast
        kind={IntentNoticeKind.HostChanged}
        reason="Theo is now the host."
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.queryByRole('alert')).toBeNull();
    const notice = screen.getByRole('status');
    expect(notice).toHaveAttribute('data-battle-message', 'news');
    expect(notice).toHaveTextContent('Theo is now the host.');
    expect(notice.querySelector('svg')).toHaveClass('text-sky-200');
  });

  it.each([undefined, IntentNoticeKind.Rejection])(
    'keeps genuine refusals as rejection alerts (kind %s)',
    (kind) => {
      render(
        <IntentErrorToast
          kind={kind}
          code="INVALID_INTENT"
          reason="wrong phase"
          onDismiss={jest.fn()}
        />,
      );

      const toast = screen.getByRole('alert');
      expect(toast).toHaveTextContent(/^wrong phase$/);
      expect(
        within(toast).getByRole('button', { name: 'Dismiss rejected action' }),
      ).toBeTruthy();
    },
  );

  it.each(['sequence-collision', 'delivery-apply-failed'])(
    'keeps the reload warning visible for %s',
    (reason) => {
      render(
        <IntentErrorToast
          code="PROTOCOL_VIOLATION"
          reason={reason}
          onDismiss={jest.fn()}
        />,
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Reload the page.');
    },
  );

  it('says a refusal in words, never the code', () => {
    render(
      <IntentErrorToast
        code="STALE_BRANCH"
        reason="resync-to-active-head"
        onDismiss={jest.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^The battle has moved on\. Look again, then give the order\.$/,
    );
  });

  it.each([
    [IntentNoticeKind.LastOrderAccepted, 'Pass', 'Pass accepted.'],
    [
      IntentNoticeKind.LastOrderAccepted,
      'Pass (1 of 2)',
      'Order accepted. Pass (1 of 2)',
    ],
    [
      IntentNoticeKind.LastOrderMissed,
      'Pass',
      'Pass failed. Retry if still needed.',
    ],
  ])('reports %s for %s and preserves dismissal', (kind, order, message) => {
    const onDismiss = jest.fn();
    render(
      <IntentErrorToast kind={kind} order={order} onDismiss={onDismiss} />,
    );
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(message);
    fireEvent.click(
      within(notice).getByRole('button', { name: 'Dismiss notice' }),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps the queue position with the accepted order', () => {
    render(
      <IntentErrorToast
        kind={IntentNoticeKind.LastOrderAccepted}
        order="Reveal Unit (1 of 2)"
        onDismiss={jest.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Order accepted. Reveal Unit (1 of 2)',
    );
  });

  it('points a game master back to the available tools after a miss', () => {
    render(
      <IntentErrorToast
        kind={IntentNoticeKind.LastOrderMissed}
        order="Reveal Unit"
        gmTools
        onDismiss={jest.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Reveal Unit failed. Retry in GM Tools if needed.',
    );
  });

  it.each([
    [
      { kind: IntentNoticeKind.LastOrderAccepted },
      'status',
      'Order accepted. Move',
    ],
    [
      { kind: IntentNoticeKind.LastOrderMissed },
      'status',
      'Move failed. Retry if still needed.',
    ],
    [
      { kind: IntentNoticeKind.LastOrderUndone },
      'status',
      'Your order no longer counts: Move. The battle went back to an earlier point.',
    ],
    [
      { code: 'INVALID_INTENT', reason: 'It is not your turn.' },
      'alert',
      'Your order was refused: Move. It is not your turn.',
    ],
  ])('says what became of the last order: %j', (notice, role, text) => {
    render(<IntentErrorToast {...notice} order="Move" onDismiss={jest.fn()} />);
    expect(screen.getByRole(role).textContent).toBe(text);
  });
});

it('explains waiting before optional concession and rejoin help', () => {
  render(
    <MatchPauseOverlay
      info={{
        reason: 'peer-pending',
        pendingSlots: ['alpha-1'],
        graceRemainingMs: 0,
        pendingExpiresAtMs: null,
      }}
      matchOptions={
        <PauseConcession>
          <button>Concede</button>
        </PauseConcession>
      }
      footer={<LobbyMatchHeader roomCode="J6UTTY" />}
      rejoin={<button>Rejoin help</button>}
    >
      <button>Choose substitute</button>
    </MatchPauseOverlay>,
  );
  const dialog = screen.getByRole('alertdialog', { name: 'Match Paused' });
  expect(dialog).toHaveFocus();
  const toggle = within(dialog).getByRole('button', {
    name: 'Pause Options',
    expanded: false,
  });
  expect(toggle.closest('[data-battle-heading]')).toHaveTextContent(
    'Match Paused',
  );
  expect(toggle).toHaveAttribute('title', 'Pause Options');
  expect(toggle.textContent).toBe('');
  const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
  expect(panel).not.toBeVisible();
  expect(within(dialog).queryByRole('link')).toBeNull();
  expect(within(dialog).queryByRole('button', { name: 'Concede' })).toBeNull();
  expect(screen.getByText('Choose substitute')).toBeVisible();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(panel).toBeVisible();
  expect(screen.getByText('Choose substitute')).toBeVisible();
  expect(screen.getByText(/Waiting for/)).toBeVisible();
  const list = dialog.querySelector('[data-battle-scroll]');
  expect(list?.previousElementSibling).toHaveAttribute('data-wheel-rim');
  expect(list).toContainElement(screen.getByText('Rejoin help'));
  const reassurance = within(dialog).getByText(/nobody loses/i);
  expect(screen.getByText('Choose substitute')).toAppearBefore(reassurance);
  expect(reassurance).toAppearBefore(screen.getByText('Concede'));
  const help = screen.getByText('Rejoin help');
  expect(screen.getByText('Concede')).toAppearBefore(help);

  const options = within(dialog).getByRole('group', { name: 'Match Options' });
  const header = within(dialog).getByTestId('lobby-match-header');
  expect(help).toAppearBefore(header);
  // Both rows fill a phone and stop at the same width on a wide screen.
  expect(options).toHaveClass('w-full', 'max-w-sm');
  expect(header.parentElement).toHaveClass('w-full', 'max-w-sm');
  expect(
    within(header).getByRole('link', { name: 'Back to Multiplayer' }),
  ).toHaveAttribute('href', '/multiplayer');
  const code = within(header).getByRole('group', {
    name: 'Local room code J6UTTY',
  });
  expect(code).toHaveAccessibleDescription('Join on this computer');
  expect(code).toContainElement(
    screen.getByRole('button', { name: 'Copy Room Code' }),
  );
  const exit = within(header).getByRole('link');
  exit.focus();
  fireEvent.keyDown(exit, { key: 'Escape' });
  expect(toggle).toHaveFocus();
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(panel).not.toBeVisible();
  expect(screen.getByText('Choose substitute')).toBeVisible();
});
