import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { AwaitedPlayers } from '../NetworkedGameSurface.away';
import {
  ConcedeControl,
  ConcessionNotice,
  PauseConcession,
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
  it('returns from the lower options after grace and pins the missing player with both answers', () => {
    const view = (reconnecting: string[]) => (
      <MatchPauseOverlay
        info={{ ...paused, pendingSlots: ['Bea'] }}
        seats={seats}
        rejoin={<button>Network Help</button>}
      >
        <AwaitedPlayers
          seats={seats}
          playerId="dana"
          hostPlayerId="dana"
          pendingSlots={['Bea']}
          disconnectedSlots={['Bea']}
          away={{ marked: [], votes: [], reconnecting }}
          onAway={jest.fn()}
        />
      </MatchPauseOverlay>
    );
    const { rerender } = render(view(['bea']));
    const list = screen
      .getByRole('alertdialog')
      .querySelector('[data-battle-scroll]')!;
    list.scrollTop = 180;
    rerender(view([]));
    expect(list.scrollTop).toBe(0);
    const question = screen.getByText(
      'Bea is away. Take over or let the computer play?',
    );
    const row = question.closest('[data-battle-row]');
    expect(list).not.toContainElement(question);
    expect(question).toAppearBefore(screen.getByText('Network Help'));
    for (const name of ['Take Over For Bea', 'Let The Computer Play For Bea']) {
      const answer = screen.getByRole('button', { name });
      expect(row).toContainElement(answer);
      expect(answer.textContent).toBe('');
    }
    list.scrollTop = 120;
    rerender(view([]));
    expect(list.scrollTop).toBe(120);
  });

  it('pairs the return action with its question outside the scrolling list', () => {
    const onAway = jest.fn();
    render(
      <MatchPauseOverlay info={paused} seats={seats} markedPlayerId="cal">
        <AwaitedPlayers
          seats={seats}
          pendingSlots={paused.pendingSlots}
          playerId="cal"
          hostPlayerId="dana"
          onAway={onAway}
          away={{ marked: ['cal'], votes: [] }}
        />
      </MatchPauseOverlay>,
    );
    const back = screen.getByRole('button', { name: 'I Am Back' });
    expect(back.closest('[data-battle-scroll]')).toBeNull();
    expect(back.closest('[data-battle-row]')).toHaveTextContent(
      'Ready to return?',
    );
    expect(back.textContent).toBe('');
    fireEvent.click(back);
    expect(onAway.mock.calls).toEqual([[{ kind: 'EndAway' }]]);
  });

  it('pins the approval icon and leads with the proposal before secondary instructions', () => {
    const onAway = jest.fn();
    render(
      <MatchPauseOverlay info={paused} seats={seats}>
        <AwaitedPlayers
          seats={seats}
          pendingSlots={paused.pendingSlots}
          disconnectedSlots={paused.pendingSlots}
          playerId="bea"
          hostPlayerId="dana"
          onAway={onAway}
          away={{
            marked: [],
            votes: [{ by: 'dana', slotId: 'Cal', standIn: 'computer' }],
          }}
        />
      </MatchPauseOverlay>,
    );
    const approve = screen.getByRole('button', {
      name: 'Agree to Computer Control for Cal',
    });
    expect(approve.closest('[data-battle-scroll]')).toBeNull();
    expect(approve.closest('[data-battle-row]')).toHaveTextContent(
      'Let the computer play for Cal?',
    );
    expect(approve).toHaveAttribute(
      'title',
      'Agree to Computer Control for Cal',
    );
    expect(approve.textContent).toBe('');
    expect(approve).toHaveAttribute('data-battle-action', 'primary');
    expect(approve).toHaveAccessibleDescription('Dana chose the computer.');
    expect(screen.getByText('Dana chose the computer.')).toAppearBefore(
      screen.getByText(/must agree on who plays for Cal/),
    );
    fireEvent.click(approve);
    expect(onAway.mock.calls).toEqual([
      [{ kind: 'MarkSeatAi', slotId: 'Cal' }],
    ]);
  });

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
    const choice = screen.getByText(
      /After 20 seconds, you and Bea can pick a substitute or wait/,
    );
    expect(
      screen.getByText(/Cal resumes next phase after returning/),
    ).toBeVisible();
    const wait = screen.getByText(/No time limit/);
    const help = screen.getByRole('button', { name: 'Help Friends Rejoin' });
    expect(choice).toAppearBefore(wait);
    expect(wait).toAppearBefore(help);
    const back = screen.getByRole('button', { name: 'Back' });
    expect(help).toAppearBefore(back);
    expect(back.closest('[data-battle-section]')).toHaveClass('snap-end');
    expect(screen.queryByRole('button', { name: /Computer/ })).toBeNull();
  });

  it('identifies a watcher across the reconnect window without offering a vote or a substitute', () => {
    const watcher: IMatchSeat = {
      ...seats[0],
      kind: 'spectator',
      slotId: 'observer',
      occupant: { playerId: 'eve', displayName: 'Eve' },
    };
    const view = (reconnecting: string[], playerId = 'eve') => (
      <AwaitedPlayers
        seats={[...seats, watcher]}
        playerId={playerId}
        hostPlayerId="dana"
        onAway={jest.fn()}
        pendingSlots={['Bea']}
        disconnectedSlots={['Bea']}
        away={{
          marked: [],
          reconnecting,
          votes: [{ slotId: 'Dana', by: 'dana', standIn: 'gives-up' }],
        }}
      />
    );
    const { rerender } = render(view(['bea']));
    expect(screen.getByText('Spectating')).toBeVisible();
    expect(screen.getByText(/After 20 seconds, Dana/)).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(view([]));
    expect(screen.getByText('Spectating')).toBeVisible();
    expect(screen.getByText(/Dana decides who plays for Bea/)).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/concede|vote|gives-up/i)).toBeNull();
    rerender(view([], 'cal'));
    expect(screen.queryByText('Spectating')).toBeNull();
    rerender(view([], 'dana'));
    expect(screen.queryByText('Spectating')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Take Over For Bea' }),
    ).toBeEnabled();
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
    expect(check.closest('[data-battle-row]')).toHaveTextContent(
      'Ask if Bea is here?',
    );
    expect(check).toHaveAccessibleDescription(
      /Ask if Bea is here.*30 seconds.*away/i,
    );
    expect(screen.getByText('Waiting for Bea to agree.')).toAppearBefore(
      screen.getByText('You chose the computer.'),
    );
    expect(onAway).not.toHaveBeenCalled();
    expect(screen.getByText('Waiting for Bea to agree.')).toAppearBefore(check);
    rerender(view('bea'));
    expect(screen.getByText('Dana chose the computer.')).toBeVisible();
    expect(screen.getByText('To keep waiting, do nothing.')).toBeVisible();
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

  it('keeps concession reachable under Match Options and still asks before sending', () => {
    const send = jest.fn();
    render(
      <PauseConcession>
        <ConcedeControl enabled authorityKey="cal" onConcede={send} />
      </PauseConcession>,
    );
    const options = screen.getByRole('group', { name: 'Match Options' });
    const concede = screen.getByRole('button', { name: 'Concede' });
    expect(options).not.toHaveClass('mt-2');
    expect(options).not.toHaveClass('pt-2');
    expect(options).toContainElement(concede);
    expect(concede).toBeVisible();
    fireEvent.click(concede);
    expect(
      screen.getByRole('dialog', { name: 'Concede Match?' }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(send).not.toHaveBeenCalled();
  });

  it('distinguishes confirming the vote from opening the decision', () => {
    render(vote({ ...proposal, agreed: false, open: [], by: ['Dana'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Agree to Concede' }));
    expect(screen.getByRole('button', { name: 'Confirm Vote' })).toBeVisible();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      /your side loses immediately/,
    );
    expect(onConcede).not.toHaveBeenCalled();
  });

  it('keeps a missing teammate’s deadline visible during the vote', () => {
    render(
      vote({
        ...proposal,
        agreed: false,
        by: ['Dana'],
        reconnecting: ['Bea'],
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Agree to Concede' }));
    expect(screen.getByRole('button', { name: 'Confirm Vote' })).toBeVisible();
    expect(
      screen.getByText(/If Bea stays offline for 20 seconds/),
    ).toBeVisible();
  });

  it('states the remaining team’s agreement once when the last unanswered teammate leaves', () => {
    render(vote({ ...proposal, open: [] }));
    expect(screen.getByTestId('concession-notice')).toHaveTextContent(
      'All teammates still here and fighting have agreed.Your side loses if you confirm.',
    );
    expect(screen.queryByText(/No more votes/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Take Back' })).toBeEnabled();
  });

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
