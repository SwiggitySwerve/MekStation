/**
 * The approved edge controls render the same compact-* buttons on every live
 * width. Wide screens add only the full unit name and a reachable Pass.
 */
import '@testing-library/jest-dom';
import {
  fireEvent,
  render,
  screen,
  within as insideOf,
} from '@testing-library/react';
import React from 'react';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { SideMark } from '@/components/multiplayer/SideMark';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  TokenUnitType,
} from '@/types/gameplay';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { createAttackResolvedEvent } from '@/utils/gameplay/gameEvents';

import type { IGameplayLayoutViewProps } from '../../GameplayLayout.render';
import type { IBattleSurface } from '../BattleSurface';
import type { IBattlePanels } from '../useBattlePanels';

import { makeToken } from '../../HexMapDisplay/__tests__/mapFixtures.test-helpers';
import { HexMapDisplay } from '../../HexMapDisplay/HexMapDisplay';
import { movementDecision } from '../../MovementIntentComposer/movementDecision';
import { visibleVolley } from '../../turnSequence/TurnReadout';
import { BattleControls, RoundRoster } from '../BattleControls';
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
        units: {},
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
      initiativeOrder: ['a', 'e', 'b'],
      phase: GamePhase.Movement,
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

const panels = () =>
  ({
    surface: { panel: null, standing: false, phone: false },
    show: jest.fn(),
    setCommit: jest.fn(),
    setFacing: jest.fn(),
    setChecks: jest.fn(),
    setPosture: jest.fn(),
  }) as unknown as IBattlePanels;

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
      <BattleTopControls view={view()} panel={null} show={show} />,
    );
    const status = screen.getByTestId('compact-status');
    expect(status).toHaveAttribute('aria-controls', 'compact-battle-panel');
    // The goal takes no room on the bar: it is in the title and the open list.
    expect(status).not.toHaveTextContent('Cripple');
    expect(screen.queryByTestId('battle-goal')).toBeNull();
    expect(status.title).toMatch(
      /^Round 2\nMove your unit\nGoal: Cripple 50%\s·\s15\sRounds$/,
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

it('offers the targeting layers in 3D, which has no terrain layers', () => {
  const base = view();
  const battle = {
    ...base,
    controls: {
      ...base.controls,
      view3d: { ...base.controls.view3d, active: true },
    },
  };
  within(
    false,
    <BattleTopControls view={battle} panel={null} show={jest.fn()} />,
  );
  expect(screen.getByTestId('compact-map')).toBeInTheDocument();
  expect(screen.getByTestId('compact-targeting')).toBeInTheDocument();
  expect(screen.queryByTestId('compact-terrain')).toBeNull();
});

it('puts the targeting layers that 3D draws in their group', () => {
  const map = render(<div />).container;
  render(
    <BattleSurface.Provider
      value={{ ...surface(false), map, mapSection: 'Targeting' }}
    >
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[makeToken({ unitId: 'seen', sensorRange: 6 })]}
        selectedHex={null}
        view3dToggle={{ pressed: true, onToggle: jest.fn() }}
        boardOverride={() => <div />}
      />
    </BattleSurface.Provider>,
  );
  const arcs = insideOf(map).getByTestId('overlay-toggle-arcs');
  expect(arcs).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(arcs);
  expect(arcs).toHaveAttribute('aria-pressed', 'false');
  expect(insideOf(map).getByTestId('overlay-toggle-los')).toBeInTheDocument();
  expect(insideOf(map).queryByTestId('overlay-toggle-sensors')).toBeNull();
  expect(insideOf(map).queryByTestId('overlay-toggle-cover')).toBeNull();
});

it('keeps the map focus target on the board when layer controls move into the menu', () => {
  const tools = render(<div />).container;
  tools.hidden = true;
  const top = (phone: boolean) => (
    <BattleSurface.Provider value={{ ...surface(false), phone, tools }}>
      <BattleTopControls view={view(phone)} panel={null} show={jest.fn()} />
    </BattleSurface.Provider>
  );
  const { rerender } = render(top(false));
  const trigger = () =>
    Array.from(document.querySelectorAll('[data-map-panel-trigger]'));
  expect(trigger()).toEqual([screen.getByTestId('compact-map')]);
  rerender(top(true));
  expect(screen.getByTestId('compact-map')).not.toBeVisible();
  expect(trigger()).toEqual([screen.getByTestId('compact-menu')]);
  rerender(top(false));
  expect(trigger()).toEqual([screen.getByTestId('compact-map')]);
});

it.each([false, true])(
  'words, names and marks the turn bar the same way, phone=%s',
  (phone) => {
    const bar = (panel: 'menu' | null) => (
      <BattleSurface.Provider value={{ ...surface(false), phone }}>
        <BattleTopControls view={view(phone)} panel={panel} show={jest.fn()} />
      </BattleSurface.Provider>
    );
    const { rerender } = render(bar(null));
    expect(screen.getByTestId('compact-pending')).toHaveTextContent(/^1 Left$/);
    const status = screen.getByTestId('compact-status');
    expect(status).toHaveAccessibleName('Round 2 Movement, Turn Order');
    expect(status.querySelector('[data-icon-name]')).toBeNull();
    const menu = () =>
      screen
        .getByTestId('compact-menu')
        .querySelector('[data-icon-name]')!
        .getAttribute('data-icon-name');
    const row = status.closest('[data-battle-window="round"]');
    expect(row).toContainElement(screen.getByTestId('compact-menu'));
    expect(menu()).toBe('menu');
    rerender(bar('menu'));
    expect(menu()).toBe('menu');
  },
);

it.each(ALL_GAME_SIDES)(
  'shows one map marker for the active %s turn on a hosted phone',
  (activeSide) => {
    const base = view(true, true);
    const teammate = activeSide === base.playerSide;
    const game = {
      ...base,
      phaseQueueProjection: {
        ...base.phaseQueueProjection,
        activeSide,
        // A hidden opponent's side is public even when the unit is not.
        activeUnitId: teammate ? 'a' : null,
      },
      commandedBy: () => (teammate ? 'Dana' : undefined),
      phaseAdvanceControl: {
        label: teammate ? 'Waiting for Dana' : 'Waiting for opponent',
        waiting: true,
        disabled: true,
        onAdvance: jest.fn(),
      },
    };
    render(
      <BattleSurface.Provider value={{ ...surface(false), phone: true }}>
        <BattleTopControls view={game} panel={null} show={jest.fn()} />
      </BattleSurface.Provider>,
    );
    const waiting = screen.getByTestId('sp-advance-phase-button');
    expect(waiting).toHaveTextContent(
      teammate
        ? 'Dana’s Turn'
        : activeSide === GameSide.Opponent
          ? 'Bravo’s Turn'
          : 'Opponent’s Turn',
    );
    expect(waiting).toBeDisabled();
    const slot = waiting.closest('[data-side]')!;
    expect(slot).toHaveAttribute('data-side', activeSide);
    const markers = slot.querySelectorAll(':scope > span[aria-hidden="true"]');
    expect(markers).toHaveLength(1);
    const shared = render(<SideMark side={activeSide} />).container;
    expect(markers[0]).toEqual(shared.firstElementChild);
  },
);

it('folds the phone menu for an aircraft order and restores the same equipment controls', () => {
  const tools = render(<div />).container;
  const show = jest.fn();
  const bar = (airOrderOpen: boolean) => (
    <BattleSurface.Provider
      value={{ ...surface(false), phone: true, tools, airOrderOpen }}
    >
      <BattleTopControls view={view(true)} panel="equipment" show={show} />
    </BattleSurface.Provider>
  );
  const { rerender } = render(bar(false));
  const menu = screen.getByTestId('compact-menu');
  const equipment = screen.getByTestId('battle-equipment');
  for (const button of [menu, equipment])
    expect(button).toHaveAttribute('aria-expanded', 'true');
  rerender(bar(true));
  for (const button of [menu, equipment])
    expect(button).toHaveAttribute('aria-expanded', 'false');
  rerender(bar(false));
  for (const button of [menu, equipment]) {
    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'true');
  }
  expect(show).not.toHaveBeenCalled();
  fireEvent.click(menu);
  expect(show).toHaveBeenCalledWith('equipment', menu, undefined);
});

it('expands phase instructions without repeating pending units in the objective', () => {
  const base = view();
  const game = {
    ...base,
    phaseQueueProjection: { ...base.phaseQueueProjection, blockers: ['a'] },
    phaseAdvanceControl: { disabledReason: 'Atlas still needs to move.' },
  } as unknown as IGameplayLayoutViewProps;
  within(
    false,
    <BattleTopControls view={game} panel="goal" show={jest.fn()} />,
  );
  expect(screen.getByText(/Cripple 50%/)).toBeVisible();
  expect(
    screen.queryByText('Atlas still needs to move.', {
      selector: '[data-battle-row] span',
    }),
  ).toBeNull();
  const reason = screen.getByText('Move your unit', {
    selector: '[data-battle-row] span',
  });
  expect(reason).not.toBeVisible();
  const toggle = screen.getByRole('button', { name: 'Phase instructions' });
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(reason).toBeVisible();
  fireEvent.click(toggle);
  expect(reason).not.toBeVisible();
});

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
    <BattleTopControls view={shown} panel={null} show={jest.fn()} />
  );

  it('goes to the unit that acts now, then on through the units the viewer knows', () => {
    const shown = pendingView(['a', 'e', 'b']);
    within(true, top(shown));
    const count = screen.getByTestId('compact-pending');
    expect(count).toHaveTextContent('3 Left');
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

  it('keeps an unseen exit in the same count as the turn list', () => {
    within(
      true,
      top({
        ...pendingView(['a'], 'a'),
        isHiddenFromViewer: (id) => id === 'e',
      }),
    );
    expect(screen.getByTestId('compact-pending')).toHaveAccessibleName(
      '2 left to act. Show Atlas AS7-D',
    );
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
    expect(screen.getByTestId('compact-pending')).toHaveTextContent('1 Left');
    expect(screen.getByTestId('compact-pending')).toBeDisabled();
    expect(screen.getByTestId('compact-pending')).toHaveAccessibleName(
      '1 left to act',
    );
    hidden.unmount();
    within(true, top(pendingView([])));
    expect(screen.queryByTestId('compact-pending')).toBeNull();
  });
});

it('adds how the mission stands to the title, and no goal once the battle is over', () => {
  const live = view();
  const shown = (state: object) =>
    ({
      ...live,
      session: {
        ...live.session,
        currentState: { ...live.session.currentState, ...state },
      },
    }) as unknown as IGameplayLayoutViewProps;
  const mission = {
    mission: { kind: 'base', attacker: 'player', crippledAtStart: [] },
    objectives: {
      '0,0': {
        controlSide: 'player',
        holdProgress: 1,
        holdTurnsRequired: 2,
      },
    },
  };
  const bar = (state: object) => (
    <BattleSurface.Provider value={surface(true)}>
      <BattleTopControls view={shown(state)} panel={null} show={jest.fn()} />
    </BattleSurface.Provider>
  );
  const { rerender } = render(bar(mission));
  const status = () => screen.getByTestId('compact-status');
  expect(status().title.split('\n')).toEqual([
    'Round 2',
    'Move your unit',
    expect.stringMatching(/^Goal: Take the Base/),
    'You Hold It 1/2',
  ]);
  expect(status()).not.toHaveTextContent(/Base|Hold/);
  rerender(bar({ ...mission, status: GameStatus.Completed }));
  expect(status().title).toBe('Move your unit');
});

it('gives a wide name pill the full name, the team roster without repeated cycling buttons', () => {
  const show = jest.fn();
  const focusUnit = jest.fn();
  within(
    true,
    <BattleUnitChip view={view()} panel={null} show={show} />,
    focusUnit,
  );
  const pill = screen.getByTestId('compact-focus');
  expect(pill).toHaveTextContent('Atlas AS7-D');
  const sheet = screen.getByTestId('compact-unit');
  expect(sheet).toHaveAccessibleName('Inspect Atlas AS7-D');
  expect(sheet.querySelector('[data-icon-name="notebook"]')).not.toBeNull();
  expect(
    screen.queryByRole('button', { name: /^(Previous|Next) ally$/ }),
  ).toBeNull();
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

it('builds the side of the player the same on a phone, under a tap for the roster', () => {
  const shown = view(true, true);
  render(
    <BattleSurface.Provider value={{ ...surface(false), phone: true }}>
      <BattleUnitChip
        view={{ ...shown, selectedUnitId: 'a' }}
        panel={null}
        show={jest.fn()}
      />
    </BattleSurface.Provider>,
  );
  const roster = screen.getByTestId('compact-focus');
  expect(roster).toHaveAccessibleDescription('You · Alpha');
  const label = screen.getByText('You · Alpha');
  expect(label.closest('button')).toBeNull();
  expect(label.closest('[data-map-fit-inset]')).not.toBeNull();
  expect(screen.getAllByRole('button')).toEqual([roster]);
});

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
  expect(pill).toHaveAccessibleName('Forces, team roster');
  expect(pill.querySelector('svg')).toBeVisible();
  expect(screen.queryByTestId('compact-unit')).toBeNull();
  fireEvent.click(pill);
  expect(show).toHaveBeenCalledWith('team', pill);
});

it('keeps the phone pill short and leaves the record sheet to the roster', () => {
  render(
    <BattleSurface.Provider value={{ ...surface(false), phone: true }}>
      <BattleUnitChip view={view(true)} panel={null} show={jest.fn()} />
    </BattleSurface.Provider>,
  );
  expect(screen.getByTestId('compact-focus')).not.toHaveTextContent(
    'Atlas AS7-D',
  );
  expect(screen.queryByTestId('compact-unit')).toBeNull();
  // A phone swipes the pill for the next unit.
  expect(screen.queryByRole('button', { name: 'Previous ally' })).toBeNull();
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
        panels={panels()}
        dock={null}
        direct={false}
        passOnly={undefined}
        passControl={{
          unitName: 'Atlas',
          disabled: false,
          onPass,
          stay: 'hold',
        }}
        decision={null}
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

it('names the scheduled round in the computer battle roster', () => {
  const base = view();
  const state = base.session.currentState;
  const arriving = createDemoSession().currentState.units['unit-player-1'];
  within(
    true,
    <RoundRoster
      view={{
        ...base,
        shellMode: 'spectator',
        session: {
          ...base.session,
          currentState: {
            ...state,
            reinforcements: {
              a: { turn: 4, unit: { ...arriving, id: 'a' } },
              e: { turn: 100000, unit: { ...arriving, id: 'e' } },
            },
          },
        },
      }}
      panel="roster"
      dismiss={jest.fn()}
      roster={null}
    />,
  );
  expect(screen.getByText('Arrives Round 4')).toHaveTextContent('Atlas AS7-D');
  // A spare of the sandbox waits for no round, and is not listed.
  expect(screen.queryByText('Arrives Round 100000')).toBeNull();
});

it.each([false, true])(
  'names the shot review by count and keeps focus when opened (finished=%s)',
  (finished) => {
    const base = view();
    const state = {
      ...base.session.currentState,
      sequencedTurns: true as const,
      phase: GamePhase.PhysicalAttack,
      status: finished ? GameStatus.Completed : GameStatus.Active,
    };
    const controls = panels();
    function board(count: number, open = false) {
      const events = [
        createAttackResolvedEvent('g', 1, 2, 'a', 'e', 'ppc', 4, 7, false),
        createAttackResolvedEvent('g', 2, 2, 'a', 'e', 'ppc', 5, 7, false),
      ].slice(0, count);
      const shots = visibleVolley(state, events);
      const boardSurface: IBattleSurface = {
        ...surface(true),
        finished,
        panel: open ? 'log' : null,
        volley: { shots, current: shots[0], select: jest.fn() },
      };
      return (
        <BattleSurface.Provider value={boardSurface}>
          <BattleControls
            view={{
              ...base,
              session: { ...base.session, currentState: state },
              visibleEvents: events,
            }}
            choosing={false}
            panels={{ ...controls, surface: boardSurface }}
            dock={null}
            direct={false}
            passOnly={undefined}
            decision={null}
            setSystems={jest.fn()}
            stepsFolded={false}
          />
        </BattleSurface.Provider>
      );
    }
    const { rerender } = render(board(2));
    const button = screen.getByRole('button', { name: 'Review 2 shots' });
    expect(button).toHaveAttribute('title', 'Review 2 shots');
    expect(button).toHaveTextContent(/^2$/);
    rerender(board(1));
    expect(button).toHaveAccessibleName('Review 1 shot');
    expect(button).toHaveAttribute('title', 'Review 1 shot');
    button.focus();
    fireEvent.click(button);
    expect(controls.show).toHaveBeenCalledWith('log', button);
    rerender(board(1, true));
    expect(button).toHaveAccessibleName('Close Shots');
    expect(button).toHaveAttribute('title', 'Close Shots');
    expect(button).toHaveAttribute('aria-description', '1 shot');
    expect(button.querySelector('[data-icon-name="close"]')).toBeVisible();
    expect(button.textContent).toBe('');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveFocus();
    rerender(board(2, true));
    expect(button).toHaveAttribute('aria-description', '2 shots');
    expect(button.textContent).toBe('');
    rerender(board(2));
    expect(button).toHaveAccessibleName('Review 2 shots');
    expect(button).not.toHaveAttribute('aria-description');
    expect(button).toHaveTextContent(/^2$/);
    expect(button).toHaveFocus();
  },
);

it('says which of its two orders lands a flying WiGE vehicle', () => {
  within(
    true,
    <BattleControls
      view={view()}
      choosing={false}
      panels={panels()}
      dock={null}
      direct={false}
      passOnly={undefined}
      passControl={{
        unitName: 'Pegasus',
        disabled: false,
        onPass: jest.fn(),
        stay: 'both',
      }}
      decision={movementDecision(0, [], null)}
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
  const base = view(true, true);
  const show = jest.fn();
  const units = ['a', 'e', 'z'].map((id) => ({
    ...base.session.units[0],
    id,
    name: NAMES.a,
    side: id === 'e' ? GameSide.Opponent : GameSide.Player,
  }));
  const chip = (focusedId: string, reveal = false, computer = false) => {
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
        playedBy: computer ? 'computer' : undefined,
        fogStatus: id === 'z' && !reveal ? 'lastKnown' : 'visible',
      }),
    );
    return (
      <BattleSurface.Provider
        value={{
          ...surface(false),
          phone: true,
          serverMode: 'hosted',
          focusedId,
        }}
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
          show={show}
        />
      </BattleSurface.Provider>
    );
  };
  const { rerender } = render(chip('e'));
  const focus = screen.getByTestId('compact-focus');
  // The side caption already takes the first line of the 44px phone button.
  expect(focus).toHaveAccessibleDescription('You · Alpha');
  expect(focus).toHaveTextContent(/^Atlas$/);
  expect(focus.querySelector('[data-icon-name="eye"]')).toBeVisible();
  expect(focus.querySelector('strong')).toHaveAttribute(
    'data-side',
    GameSide.Opponent,
  );
  expect(focus).toHaveAccessibleName(
    'Viewing Atlas AS7-D, opposing, team roster',
  );
  fireEvent.click(focus);
  expect(show).toHaveBeenCalledWith('team', focus);
  rerender(chip('a'));
  expect(focus).toHaveTextContent(/^Atlas$/);
  expect(focus.querySelector('[data-icon-name="eye"]')).toBeVisible();
  expect(focus.querySelector('strong')).toHaveAttribute(
    'data-side',
    GameSide.Player,
  );
  expect(focus).toHaveAccessibleName(
    'Viewing Atlas AS7-D, allied, team roster',
  );
  rerender(chip('a', true));
  expect(focus.querySelector('strong')).toHaveTextContent(/^Atlas 1$/);
  rerender(chip('a', true, true));
  // Only the chassis can shrink. Keep the ordinal and AI mark outside it.
  expect(focus.querySelector('strong')).toHaveTextContent(/^Atlas 1 \(AI\)$/);
  expect(focus.querySelector('strong > span')).toHaveTextContent(/^Atlas$/);
  rerender(chip('z'));
  expect(focus).toHaveAccessibleName('Forces, team roster');
  expect(focus.querySelector('[data-side]')).toBeNull();
  expect(focus.querySelector('[data-icon-name="eye"]')).toBeNull();
});
