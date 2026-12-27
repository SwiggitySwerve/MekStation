/**
 * The approved edge controls render the same compact-* buttons on every live
 * width. Wide screens add only the full unit name and a reachable Pass.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { Facing, GamePhase, GameSide, TokenUnitType } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../../GameplayLayout.render';
import type { IBattleSurface } from '../BattleSurface';

import { movementDecision } from '../../MovementIntentComposer/movementDecision';
import { BattleControls } from '../BattleControls';
import { BattleSurface } from '../BattleSurface';
import { BattleTopControls } from '../BattleTopControls';
import { BattleUnitChip } from '../BattleUnitChip';

jest.mock('../FocusedMovementEffects', () => ({
  FocusedMovementEffects: () => null,
}));
jest.mock('../../turnSequence/turnPresentation', () => ({
  turnStage: () => 'Movement',
  turnInstruction: () => 'Move your unit',
}));

const NAMES: Record<string, string> = {
  a: 'Atlas AS7-D',
  b: 'Blackjack BJ-1',
  e: 'Marauder MAD-3R',
};

function view(phoneLayout = false, hosted = false): IGameplayLayoutViewProps {
  return {
    session: {
      config: { turnLimit: 15 },
      currentState: {
        turn: 2,
        phase: GamePhase.Movement,
        crippleVictory: { threshold: 50, crippledAtStart: [] },
      },
      units: Object.entries(NAMES).map(([id, name]) => ({
        id,
        name,
        side: id === 'e' ? GameSide.Opponent : GameSide.Player,
      })),
    },
    phaseQueueProjection: {
      activeUnitId: 'a',
      activeSide: GameSide.Player,
      unresolvedUnits: ['a'],
    },
    playerSide: GameSide.Player,
    serverBattle: hosted
      ? {
          mode: 'hosted',
          sideNames: {
            [GameSide.Player]: 'Alpha',
            [GameSide.Opponent]: 'Bravo',
          },
        }
      : undefined,
    eventActorLookup: NAMES,
    isHiddenFromViewer: () => false,
    commandedBy: () => undefined,
    selectedUnitId: null,
    phoneLayout,
    layout: { eventLogCollapsed: true },
    controls: {
      view3d: { active: false },
      locatedUnitIds: new Set(['a', 'b']),
      centerOnUnit: jest.fn(),
    },
    visibleEvents: [],
  } as unknown as IGameplayLayoutViewProps;
}

function surface(desktop: boolean, focusUnit = jest.fn()): IBattleSurface {
  return {
    desktop,
    panel: null,
    hud: null,
    map: null,
    facing: null,
    menu: null,
    commit: null,
    inspect: jest.fn(),
    activeId: 'a',
    focusedId: null,
    movementActor: null,
    canFocus: (id: string) => id !== 'e',
    focusUnit,
  } as unknown as IBattleSurface;
}

function within(
  desktop: boolean,
  node: React.ReactNode,
  focusUnit = jest.fn(),
) {
  return render(
    <BattleSurface.Provider value={surface(desktop, focusUnit)}>
      {node}
    </BattleSurface.Provider>,
  );
}

it.each([false])(
  'shares the compact top controls when desktop=%s',
  (desktop) => {
    const show = jest.fn();
    within(
      desktop,
      <BattleTopControls
        view={view()}
        panel={null}
        show={show}
        history={null}
      />,
    );
    const status = screen.getByTestId('compact-status');
    expect(status).toHaveAttribute('aria-controls', 'compact-battle-panel');
    expect(status).toHaveTextContent('Cripple 50% · 15 Turns');
    expect(screen.getByTestId('battle-goal')).toHaveAttribute(
      'title',
      expect.stringMatching(/A side loses once 50% of its units are crippled/),
    );
    for (const id of [
      'compact-menu',
      'compact-map',
      'compact-terrain',
      'compact-targeting',
    ])
      expect(screen.getByTestId(id)).toBeInTheDocument();
    fireEvent.click(status);
    expect(show).toHaveBeenCalledWith('roster', status);
  },
);

describe('the count of units left to act', () => {
  const pendingView = (unresolvedUnits: string[], active = 'b') => {
    const base = view();
    return {
      ...base,
      phaseQueueProjection: {
        ...base.phaseQueueProjection,
        activeUnitId: active,
        unresolvedUnits,
      },
    };
  };
  const top = (shown: IGameplayLayoutViewProps) => (
    <BattleTopControls
      view={shown}
      panel={null}
      show={jest.fn()}
      history={null}
    />
  );

  it('goes to the unit that acts now, then on through the units the viewer knows', () => {
    const shown = pendingView(['a', 'e', 'b']);
    within(true, top(shown));
    const count = screen.getByTestId('compact-pending');
    expect(count).toHaveTextContent('3 Units Left');
    expect(count).toHaveAccessibleName('3 left to act. Show Blackjack BJ-1');
    fireEvent.click(count);
    // The enemy is counted, but its place is unknown: it is never named.
    expect(count).toHaveAccessibleName('3 left to act. Show Atlas AS7-D');
    fireEvent.click(count);
    fireEvent.click(count);
    expect(jest.mocked(shown.controls.centerOnUnit).mock.calls).toEqual([
      ['b'],
      ['a'],
      ['b'],
    ]);
  });

  it('does not name a contact the viewer only remembers', () => {
    within(
      true,
      top({ ...pendingView(['a']), isHiddenFromViewer: (id) => id === 'a' }),
    );
    expect(screen.getByTestId('compact-pending')).toHaveAccessibleName(
      '1 left to act. Show Unknown Contact',
    );
  });

  it('only counts when no waiting unit can be shown, and goes when none waits', () => {
    const hidden = within(true, top(pendingView(['e'], 'e')));
    expect(screen.getByTestId('compact-pending')).toHaveTextContent(
      '1 Unit Left',
    );
    expect(screen.getByTestId('compact-pending')).toBeDisabled();
    expect(screen.getByTestId('compact-pending')).toHaveAccessibleName(
      '1 left to act',
    );
    hidden.unmount();
    within(true, top(pendingView([])));
    expect(screen.queryByTestId('compact-pending')).toBeNull();
  });
});

it('gives a wide name pill the full name, adjacent cycling and the team roster', () => {
  const show = jest.fn();
  const focusUnit = jest.fn();
  within(
    true,
    <BattleUnitChip view={view()} panel={null} show={show} />,
    focusUnit,
  );
  const pill = screen.getByTestId('compact-focus');
  expect(pill).toHaveTextContent('Atlas AS7-D');
  expect(screen.getByTestId('compact-unit')).toHaveAccessibleName(
    'Inspect Atlas AS7-D',
  );
  const previous = screen.getByRole('button', { name: 'Previous ally' });
  const next = screen.getByRole('button', { name: 'Next ally' });
  expect(previous.nextElementSibling).toBe(next);
  fireEvent.click(next);
  expect(focusUnit).toHaveBeenCalledWith('b');
  fireEvent.click(pill);
  expect(show).toHaveBeenCalledWith('team', pill);
  expect(pill).toHaveAttribute('aria-controls', 'compact-battle-panel');
});

it.each([false, true])(
  'only identifies a visible enemy in the hosted chip when desktop=%s',
  (desktop) => {
    const base = view(!desktop, true);
    const shown = {
      ...base,
      phaseQueueProjection: {
        ...base.phaseQueueProjection,
        activeUnitId: 'e',
        activeSide: GameSide.Opponent,
      },
    };
    const chip = (hidden: boolean) => (
      <BattleSurface.Provider value={surface(desktop)}>
        <BattleUnitChip
          view={{ ...shown, isHiddenFromViewer: (id) => hidden && id === 'e' }}
          panel={null}
          show={jest.fn()}
        />
      </BattleSurface.Provider>
    );
    const { rerender } = render(chip(false));
    const roster = screen.getByTestId('compact-focus');
    expect(roster.querySelector('strong')?.textContent).toBe(
      desktop ? NAMES.e : 'Marauder',
    );
    expect(roster).toHaveAccessibleName('Enemy Marauder MAD-3R, team roster');
    expect(roster).toHaveAccessibleDescription('You · Alpha');
    const viewer = screen.getByText('You · Alpha');
    expect(viewer).toBeVisible();
    expect(viewer.closest('button')).toBeNull();
    expect(viewer.closest('[data-map-fit-inset]')).not.toBeNull();
    expect(roster).toHaveTextContent('Enemy');

    rerender(chip(true));
    expect(roster).toHaveAccessibleName('Forces, team roster');
    expect(roster).toHaveAccessibleDescription('You · Alpha');
    expect(roster).not.toHaveTextContent(/Enemy|Marauder|Bravo/);
    expect(screen.queryByTestId('compact-unit')).toBeNull();
  },
);

it('leaves one roster opener in the unit corner when there is no unit to inspect', () => {
  const show = jest.fn();
  const initial = view();
  const waiting = {
    ...initial,
    phaseQueueProjection: {
      ...initial.phaseQueueProjection,
      activeUnitId: null,
    },
  };
  within(true, <BattleUnitChip view={waiting} panel={null} show={show} />);
  const pill = screen.getByTestId('compact-focus');
  expect(pill).toHaveTextContent('Forces');
  expect(screen.queryByTestId('compact-unit')).toBeNull();
  fireEvent.click(pill);
  expect(show).toHaveBeenCalledWith('team', pill);
});

it('keeps the phone pill short and leaves the record sheet to the roster', () => {
  within(
    false,
    <BattleUnitChip view={view(true)} panel={null} show={jest.fn()} />,
  );
  expect(screen.getByTestId('compact-focus')).not.toHaveTextContent(
    'Atlas AS7-D',
  );
  expect(screen.queryByTestId('compact-unit')).toBeNull();
  expect(screen.getByRole('button', { name: 'Previous ally' })).toBeVisible();
});

it.each([
  [true, 1],
  [false, 0],
])(
  'shows one Pass during movement only on wide screens (desktop=%s)',
  (desktop, count) => {
    const onPass = jest.fn();
    within(
      desktop,
      <BattleControls
        view={view()}
        choosing={false}
        panel={null}
        show={jest.fn()}
        history={null}
        passOnly={undefined}
        passBeside={desktop}
        passControl={{
          unitName: 'Atlas',
          disabled: false,
          onPass,
          stay: 'hold',
        }}
        decision={null}
        facingHost={jest.fn()}
        setFeedback={jest.fn()}
        setSystems={jest.fn()}
        stepsFolded={false}
      />,
    );
    const pass = screen.queryAllByRole('button', { name: 'Pass Activation' });
    expect(pass).toHaveLength(count);
    if (count) {
      fireEvent.click(pass[0]);
      expect(onPass).toHaveBeenCalledTimes(1);
    }
    expect(screen.getByTestId('compact-orders')).toBeInTheDocument();
  },
);

it('says which of its two orders lands a flying WiGE vehicle', () => {
  within(
    true,
    <BattleControls
      view={view()}
      choosing={false}
      panel={null}
      show={jest.fn()}
      history={null}
      passOnly={undefined}
      passBeside
      holdHost={jest.fn()}
      passControl={{
        unitName: 'Pegasus',
        disabled: false,
        onPass: jest.fn(),
        stay: 'both',
      }}
      decision={movementDecision(0, [], null)}
      facingHost={jest.fn()}
      setFeedback={jest.fn()}
      setSystems={jest.fn()}
      stepsFolded={false}
    />,
  );
  expect(screen.getByTestId('compact-hold')).toHaveTextContent('Lands');
  expect(screen.getByTestId('compact-pass')).toHaveTextContent('Stays Up');
});

it('distinguishes viewing a visible unit from commanding it without naming hidden units', () => {
  const chip = (selectedUnitId: string | null, hidden = false) => (
    <BattleSurface.Provider value={{ ...surface(true), serverMode: 'hosted' }}>
      <BattleUnitChip
        view={{ ...view(), selectedUnitId, isHiddenFromViewer: () => hidden }}
        panel={null}
        show={jest.fn()}
      />
    </BattleSurface.Provider>
  );
  const { rerender } = render(chip(null));
  const focus = screen.getByTestId('compact-focus');
  expect(focus).toHaveTextContent(/Viewing\s*Atlas/);
  expect(focus).toHaveAccessibleName(/Viewing Atlas/);
  rerender(chip('a'));
  expect(focus).not.toHaveTextContent('Viewing');
  rerender(chip(null, true));
  expect(focus).toHaveAccessibleName('Forces, team roster');
});

it('matches the viewed Atlas to its public map side and counts only visible teammates', () => {
  const base = view(true);
  const units = ['a', 'e', 'z'].map((id) => ({
    ...base.session.units[0],
    id,
    name: NAMES.a,
    side: id === 'e' ? GameSide.Opponent : GameSide.Player,
  }));
  const chip = (focusedId: string, reveal = false) => {
    const tokens: IGameplayLayoutViewProps['tokens'] = units.map(
      ({ id, side, name }) => ({
        unitType: TokenUnitType.Mech,
        position: { q: 0, r: 0 },
        facing: Facing.North,
        isSelected: false,
        isValidTarget: false,
        isDestroyed: false,
        unitId: id,
        name,
        side,
        designation: 'AS7-D',
        fogStatus: id === 'z' && !reveal ? 'lastKnown' : 'visible',
      }),
    );
    return (
      <BattleSurface.Provider
        value={{ ...surface(false), serverMode: 'hosted', focusedId }}
      >
        <BattleUnitChip
          view={{
            ...base,
            tokens,
            session: { ...base.session, units },
            eventActorLookup: { a: NAMES.a, e: NAMES.a, z: NAMES.a },
            isHiddenFromViewer: (id) => id === 'z' && !reveal,
          }}
          panel={null}
          show={jest.fn()}
        />
      </BattleSurface.Provider>
    );
  };
  const { rerender } = render(chip('e'));
  const focus = screen.getByTestId('compact-focus');
  expect(focus.querySelector('strong')).toHaveTextContent(/^Atlas$/);
  expect(focus.querySelector('strong')).toHaveAttribute(
    'data-side',
    GameSide.Opponent,
  );
  expect(focus).toHaveAccessibleName(
    'Viewing Atlas AS7-D, opposing, team roster',
  );
  rerender(chip('a'));
  expect(focus.querySelector('strong')).toHaveTextContent(/^Atlas$/);
  expect(focus.querySelector('strong')).toHaveAttribute(
    'data-side',
    GameSide.Player,
  );
  expect(focus).toHaveAccessibleName(
    'Viewing Atlas AS7-D, allied, team roster',
  );
  rerender(chip('a', true));
  expect(focus.querySelector('strong')).toHaveTextContent(/^Atlas 1$/);
  rerender(chip('z'));
  expect(focus).toHaveAccessibleName('Forces, team roster');
  expect(focus.querySelector('[data-side]')).toBeNull();
});
