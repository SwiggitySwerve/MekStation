import '@testing-library/jest-dom';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { LockState, type IGameSession } from '@/types/gameplay';

import {
  BATTLE_KINDS,
  createDemoSession,
  createInteractiveSessionStub,
  GameplayLayout,
  openUnitSheet,
  renderLayout,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

/** Every unit has acted, so the phase can end. */
function lockedSession(
  kind: (session: IGameSession) => IGameSession,
): IGameSession {
  const session = kind(createDemoSession());
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: Object.fromEntries(
        Object.entries(session.currentState.units).map(([id, unit]) => [
          id,
          { ...unit, lockState: LockState.Locked },
        ]),
      ),
    },
  };
}

describe('Tactical battlefield layout', () => {
  // A sequenced phase without a choice ends by itself unless the player turns
  // that off. Here only the player ends it.
  beforeEach(() =>
    useTacticalSettingsStore.setState({ automaticSteps: false }),
  );
  afterEach(() => useTacticalSettingsStore.setState({ automaticSteps: true }));

  it.each(BATTLE_KINDS)(
    'gives the full field to the board of %s, with and without a selection',
    (_kind, kind) => {
      const session = kind(createDemoSession());
      const interactiveSession = createInteractiveSessionStub(session);
      const { rerender } = renderLayout({ session, interactiveSession });
      expect(screen.getByTestId('map-projection-layer')).toHaveAttribute(
        'data-projection-mode',
        'tabletop',
      );
      expect(screen.getByTestId('tabletop-labels')).toBeInTheDocument();
      const elevation = screen.getByTestId('overlay-toggle-elevation');
      expect(elevation).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(elevation);
      expect(elevation).toHaveAttribute('aria-pressed', 'true');
      const map = screen.getByTestId('map-panel');
      expect(map).toBeVisible();
      expect(screen.queryByTestId('resize-handle')).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('record-sheet-panel'),
      ).not.toBeInTheDocument();

      rerender(
        <GameplayLayout
          session={session}
          interactiveSession={interactiveSession}
          selectedUnitId="unit-player-1"
          onUnitSelect={jest.fn()}
          onAction={jest.fn()}
        />,
      );
      expect(screen.getByTestId('map-panel')).toBe(map);
      expect(screen.getByTestId('overlay-toggle-elevation')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      // The sheet lies over the map, which keeps its size.
      const sheet = openUnitSheet();
      expect(sheet).toBeVisible();
      expect(map).not.toContainElement(sheet);
      expect(map).toBeVisible();
      expect(
        within(sheet).getByTestId('record-sheet-unit-name'),
      ).toHaveTextContent('Atlas');
    },
  );

  it.each(BATTLE_KINDS)(
    'keeps a single set of layer buttons and an icon for the filtered log in %s',
    async (_kind, kind) => {
      const session = kind(createDemoSession());
      renderLayout({
        session,
        interactiveSession: createInteractiveSessionStub(session),
      });
      fireEvent.click(screen.getByTestId('compact-terrain'));
      const covers = screen.getAllByTestId('overlay-toggle-cover');
      expect(covers).toHaveLength(1);
      const [cover] = covers;
      expect(cover).toBeVisible();
      fireEvent.click(cover);
      const pressed = cover.getAttribute('aria-pressed');
      const menu = screen.getByTestId('compact-menu');
      fireEvent.click(menu);
      const log = screen.getByTestId('event-log-toggle');
      expect(log).toBeVisible();
      expect(log).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(log);
      expect(log).toHaveAttribute('aria-expanded', 'true');
      // The log lies over the whole page, not inside the map panel.
      expect(screen.getByTestId('event-log-search')).toHaveFocus();
      fireEvent.keyDown(screen.getByTestId('event-log-content'), {
        key: 'Escape',
      });
      // Its button folds away with the menu, so the menu has the focus.
      await waitFor(() => expect(menu).toHaveFocus());
      expect(screen.queryByTestId('event-log-content')).not.toBeInTheDocument();
      expect(cover).toHaveAttribute('aria-pressed', pressed);
    },
  );

  it.each(BATTLE_KINDS)(
    'uses exactly one phase control in %s and keeps Enter on the same path',
    (_kind, kind) => {
      const onAction = jest.fn();
      const session = lockedSession(kind);
      render(
        <GameplayLayout
          session={session}
          interactiveSession={createInteractiveSessionStub(session)}
          selectedUnitId={null}
          onUnitSelect={jest.fn()}
          onAction={onAction}
        />,
      );
      expect(screen.getAllByTestId('sp-advance-phase-button')).toHaveLength(1);
      expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
      fireEvent.keyDown(screen.getByTestId('compact-menu'), { key: 'Enter' });
      expect(onAction).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      fireEvent.keyDown(window, { key: 'Enter' });
      expect(onAction).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId('sp-advance-phase-button'));
      expect(onAction.mock.calls[1]).toEqual(onAction.mock.calls[0]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );

  it.each(BATTLE_KINDS)(
    'keeps a refused host command out of the phase button of %s as well as the dock',
    (_kind, kind) => {
      const onAction = jest.fn();
      const reason = 'Waiting for the host to return.';
      // The same battle advances without the refusal, as the test above shows.
      const session = lockedSession(kind);
      render(
        <GameplayLayout
          session={session}
          interactiveSession={createInteractiveSessionStub(session)}
          selectedUnitId={null}
          onUnitSelect={jest.fn()}
          onAction={onAction}
          commandGate={{ available: false, reason }}
        />,
      );
      const advance = screen.getByTestId('sp-advance-phase-button');
      expect(advance).toBeDisabled();
      expect(advance).toHaveAccessibleDescription(
        expect.stringContaining(reason),
      );
      fireEvent.click(advance);
      fireEvent.keyDown(window, { key: 'Enter' });
      expect(onAction).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );
});
