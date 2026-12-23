/**
 * The approved edge controls render the same compact-* buttons on every live
 * width. Wide screens add only the full unit name and a reachable Pass.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { GamePhase, GameSide } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../../GameplayLayout.render';
import type { IBattleSurface } from '../BattleSurface';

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
  e: 'Enemy Locust',
};

function view(phoneLayout = false): IGameplayLayoutViewProps {
  return {
    session: {
      config: { turnLimit: 15 },
      currentState: {
        turn: 2,
        phase: GamePhase.Movement,
        crippleVictory: { threshold: 50, crippledAtStart: [] },
      },
      units: Object.entries(NAMES).map(([id, name]) => ({ id, name })),
    },
    phaseQueueProjection: {
      activeUnitId: 'a',
      activeSide: GameSide.Player,
      unresolvedUnits: ['a'],
    },
    playerSide: GameSide.Player,
    eventActorLookup: NAMES,
    isHiddenFromViewer: () => false,
    selectedUnitId: null,
    phoneLayout,
    layout: { eventLogCollapsed: true },
    controls: { view3d: { active: false } },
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

it.each([true, false])(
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
    expect(document.querySelector('[data-testid^="desktop-"]')).toBeNull();
    fireEvent.click(status);
    expect(show).toHaveBeenCalledWith('roster', status);
  },
);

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
  expect(screen.queryByRole('button', { name: 'Team units' })).toBeNull();
  const previous = screen.getByRole('button', { name: 'Previous ally' });
  const next = screen.getByRole('button', { name: 'Next ally' });
  expect(previous.nextElementSibling).toBe(next);
  fireEvent.click(next);
  expect(focusUnit).toHaveBeenCalledWith('b');
  fireEvent.click(pill);
  expect(show).toHaveBeenCalledWith('team', pill);
  expect(pill).toHaveAttribute('aria-controls', 'compact-battle-panel');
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
        passOnly={false}
        passControl={{ unitName: 'Atlas', disabled: false, onPass }}
        decision={null}
        facingHost={jest.fn()}
        setFeedback={jest.fn()}
        setSystems={jest.fn()}
      />,
    );
    const pass = screen.queryAllByRole('button', { name: 'Pass activation' });
    expect(pass).toHaveLength(count);
    if (count) {
      fireEvent.click(pass[0]);
      expect(onPass).toHaveBeenCalledTimes(1);
    }
    expect(screen.getByTestId('compact-orders')).toBeInTheDocument();
  },
);
