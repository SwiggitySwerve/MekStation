import { render, screen, fireEvent } from '@testing-library/react';
// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import React from 'react';

import {
  GamePhase,
  GameSide,
  GameStatus,
  type IGameEvent,
} from '@/types/gameplay';
import {
  createAttackDeclaredEvent,
  createAttackResolvedEvent,
  createInitiativeRolledEvent,
  createUnitDestroyedEvent,
} from '@/utils/gameplay/gameEvents';

import { InitiativeDecision, VolleyReview } from '../TurnReadout';

it('shows both sides of the roll and offers the choice only to its winner', () => {
  const events = [
    createInitiativeRolledEvent(
      'g',
      5,
      2,
      7,
      8,
      GameSide.Player,
      GameSide.Opponent,
      { playerModifier: 2, opponentModifier: 0 },
    ),
  ];
  const choose = jest.fn();
  const props = { turn: 2, winner: GameSide.Player, events, onChoose: choose };
  const { rerender } = render(
    <InitiativeDecision {...props} viewer={GameSide.Opponent} />,
  );
  expect(screen.queryByRole('button', { name: 'Go first' })).toBeNull();
  rerender(<InitiativeDecision {...props} viewer={GameSide.Player} />);
  expect(screen.getByText(/7 \+ 2 = 9/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Go first' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Let the enemy go first' }),
  );
  expect(choose.mock.calls).toEqual([[GameSide.Player], [GameSide.Opponent]]);
});
it('describes blocked initiative buttons with the given reason only', () => {
  const props = {
    turn: 2,
    winner: GameSide.Player,
    viewer: GameSide.Player,
    events: [],
    onChoose: jest.fn(),
  };
  const { rerender } = render(
    <InitiativeDecision {...props} busy describedBy="why" />,
  );
  for (const name of ['Go first', 'Let the enemy go first'])
    expect(screen.getByRole('button', { name })).toHaveAttribute(
      'aria-describedby',
      'why',
    );
  rerender(<InitiativeDecision {...props} />);
  expect(screen.getByRole('button', { name: 'Go first' })).not.toHaveAttribute(
    'aria-describedby',
  );
});
it.each([false, true])(
  'walks through hits, misses and a takedown after lock without changing the log (compact %s)',
  (compact) => {
    const events: IGameEvent[] = [
      createAttackResolvedEvent(
        'g',
        4,
        2,
        'x',
        'y',
        'w',
        8,
        7,
        true,
        'left_arm',
        7,
        3,
        'front',
        null,
      ),
      createUnitDestroyedEvent(
        'g',
        5,
        2,
        GamePhase.WeaponAttack,
        'y',
        'damage',
      ),
      createAttackResolvedEvent(
        'g',
        6,
        2,
        'y',
        'x',
        'h',
        3,
        5,
        false,
        undefined,
        undefined,
        2,
        'right',
        null,
      ),
    ];
    const before = JSON.stringify(events);
    const props = {
      compact,
      collapsible: true,
      events,
      names: { x: 'Sun', y: 'Moon' },
      weaponNames: { w: 'Blue', h: 'Amber' },
    };
    const state = {
      sequencedTurns: true as const,
      turn: 2,
      phase: GamePhase.WeaponAttack,
      status: GameStatus.Active,
    };
    const { rerender } = render(<VolleyReview {...props} state={state} />);
    expect(
      screen.queryByRole('region', { name: 'Shooting results' }),
    ).toBeNull();
    rerender(
      <VolleyReview
        {...props}
        state={{ ...state, phase: GamePhase.PhysicalAttack }}
      />,
    );
    const panel = screen.getByRole('region', { name: 'Shooting results' });
    expect(panel).toHaveTextContent('1 of 2');
    expect(panel).toHaveTextContent(
      /Sun.*Blue hit Moon.*rolled 8, needed 7\+.*7 damage.*left arm/i,
    );
    expect(panel).toHaveTextContent(/Moon destroyed/i);
    const next = screen.getByRole('button', { name: 'Next shot' });
    expect(next.textContent).toBe(compact ? '' : 'Next');
    expect(
      screen.getByRole('button', { name: 'Previous shot' }).textContent,
    ).toBe(compact ? '' : 'Previous');
    fireEvent.click(next);
    expect(panel).toHaveTextContent('2 of 2');
    expect(panel).toHaveTextContent(
      /Moon.*Amber missed Sun.*rolled 3, needed 5\+/,
    );
    expect(panel).not.toHaveTextContent(/destroyed/i);
    const collapse = screen.getByRole('button', {
      name: 'Hide shooting results',
    });
    collapse.focus();
    fireEvent.click(collapse);
    expect(panel).not.toHaveTextContent(/Amber|missed/i);
    expect(screen.queryByRole('button', { name: 'Previous shot' })).toBeNull();
    const show = screen.getByRole('button', { name: 'Show shooting results' });
    expect(show).toHaveFocus();
    expect(show).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(show);
    expect(collapse).toHaveFocus();
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toHaveTextContent('2 of 2');
    expect(panel).toHaveTextContent(/Moon.*Amber missed Sun/i);
    expect(screen.getByRole('button', { name: 'Next shot' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous shot' }));
    expect(panel).toHaveTextContent('1 of 2');
    expect(JSON.stringify(events)).toEqual(before);
    fireEvent.click(collapse);
    rerender(
      <VolleyReview
        {...props}
        events={events.map((event) => ({ ...event, turn: 3 }))}
        state={{ ...state, turn: 3, phase: GamePhase.PhysicalAttack }}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Hide shooting results' }),
    ).toBeVisible();
    expect(
      screen.getByRole('region', { name: 'Shooting results' }),
    ).toHaveTextContent('1 of 2');
    rerender(
      <VolleyReview
        {...props}
        state={{ ...state, status: GameStatus.Completed }}
      />,
    );
    expect(
      screen.getByRole('region', { name: 'Shooting results' }),
    ).toBeVisible();
  },
);

it('reads each unit’s own revealed mount name in the shot pager', () => {
  const declaration = (
    sequence: number,
    attacker: string,
    weaponName: string,
  ) =>
    createAttackDeclaredEvent(
      'g',
      sequence,
      2,
      attacker,
      'z',
      ['mount'],
      7,
      [],
      [{ weaponId: 'mount', weaponName, heat: 2, damage: 5 }],
    );
  const events = [
    declaration(1, 'x', 'Laser'),
    declaration(2, 'y', 'AC/20'),
    createAttackResolvedEvent(
      'g',
      3,
      2,
      'x',
      'z',
      'mount',
      9,
      7,
      true,
      'left_arm',
      5,
    ),
    createAttackResolvedEvent('g', 4, 2, 'y', 'z', 'mount', 6, 7, false),
  ];
  render(
    <VolleyReview
      state={{
        sequencedTurns: true,
        turn: 2,
        phase: GamePhase.PhysicalAttack,
        status: GameStatus.Active,
      }}
      names={{ x: 'Sun', y: 'Moon', z: 'Star' }}
      events={events}
    />,
  );
  const panel = screen.getByRole('region', { name: 'Shooting results' });
  expect(panel).toHaveTextContent('Sun Laser hit Star');
  const next = screen.getByRole('button', { name: 'Next shot' });
  const previous = screen.getByRole('button', { name: 'Previous shot' });
  next.focus();
  fireEvent.click(next);
  expect(panel).toHaveTextContent('Moon AC/20 missed Star');
  expect(next).toBeDisabled();
  expect(previous).toHaveFocus();
  fireEvent.click(previous);
  expect(panel).toHaveTextContent('Sun Laser hit Star');
  expect(previous).toBeDisabled();
  expect(next).toHaveFocus();
});

it('keeps a two-digit shot count as one unbroken, readable unit', () => {
  const events = Array.from({ length: 12 }, (_, i) =>
    createAttackResolvedEvent('g', i + 1, 2, 'x', 'y', 'w', 4, 7, false),
  );
  render(
    <VolleyReview
      compact
      collapsible
      state={{
        sequencedTurns: true,
        turn: 2,
        phase: GamePhase.PhysicalAttack,
        status: GameStatus.Active,
      }}
      events={events}
      names={{ x: 'Sun', y: 'Moon' }}
    />,
  );
  for (let i = 0; i < 9; i += 1)
    fireEvent.click(screen.getByRole('button', { name: 'Next shot' }));
  const count = screen.getByText('10 of 12');
  expect(count).toHaveClass('whitespace-nowrap');
  expect(count).not.toHaveAttribute('aria-hidden');
  expect(count.parentElement?.textContent?.replace(/\s+/g, ' ')).toBe(
    'Shooting results · 10 of 12',
  );
});

it.each([
  [{}, ''],
  [{ location: 'left_arm' }, ': Left Arm'],
  [{ damage: 0 }, ': 0 damage'],
  [{ damage: 3, location: 'left_arm' }, ': 3 damage to Left Arm'],
] as const)(
  'reports only the delivered details for a redacted hit %j',
  (details, expected) => {
    const hit = createAttackResolvedEvent(
      'g',
      1,
      2,
      'x',
      'y',
      'mount',
      9,
      6,
      true,
    );
    const event = {
      ...hit,
      actorId: undefined,
      payload: {
        targetId: 'y',
        roll: 9,
        toHitNumber: 6,
        hit: true,
        ...details,
      },
    };
    render(
      <VolleyReview
        state={{
          sequencedTurns: true,
          turn: 2,
          phase: GamePhase.PhysicalAttack,
          status: GameStatus.Active,
        }}
        events={[event]}
        names={{ x: 'Hidden', y: 'Moon' }}
      />,
    );
    const panel = screen.getByRole('region', { name: 'Shooting results' });
    expect(panel.querySelector('p')?.textContent).toBe(
      'Unidentified shot hit Moon (rolled 9, needed 6+)' + expected,
    );
  },
);
