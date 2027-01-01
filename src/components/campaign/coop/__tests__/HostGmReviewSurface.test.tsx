/**
 * Tests for `HostGmReviewSurface` (CO2, tasks 7.4).
 *
 * Covers: the review surface lists pending proposals with campaign
 * context (balance, standing, roster effect); approve and veto controls
 * forward the host's decision.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IPendingProposal } from '@/lib/multiplayer/server/CampaignGmArbiter';

import {
  deriveGmLifecyclePosture,
  type GmConnectionGap,
} from '@/lib/campaign/lifecycle/campaignLifecycleState';
import { buildCoopCampaignAuthorityProjection } from '@/lib/command-screen';

import { HostGmReviewSurface } from '../HostGmReviewSurface';
import { ANSWER_WAIT_MS } from '../HostProposalRow';

function pendingSpend(id: string): IPendingProposal {
  return {
    proposal: {
      proposalId: id,
      campaignId: 'campaign-1',
      proposingPlayerId: 'guest-player',
      ts: '2026-05-19T10:00:00.000Z',
      intent: {
        kind: 'SpendFunds',
        campaignId: 'campaign-1',
        intentId: `intent-${id}`,
        payload: { amount: 80_000, reason: 'Refit' },
      },
    },
    balanceAtSubmit: 600_000,
    relevantStanding: null,
    effectSummary: 'Spend 80,000 C-bills — Refit',
  };
}

function pendingContract(id: string): IPendingProposal {
  return {
    proposal: {
      proposalId: id,
      campaignId: 'campaign-1',
      proposingPlayerId: 'guest-player',
      ts: '2026-05-19T10:00:00.000Z',
      intent: {
        kind: 'AcceptContract',
        campaignId: 'campaign-1',
        intentId: `intent-${id}`,
        payload: {
          contract: {
            contractId: 'c1',
            name: 'Garrison Duty',
            employerFactionId: 'davion',
          },
        },
      },
    },
    balanceAtSubmit: 600_000,
    relevantStanding: 12,
    effectSummary: 'Accept contract Garrison Duty',
  };
}

describe('HostGmReviewSurface — pending list', () => {
  it('shows host-GM command authority and full decision controls', () => {
    render(
      <HostGmReviewSurface
        pending={[pendingSpend('p1')]}
        onDecide={() => {}}
        authorityProjection={buildCoopCampaignAuthorityProjection({
          routeId: 'dashboard',
          pendingProposalCount: 1,
        })}
      />,
    );

    // A player the session has no name for reads as words, not as an id.
    expect(screen.getByTestId('pending-proposal-p1')).toHaveTextContent(
      'Guest',
    );
    expect(screen.getByTestId('pending-proposal-p1')).not.toHaveTextContent(
      'guest-pl',
    );
  });

  it('keeps what is for the host only from a view without that right', () => {
    const projection = buildCoopCampaignAuthorityProjection({
      routeId: 'dashboard',
      pendingProposalCount: 0,
    });
    const surface = (canViewPrivateGmMetadata: boolean) => (
      <HostGmReviewSurface
        pending={[]}
        onDecide={() => {}}
        authorityProjection={{ ...projection, canViewPrivateGmMetadata }}
      >
        <p>GM Only</p>
      </HostGmReviewSurface>
    );
    const { rerender } = render(surface(true));
    expect(screen.getByText('GM Only')).toBeInTheDocument();
    rerender(surface(false));
    expect(screen.queryByText('GM Only')).toBeNull();
  });

  it('lists pending proposals with balance and effect context', () => {
    render(
      <HostGmReviewSurface
        pending={[pendingSpend('p1'), pendingContract('p2')]}
        onDecide={() => {}}
      />,
    );
    expect(screen.getByTestId('pending-proposal-p1')).toBeInTheDocument();
    expect(screen.getByTestId('pending-proposal-p2')).toBeInTheDocument();
    // Balance context is shown for each.
    expect(screen.getByTestId('proposal-balance-p1')).toHaveTextContent(
      '600,000',
    );
    // Faction standing is shown only when relevant (the contract).
    expect(screen.getByTestId('proposal-standing-p2')).toHaveTextContent('12');
    expect(screen.queryByTestId('proposal-standing-p1')).toBeNull();
    // The roster/ledger effect summary is shown.
    expect(
      screen.getByText('Spend 80,000 C-bills — Refit'),
    ).toBeInTheDocument();
  });

  it('renders an empty state when there are no pending proposals', () => {
    render(<HostGmReviewSurface pending={[]} onDecide={() => {}} />);
    expect(screen.getByTestId('host-gm-review-empty')).toBeInTheDocument();
  });
});

describe('HostGmReviewSurface — decisions', () => {
  it('forwards an approve decision', () => {
    const onDecide = jest.fn();
    render(
      <HostGmReviewSurface
        pending={[pendingSpend('p1')]}
        onDecide={onDecide}
      />,
    );
    screen.getByTestId('approve-p1').click();
    expect(onDecide).toHaveBeenCalledWith('p1', 'approve');
  });

  it('forwards a veto decision once the host confirms it', () => {
    // Veto became a two-step action in umbrella 19.3: it rejects another
    // player's proposal irreversibly, so it asks before it decides. This
    // row keeps asserting that the decision still reaches `onDecide` with
    // the same arguments - only the step that raises it moved.
    const onDecide = jest.fn();
    render(
      <HostGmReviewSurface
        pending={[pendingSpend('p1')]}
        onDecide={onDecide}
      />,
    );

    // `fireEvent` rather than a raw `.click()`: opening the confirmation
    // is a React state update, and only the act()-wrapped helper flushes
    // the re-render that puts the dialog in the DOM.
    fireEvent.click(screen.getByTestId('veto-p1'));
    expect(onDecide).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('veto-confirm'));
    expect(onDecide).toHaveBeenCalledWith('p1', 'veto');
  });
});

function pendingSalvage(id: string): IPendingProposal {
  const spend = pendingSpend(id);
  return {
    ...spend,
    proposal: {
      ...spend.proposal,
      intent: {
        kind: 'AllocateSalvage',
        campaignId: 'campaign-1',
        intentId: `intent-${id}`,
        payload: { value: 100_000 },
      },
    },
    effectSummary: 'Allocate 100,000 C-bills of salvage',
  };
}

describe('HostGmReviewSurface — what a decision does', () => {
  it('tells what approving takes from the balance the proposal was made on', () => {
    render(
      <HostGmReviewSurface
        pending={[
          pendingSpend('p1'),
          pendingSalvage('p2'),
          pendingContract('p3'),
        ]}
        onDecide={() => {}}
      />,
    );

    expect(screen.getByTestId('proposal-effect-p1')).toHaveTextContent(
      /^80,000 C-bills from the balance$/,
    );
    expect(screen.getByTestId('proposal-effect-p2')).toHaveTextContent(
      /^100,000 C-bills from the salvage pool$/,
    );
    // The market sets what a contract pays, so nothing is claimed.
    expect(screen.queryByTestId('proposal-effect-p3')).toBeNull();
    const balance = screen.getByTestId('proposal-balance-p1');
    expect(balance).toHaveTextContent(/^600,000 C-bills$/);
    expect(balance.previousElementSibling).toHaveTextContent(
      /^Balance When Proposed$/,
    );
    // Another decision may have changed the balance since.
    expect(screen.getByTestId('pending-proposal-p1')).not.toHaveTextContent(
      '520,000',
    );
  });

  it('makes Approve the filled button after Veto, and only reads out that proposals wait', () => {
    render(
      <HostGmReviewSurface
        pending={[pendingSpend('p1')]}
        onDecide={() => {}}
        lifecycle={posture()}
      />,
    );

    const approve = screen.getByTestId('approve-p1');
    expect(approve).toHaveClass('bg-accent');
    expect(approve.previousElementSibling).toBe(screen.getByTestId('veto-p1'));
    const strip = screen.getByTestId('gm-lifecycle-state');
    expect(strip).toHaveAttribute('data-state', 'pending');
    expect(strip.parentElement).toHaveClass('sr-only');
  });
});

function posture(
  connectionGap?: GmConnectionGap,
  refused = false,
): ReturnType<typeof deriveGmLifecyclePosture> {
  return deriveGmLifecyclePosture({
    connectionGap,
    refusal: refused
      ? { code: 'CAMPAIGN_NOT_CONVERGED', recoveryAction: null }
      : null,
    pendingProposalCount: 1,
  });
}

describe('HostGmReviewSurface — a decision is sent once', () => {
  const onDecide = jest.fn();
  const surface = (
    lifecycle = posture(),
    pending = [pendingSpend('p1'), pendingSpend('p2')],
  ) => (
    <HostGmReviewSurface
      pending={pending}
      onDecide={onDecide}
      lifecycle={lifecycle}
    />
  );
  const approve = (id = 'p1') => screen.getByTestId(`approve-${id}`);
  const veto = (id = 'p1') => screen.getByTestId(`veto-${id}`);

  beforeEach(() => {
    jest.useFakeTimers();
    onDecide.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('takes no second decision on a proposal that waits for its answer', () => {
    const { rerender } = render(surface());
    approve().focus();
    fireEvent.click(approve());
    fireEvent.click(approve());
    fireEvent.click(veto());

    expect(onDecide.mock.calls).toEqual([['p1', 'approve']]);
    expect(screen.queryByTestId('veto-confirmation')).toBeNull();
    expect(approve()).toHaveAccessibleDescription(
      'Approval sent. Waiting for the answer.',
    );
    expect(screen.getByTestId('host-gm-review-surface')).toHaveFocus();
    // The server lists the queue again whenever it changes.
    rerender(surface());
    expect(approve()).toBeDisabled();
    // Another proposal is another decision.
    fireEvent.click(approve('p2'));
    expect(onDecide).toHaveBeenLastCalledWith('p2', 'approve');
  });

  it('holds both buttons after a confirmed veto too', () => {
    render(surface());
    veto().focus();
    fireEvent.click(veto());
    fireEvent.click(screen.getByTestId('veto-confirm'));

    expect(approve()).toBeDisabled();
    expect(veto()).toBeDisabled();
    expect(screen.getByTestId('host-gm-review-surface')).toHaveFocus();
    fireEvent.click(approve());
    expect(onDecide.mock.calls).toEqual([['p1', 'veto']]);
  });

  it('gives the decision back when no answer comes', () => {
    render(surface());
    fireEvent.click(approve());
    act(() => void jest.advanceTimersByTime(ANSWER_WAIT_MS - 1));
    expect(approve()).toBeDisabled();
    act(() => void jest.advanceTimersByTime(1));

    expect(screen.getByTestId('proposal-sent-p1')).toHaveTextContent(
      'Approval sent. No answer yet. You can decide again.',
    );
    fireEvent.click(approve());
    expect(onDecide).toHaveBeenCalledTimes(2);
    expect(approve()).toBeDisabled();
  });

  it('gives the decision back at once when the server refuses', () => {
    const { rerender } = render(surface());
    fireEvent.click(approve());
    rerender(surface(posture(undefined, true)));

    expect(approve()).toBeEnabled();
    expect(veto()).toBeEnabled();
    expect(screen.queryByTestId('proposal-sent-p1')).toBeNull();
  });

  it.each(['signed-out', 'closed'] as const)(
    'sends nothing from a %s window, and says why',
    (gap) => {
      const { rerender } = render(surface());
      fireEvent.click(veto());
      expect(screen.getByTestId('veto-confirmation')).toBeVisible();
      rerender(surface(posture(gap)));

      expect(screen.queryByTestId('veto-confirmation')).toBeNull();
      for (const button of [approve(), veto()]) {
        expect(button).toBeDisabled();
        expect(button).toHaveAccessibleDescription(posture(gap).message);
      }
      expect(onDecide).not.toHaveBeenCalled();
    },
  );

  it('drops the veto question of a proposal that left the queue', () => {
    const { rerender } = render(surface());
    fireEvent.click(veto());
    rerender(surface(posture(), [pendingSpend('p2')]));

    expect(screen.queryByTestId('veto-confirmation')).toBeNull();
    expect(onDecide).not.toHaveBeenCalled();
  });
});
