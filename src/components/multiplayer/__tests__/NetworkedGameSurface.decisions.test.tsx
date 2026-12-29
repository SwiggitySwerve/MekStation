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
    const onAway = jest.fn();
    const view = (reconnecting: string[]) => (
      <MatchPauseOverlay
        info={{ ...paused, pendingSlots: ['Bea'] }}
        rejoin={<button>Network Help</button>}
        players={{
          seats,
          playerId: 'dana',
          hostPlayerId: 'dana',
          disconnectedSlots: ['Bea'],
          away: { marked: [], votes: [], reconnecting },
          onAway,
        }}
      />
    );
    const { rerender } = render(view(['bea']));
    const toggle = screen.getByRole('button', { name: 'Pause Options' });
    fireEvent.click(toggle);
    screen.getByRole('button', { name: 'Network Help' }).focus();
    const list = screen
      .getByRole('alertdialog')
      .querySelector('[data-battle-scroll]')!;
    list.scrollTop = 180;
    rerender(view([]));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
    expect(onAway).not.toHaveBeenCalled();
    expect(list.scrollTop).toBe(0);
    const question = screen.getByText('Choose a substitute');
    expect(screen.getByText('Bea is away')).toBeVisible();
    const row = question.closest('[data-battle-row]');
    expect(list).not.toContainElement(question);
    expect(question).toAppearBefore(screen.getByText('Network Help'));
    for (const name of ['Take Over For Bea', 'Let The Computer Play For Bea']) {
      const answer = screen.getByRole('button', { name });
      expect(row).toContainElement(answer);
      expect(answer.textContent).toBe('');
    }
    fireEvent.click(toggle);
    list.scrollTop = 120;
    rerender(view([]));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(list.scrollTop).toBe(120);
  });

  it('reveals a new presence check once without answering it', () => {
    const onAway = jest.fn();
    const view = (asked: string[]) => (
      <MatchPauseOverlay
        info={paused}
        rejoin={<button>Network Help</button>}
        players={{
          seats,
          playerId: 'dana',
          hostPlayerId: 'dana',
          away: { marked: [], votes: [], asked },
          onAway,
        }}
      />
    );
    const { rerender } = render(view([]));
    const toggle = screen.getByRole('button', { name: 'Pause Options' });
    fireEvent.click(toggle);
    rerender(view(['bea']));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    rerender(view(['dana']));
    expect(screen.getByText(/Still here\?/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'I Am Here' })).toBeVisible();
    expect(toggle).toHaveFocus();
    fireEvent.click(toggle);
    rerender(view(['dana']));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(onAway).not.toHaveBeenCalled();
  });

  it('pairs the return action with its question outside the scrolling list', () => {
    const onAway = jest.fn();
    render(
      <MatchPauseOverlay
        info={paused}
        players={{
          seats,
          playerId: 'cal',
          hostPlayerId: 'dana',
          onAway,
          away: { marked: ['cal'], votes: [] },
        }}
      />,
    );
    const back = screen.getByRole('button', { name: 'I Am Back' });
    expect(back.closest('[data-battle-scroll]')).toBeNull();
    expect(back.closest('[data-battle-row]')).toHaveTextContent(
      'You’re away. Return?',
    );
    expect(back.textContent).toBe('');
    fireEvent.click(back);
    expect(onAway.mock.calls).toEqual([[{ kind: 'EndAway' }]]);
  });

  it('pins the approval icon and leads with the proposal before secondary instructions', () => {
    const onAway = jest.fn();
    render(
      <MatchPauseOverlay
        info={paused}
        players={{
          seats,
          disconnectedSlots: paused.pendingSlots,
          playerId: 'bea',
          hostPlayerId: 'dana',
          onAway,
          away: {
            marked: [],
            votes: [{ by: 'dana', slotId: 'Cal', standIn: 'computer' }],
          },
        }}
      />,
    );
    const approve = screen.getByRole('button', {
      name: 'Agree to Computer Control for Cal',
    });
    expect(approve.closest('[data-battle-scroll]')).toBeNull();
    expect(approve.closest('[data-battle-row]')).toHaveTextContent(
      'Computer plays?',
    );
    expect(approve).toHaveAttribute(
      'title',
      'Agree to Computer Control for Cal',
    );
    expect(approve.textContent).toBe('');
    expect(approve).toHaveAttribute('data-battle-action', 'primary');
    expect(approve).toHaveAccessibleDescription('Dana chose the computer.');
    expect(screen.getByText('Dana chose the computer.')).toAppearBefore(
      screen.getByText(/Dana and you must agree/),
    );
    fireEvent.click(approve);
    expect(onAway.mock.calls).toEqual([
      [{ kind: 'MarkSeatAi', slotId: 'Cal' }],
    ]);
  });

  it('keeps the decision and reconnect interval ahead of network help and navigation', () => {
    render(
      <MatchPauseOverlay
        info={paused}
        rejoin={<button>Help Friends Rejoin</button>}
        footer={<button>Back</button>}
        players={{
          seats,
          disconnectedSlots: paused.pendingSlots,
          playerId: 'dana',
          hostPlayerId: 'dana',
          onAway: jest.fn(),
          away: { marked: [], votes: [], reconnecting: ['cal'] },
        }}
      />,
    );
    const pause = screen.getByRole('alertdialog', { name: 'Match Paused' });
    expect(pause).toHaveFocus();
    expect(pause).not.toHaveTextContent('Battle controls are paused.');
    const choice = screen.getByText(
      /You and Bea can choose a substitute after 20 s/,
    );
    expect(screen.getByText('Cal is away')).toBeVisible();
    expect(pause).not.toHaveTextContent(
      /No time limit|resumes next phase|come back/,
    );
    expect(pause.textContent?.match(/Cal/g)).toHaveLength(1);
    expect(
      screen.queryByRole('button', { name: 'Help Friends Rejoin' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pause Options' }));
    const help = screen.getByRole('button', { name: 'Help Friends Rejoin' });
    expect(choice).toAppearBefore(help);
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
    expect(
      screen.getByText(/Dana can choose a substitute after 20 s/),
    ).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(view([]));
    expect(screen.getByText('Spectating')).toBeVisible();
    expect(screen.getByText(/Dana chooses the substitute/)).toBeVisible();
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

  it('offers just the personal takeover when the computer vote is in', () => {
    render(
      <AwaitedPlayers
        seats={seats.map((seat) => ({ ...seat, side: 'Alpha' as const }))}
        pendingSlots={paused.pendingSlots}
        disconnectedSlots={paused.pendingSlots}
        playerId="dana"
        hostPlayerId="dana"
        onAway={jest.fn()}
        away={{
          marked: [],
          votes: [{ by: 'dana', slotId: 'Cal', standIn: 'computer' }],
        }}
      />,
    );
    const takeOver = screen.getByRole('button', { name: 'Take Over For Cal' });
    expect(takeOver.closest('[data-battle-row]')).toHaveTextContent(
      'Take over?',
    );
    expect(takeOver).toHaveAttribute('title', 'Take Over For Cal');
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
    expect(check.closest('[data-battle-row]')).toHaveTextContent(
      'Check on Bea?',
    );
    expect(check).toHaveAccessibleDescription(/Check on Bea.*away after 30 s/i);
    expect(screen.getByText('Waiting for Bea to agree.')).toAppearBefore(
      screen.getByText('You chose the computer.'),
    );
    expect(onAway).not.toHaveBeenCalled();
    expect(screen.getByText('Waiting for Bea to agree.')).toAppearBefore(check);
    rerender(view('bea'));
    expect(screen.getByText('Dana chose the computer.')).toBeVisible();
    expect(screen.getByText('Computer plays?')).toBeVisible();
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
