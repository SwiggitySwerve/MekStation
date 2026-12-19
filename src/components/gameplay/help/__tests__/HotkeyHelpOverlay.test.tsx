/**
 * The shortcuts help is a real modal: it is labelled, takes focus when it
 * opens, keeps Tab inside, closes on Escape, returns focus to its opener and
 * owns every keystroke except `?` while it is open, so no underlying commit,
 * posture or waypoint command can act behind it.
 *
 * @spec openspec/specs/camera-controls/spec.md
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom/jest-globals';
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useCallback, useEffect, useState } from 'react';

import type { CameraControls } from '@/hooks/useCameraControls';

import { useGameplayHotkeys } from '@/hooks/useGameplayHotkeys';

import { HotkeyHelpOverlay } from '../HotkeyHelpOverlay';
import {
  isOneShotShortcutBlocked,
  postureActionForKey,
  REMOVE_LAST_WAYPOINT_KEY,
} from '../tacticalShortcuts';

function makeCamera(): CameraControls {
  return {
    zoom: 1,
    pan: { x: 0, y: 0 },
    panBy: jest.fn(),
    panByHex: jest.fn(),
    zoomTo: jest.fn(),
    zoomIn: jest.fn(),
    zoomOut: jest.fn(),
    centerOn: jest.fn(),
    prefersReducedMotion: false,
  };
}

interface IHostProps {
  readonly camera: CameraControls;
  readonly onCommit: () => void;
  readonly onOneShot: (key: string) => void;
  readonly onWindowKey: (key: string) => void;
}

/**
 * The GameplayLayout wiring in miniature: the real hotkey hook and overlay,
 * a focusable commit button, the posture / Backspace listeners' shared guard
 * and a window Enter/Space listener shaped like the action bar and turn rail
 * (they skip already-handled events).
 */
function Host({
  camera,
  onCommit,
  onOneShot,
  onWindowKey,
}: IHostProps): React.ReactElement {
  const [helpOpen, setHelpOpen] = useState(false);
  const toggle = useCallback(() => setHelpOpen((open) => !open), []);
  const close = useCallback(() => setHelpOpen(false), []);
  const noop = useCallback(() => undefined, []);
  useGameplayHotkeys({
    camera,
    selectedUnitHex: { q: 1, r: 1 },
    onToggleMinimap: noop,
    onToggleArcs: noop,
    onToggleLOS: noop,
    onToggleHelp: toggle,
    onEscape: close,
    modalOpen: helpOpen,
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      if (event.key === '?') return;
      if (!event.defaultPrevented) onWindowKey(event.key);
      if (isOneShotShortcutBlocked(event)) return;
      if (
        postureActionForKey(event.key) !== null ||
        event.key === REMOVE_LAST_WAYPOINT_KEY
      )
        onOneShot(event.key);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [onOneShot, onWindowKey]);
  return (
    <div>
      <button type="button" onClick={onCommit}>
        Commit Move
      </button>
      <HotkeyHelpOverlay open={helpOpen} onClose={close} />
    </div>
  );
}

function renderHost() {
  const camera = makeCamera();
  const onCommit = jest.fn();
  const onOneShot = jest.fn<(key: string) => void>();
  const onWindowKey = jest.fn<(key: string) => void>();
  render(
    <Host
      camera={camera}
      onCommit={onCommit}
      onOneShot={onOneShot}
      onWindowKey={onWindowKey}
    />,
  );
  return { camera, onCommit, onOneShot, onWindowKey };
}

describe('HotkeyHelpOverlay modal contract', () => {
  it('is a labelled modal dialog that focuses its close control on open', () => {
    render(<HotkeyHelpOverlay open onClose={jest.fn()} />);

    const dialog = screen.getByRole('dialog', { name: 'Keyboard Shortcuts' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Close shortcuts help' }),
    );
  });

  it('keeps Tab and Shift+Tab inside the dialog', async () => {
    render(
      <>
        <button type="button">Outside</button>
        <HotkeyHelpOverlay open onClose={jest.fn()} />
      </>,
    );
    const user = userEvent.setup();
    const close = screen.getByRole('button', { name: 'Close shortcuts help' });

    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(close);
  });

  it('pulls focus back when something outside takes it while open', () => {
    render(
      <>
        <button type="button">Outside</button>
        <HotkeyHelpOverlay open onClose={jest.fn()} />
      </>,
    );

    screen.getByRole('button', { name: 'Outside' }).focus();

    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Close shortcuts help' }),
    );
  });

  it('dismisses on Escape without a host hotkey hook', async () => {
    const onClose = jest.fn();
    render(<HotkeyHelpOverlay open onClose={onClose} />);

    await userEvent.setup().keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the opener on close and leaves a removed opener alone', () => {
    const { rerender } = render(
      <>
        <button type="button">Opener</button>
        <HotkeyHelpOverlay open={false} onClose={jest.fn()} />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    rerender(
      <>
        <button type="button">Opener</button>
        <HotkeyHelpOverlay open onClose={jest.fn()} />
      </>,
    );
    rerender(
      <>
        <button type="button">Opener</button>
        <HotkeyHelpOverlay open={false} onClose={jest.fn()} />
      </>,
    );
    expect(document.activeElement).toBe(opener);

    rerender(<HotkeyHelpOverlay open onClose={jest.fn()} />);
    expect(() =>
      rerender(<HotkeyHelpOverlay open={false} onClose={jest.fn()} />),
    ).not.toThrow();
    expect(opener.isConnected).toBe(false);
  });

  it('opened by ? on a focused commit, owns Space, Enter, Backspace and posture keys', async () => {
    const { camera, onCommit, onOneShot, onWindowKey } = renderHost();
    const user = userEvent.setup();
    const commit = screen.getByRole('button', { name: 'Commit Move' });
    commit.focus();

    await user.keyboard('?');
    expect(screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBe(
      screen.getByTestId('hotkey-help-overlay'),
    );

    await user.keyboard(' ');
    // Space activated the focused Close control: help closed, nothing behind it.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(commit);
    expect(onCommit).not.toHaveBeenCalled();

    await user.keyboard('?');
    screen.getByTestId('hotkey-help-overlay').focus();
    await user.keyboard(' {Enter}{Backspace}pPuchv');
    fireEvent.keyDown(window, { key: 'p' });
    fireEvent.keyDown(window, { key: REMOVE_LAST_WAYPOINT_KEY });

    expect(onCommit).not.toHaveBeenCalled();
    expect(onOneShot).not.toHaveBeenCalled();
    expect(onWindowKey).not.toHaveBeenCalledWith(' ');
    expect(onWindowKey).not.toHaveBeenCalledWith('Enter');
    expect(camera.centerOn).not.toHaveBeenCalled();

    // ? still toggles help closed from inside it, focus returns to the commit.
    await user.keyboard('?');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(commit);
  });

  it('closes on Escape and then lets Space activate the focused commit normally', async () => {
    const { camera, onCommit, onOneShot } = renderHost();
    const user = userEvent.setup();
    const commit = screen.getByRole('button', { name: 'Commit Move' });
    commit.focus();

    await user.keyboard('?');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(commit);

    await user.keyboard(' ');
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(camera.centerOn).not.toHaveBeenCalled();

    await user.keyboard('p');
    expect(onOneShot).toHaveBeenCalledWith('p');
  });
});
