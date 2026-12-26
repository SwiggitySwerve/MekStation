import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { AwaitedPlayers } from '../NetworkedGameSurface.away';
import {
  ConcessionNotice,
  type IConcession,
} from '../NetworkedGameSurface.concede';
import { MatchPauseOverlay } from '../NetworkedGameSurface.overlays';
import { useNativeDialogStub } from './nativeDialog.test-support';

const seats: IMatchSeat[] = ['Dana', 'Bea', 'Cal'].map((name, i) => ({
  slotId: name,
  seatNumber: i === 1 ? 2 : 1,
  side: i < 2 ? 'Alpha' : 'Bravo',
  kind: 'human',
  ready: true,
  occupant: { playerId: name.toLowerCase(), displayName: name },
}));
const paused = {
  pendingSlots: ['Cal'],
  reason: 'peer-pending',
  graceRemainingMs: 0,
  pendingExpiresAtMs: null,
} as const;

describe('decisions while a player is away', () => {
  it('keeps the decision and the unlimited wait ahead of network help and navigation', () => {
    render(
      <MatchPauseOverlay
        info={paused}
        seats={seats}
        rejoin={<button>Help Friends Rejoin</button>}
        footer={<button>Back</button>}
      >
        <AwaitedPlayers
          seats={seats}
          pendingSlots={paused.pendingSlots}
          disconnectedSlots={paused.pendingSlots}
          playerId="dana"
          hostPlayerId="dana"
          onAway={jest.fn()}
          away={{ marked: [], votes: [], reconnecting: ['cal'] }}
        />
      </MatchPauseOverlay>,
    );
    const pause = screen.getByRole('alertdialog', { name: 'Match Paused' });
    expect(pause).toHaveFocus();
    expect(pause).not.toHaveTextContent('Battle controls are paused.');
    const choice = screen.getByText(/After 20 seconds, you and Bea/);
    const wait = screen.getByText(/no time limit.*nobody loses/);
    const help = screen.getByRole('button', { name: 'Help Friends Rejoin' });
    expect(choice).toAppearBefore(wait);
    expect(wait).toAppearBefore(help);
    expect(help).toAppearBefore(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('button', { name: /Computer/ })).toBeNull();
  });

  it('distinguishes agreeing from suggesting the computer and explains a presence check', () => {
    const onAway = jest.fn();
    const view = (playerId: string) => (
      <AwaitedPlayers
        seats={seats}
        pendingSlots={paused.pendingSlots}
        disconnectedSlots={paused.pendingSlots}
        playerId={playerId}
        hostPlayerId="dana"
        onAway={onAway}
        away={{
          marked: [],
          votes: [{ by: 'dana', slotId: 'Cal', standIn: 'computer' }],
        }}
      />
    );
    const { rerender } = render(view('dana'));
    const check = screen.getByRole('button', { name: 'Check on Bea' });
    expect(check).toHaveAccessibleDescription(/30 seconds.*away/);
    expect(screen.getByText('Waiting for Bea to agree.')).toAppearBefore(check);
    rerender(view('bea'));
    expect(screen.getByText('Dana chose the computer.')).toBeVisible();
    expect(screen.getByText('You can agree or keep waiting.')).toBeVisible();
    expect(screen.queryByText(/Do you agree to let/)).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Agree to Computer Control for Cal' }),
    );
    expect(onAway.mock.calls).toEqual([
      [{ kind: 'MarkSeatAi', slotId: 'Cal' }],
    ]);
  });
});

describe('private concession decisions', () => {
  useNativeDialogStub();
  const proposal = {
    kind: 'open',
    agreed: true,
    answers: true,
    by: [],
    open: ['Bea'],
    proposalNumber: 1,
  } as const;
  const onConcede = jest.fn();
  const vote = (concession: IConcession) => (
    <ConcessionNotice
      concession={concession}
      enabled
      authorityKey="alpha:1"
      onConcede={onConcede}
      onDecline={jest.fn()}
    />
  );

  it('explains when a missing vote stops counting only for an open team proposal', () => {
    const { rerender } = render(vote(proposal));
    const notice = screen.getByTestId('concession-notice');
    expect(notice).toHaveTextContent('Waiting for Bea’s vote.');
    expect(notice).not.toHaveTextContent(/20 seconds/);
    rerender(vote({ ...proposal, reconnecting: ['Bea'] }));
    expect(notice).toHaveTextContent(/Bea.*20 seconds.*vote/);
    expect(screen.queryByRole('button', { name: 'Concede' })).toBeNull();
    rerender(
      vote({ ...proposal, open: ['Bea', 'Cal'], reconnecting: ['Cal'] }),
    );
    expect(notice).toHaveTextContent('Waiting for votes from Bea and Cal.');
    expect(notice).toHaveTextContent(/If Cal stays offline for 20 seconds/);
    rerender(vote({ kind: 'propose' }));
    expect(screen.queryByTestId('concession-notice')).toBeNull();
  });

  it('leads with why voting is complete and still requires an explicit confirmation', () => {
    render(vote({ ...proposal, open: [], by: ['Dana'] }));
    const notice = screen.getByTestId('concession-notice');
    expect(notice).toHaveTextContent(
      /Team Only\s*No more votes are needed\. Everyone still here and fighting has agreed\./,
    );
    expect(notice).toHaveTextContent('Dana');
    expect(notice).toHaveTextContent(/your side loses/i);
    fireEvent.click(screen.getByRole('button', { name: 'Concede' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      /your side loses.*cannot be undone/i,
    );
    expect(onConcede).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('concede-button-confirm'));
    expect(onConcede).toHaveBeenCalledTimes(1);
  });
});
