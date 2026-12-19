import {
  createEvent,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { HotkeyHelpOverlay } from '@/components/gameplay/help/HotkeyHelpOverlay';
import { POSTURE_SHORTCUTS } from '@/components/gameplay/help/tacticalShortcuts';
import { TacticalActionDock } from '@/components/gameplay/TacticalActionDock';
import { HexContextMenu } from '@/components/gameplay/TacticalActionDock/HexContextMenu';
import { Button } from '@/components/ui/Button';
import { DialogTemplate } from '@/components/ui/DialogTemplate';
import { GamePhase } from '@/types/gameplay';

import type { CameraControls } from '../useCameraControls';

import { useGameplayHotkeys } from '../useGameplayHotkeys';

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

function renderHotkeys(
  overrides: Partial<Parameters<typeof useGameplayHotkeys>[0]> = {},
) {
  const camera = makeCamera();
  const callbacks = {
    onToggleMinimap: jest.fn(),
    onToggleArcs: jest.fn(),
    onToggleLOS: jest.fn(),
    onToggleHelp: jest.fn(),
    onEscape: jest.fn(),
  };

  renderHook(() =>
    useGameplayHotkeys({
      camera,
      selectedUnitHex: { q: 2, r: -1 },
      modalOpen: false,
      ...callbacks,
      ...overrides,
    }),
  );

  return { camera, callbacks };
}

describe('useGameplayHotkeys', () => {
  it('leaves Escape and Tab ownership with the real tactical dialog', async () => {
    const { camera, callbacks } = renderHotkeys();
    const onAction = jest.fn();
    render(
      <TacticalActionDock
        ctx={{
          activeUnitId: 'unit-a',
          selectedUnitId: 'unit-a',
          targetUnitId: null,
          hoveredHex: null,
          phase: GamePhase.WeaponAttack,
          canAct: true,
        }}
        shellMode="combat"
        onAction={onAction}
      />,
    );
    const user = userEvent.setup();
    const trigger = screen.getByTestId('command-btn-heat-end.end-phase');
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'End Phase?' });
    const close = within(dialog).getByRole('button', { name: 'Close dialog' });
    const confirm = within(dialog).getByRole('button', {
      name: 'Confirm End Phase',
    });
    confirm.focus();

    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(confirm);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
    expect(onAction).not.toHaveBeenCalled();
    expect(callbacks.onEscape).not.toHaveBeenCalled();
    expect(callbacks.onToggleHelp).not.toHaveBeenCalled();
    expect(camera.centerOn).not.toHaveBeenCalled();
  });

  it('suppresses camera and overlay/help shortcuts while a real app dialog is rendered', async () => {
    const { camera, callbacks } = renderHotkeys();
    render(
      <DialogTemplate isOpen title="End Phase?" onClose={jest.fn()}>
        Continue to the next phase?
      </DialogTemplate>,
    );
    screen.getByRole('button', { name: 'Close dialog' }).focus();

    await userEvent.setup().keyboard('wAMl?{ArrowUp}+-');
    // The modal guard also owns events whose target is the window, rather than a
    // dialog child (for example a document-level shortcut activation).
    fireEvent.keyDown(window, { key: ' ' });
    fireEvent.keyDown(window, { key: '?' });

    expect(camera.panByHex).not.toHaveBeenCalled();
    expect(camera.zoomIn).not.toHaveBeenCalled();
    expect(camera.zoomOut).not.toHaveBeenCalled();
    expect(camera.centerOn).not.toHaveBeenCalled();
    for (const callback of Object.values(callbacks))
      expect(callback).not.toHaveBeenCalled();
  });

  it('restores ordinary shortcuts after the real app dialog closes', () => {
    const { camera, callbacks } = renderHotkeys();
    const { rerender } = render(
      <DialogTemplate isOpen title="End Phase?" onClose={jest.fn()}>
        Continue to the next phase?
      </DialogTemplate>,
    );
    fireEvent.keyDown(window, { key: 'w' });
    expect(camera.panByHex).not.toHaveBeenCalled();

    rerender(
      <DialogTemplate isOpen={false} title="End Phase?" onClose={jest.fn()}>
        Continue to the next phase?
      </DialogTemplate>,
    );
    fireEvent.keyDown(window, { key: 'w' });
    fireEvent.keyDown(window, { key: ' ' });
    fireEvent.keyDown(window, { key: '?' });

    expect(camera.panByHex).toHaveBeenCalledTimes(1);
    expect(camera.panByHex).toHaveBeenCalledWith('up');
    expect(camera.centerOn).toHaveBeenCalledTimes(1);
    expect(callbacks.onToggleHelp).toHaveBeenCalledTimes(1);
  });

  it('keeps ? for the hook while the actual shortcuts help overlay owns Escape and Space', async () => {
    const { camera, callbacks } = renderHotkeys({ modalOpen: true });
    const onClose = jest.fn();
    render(<HotkeyHelpOverlay open onClose={onClose} />);
    screen.getByRole('button', { name: 'Close shortcuts help' }).focus();

    await userEvent.setup().keyboard('?{Escape} ');

    expect(callbacks.onToggleHelp).toHaveBeenCalledTimes(1);
    // The dialog closes itself on Escape; the key never reaches the board.
    expect(callbacks.onEscape).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(camera.centerOn).not.toHaveBeenCalled();
  });
  it.each(['Confirm End Phase', 'Cancel'])(
    'Space activates %s in the actual tactical dialog',
    async (label) => {
      const { camera, callbacks } = renderHotkeys();
      const onAction = jest.fn();
      render(
        <TacticalActionDock
          ctx={{
            activeUnitId: 'unit-a',
            selectedUnitId: 'unit-a',
            targetUnitId: null,
            hoveredHex: null,
            phase: GamePhase.WeaponAttack,
            canAct: true,
          }}
          shellMode="combat"
          onAction={onAction}
        />,
      );
      const user = userEvent.setup();
      await user.click(screen.getByTestId('command-btn-heat-end.end-phase'));
      screen.getByRole('button', { name: label }).focus();

      await user.keyboard(' ');

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(camera.centerOn).not.toHaveBeenCalled();
      expect(callbacks.onEscape).not.toHaveBeenCalled();
      expect(callbacks.onToggleHelp).not.toHaveBeenCalled();
      expect(onAction).toHaveBeenCalledTimes(label === 'Cancel' ? 0 : 1);
      if (label !== 'Cancel')
        expect(onAction).toHaveBeenCalledWith('lock', { endPhase: true });
    },
  );
  it('permits Space to activate a focused real dialog button without recentering', async () => {
    const { camera } = renderHotkeys();
    const confirm = jest.fn();
    render(
      <DialogTemplate
        isOpen
        title="End Phase?"
        onClose={jest.fn()}
        footer={<Button onClick={confirm}>Confirm End Phase</Button>}
      >
        Continue to the next phase?
      </DialogTemplate>,
    );
    screen.getByRole('button', { name: 'Confirm End Phase' }).focus();

    await userEvent.setup().keyboard(' ');

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(camera.centerOn).not.toHaveBeenCalled();
  });
  it('pans left on A in either case and toggles firing arcs only on Shift+A', () => {
    const { camera, callbacks } = renderHotkeys();

    fireEvent.keyDown(window, { key: 'a' });
    // Caps Lock reports 'A' without Shift: it must pan like W, S and D do.
    fireEvent.keyDown(window, { key: 'A' });
    fireEvent.keyDown(window, { key: 'A', shiftKey: true });

    expect(camera.panByHex).toHaveBeenNthCalledWith(1, 'left');
    expect(camera.panByHex).toHaveBeenNthCalledWith(2, 'left');
    expect(camera.panByHex).toHaveBeenCalledTimes(2);
    expect(callbacks.onToggleArcs).toHaveBeenCalledTimes(1);
  });

  it('leaves Ctrl, Cmd and Alt chords to the browser', () => {
    const { camera, callbacks } = renderHotkeys();

    const save = createEvent.keyDown(window, {
      key: 's',
      ctrlKey: true,
      cancelable: true,
    });
    fireEvent(window, save);
    fireEvent.keyDown(window, { key: 'w', metaKey: true });
    fireEvent.keyDown(window, { key: 'm', altKey: true });
    fireEvent.keyDown(window, { key: 'A', shiftKey: true, ctrlKey: true });

    expect(save.defaultPrevented).toBe(false);
    expect(camera.panByHex).not.toHaveBeenCalled();
    expect(callbacks.onToggleMinimap).not.toHaveBeenCalled();
    expect(callbacks.onToggleArcs).not.toHaveBeenCalled();
  });

  it('toggles overlays once per press while a held key auto-repeats', () => {
    const { camera, callbacks } = renderHotkeys();

    fireEvent.keyDown(window, { key: 'm' });
    fireEvent.keyDown(window, { key: 'm', repeat: true });
    fireEvent.keyDown(window, { key: 'l', repeat: true });
    fireEvent.keyDown(window, { key: 'w' });
    fireEvent.keyDown(window, { key: 'w', repeat: true });

    expect(callbacks.onToggleMinimap).toHaveBeenCalledTimes(1);
    expect(callbacks.onToggleLOS).not.toHaveBeenCalled();
    // A held pan key keeps scrolling the board.
    expect(camera.panByHex).toHaveBeenCalledTimes(2);
  });

  it('lists every movement, rotation and overlay key the board answers to', () => {
    render(<HotkeyHelpOverlay open onClose={jest.fn()} />);

    const movement = within(screen.getByTestId('hotkey-group-movement'));
    for (const { key, label } of POSTURE_SHORTCUTS) {
      const row = movement.getByText(label, { exact: false }).closest('li');
      expect(row).not.toBeNull();
      expect(within(row as HTMLElement).getByText(key)).toBeInTheDocument();
    }
    const pop = movement.getByText(/last waypoint/i).closest('li');
    expect(
      within(pop as HTMLElement).getByText('Backspace'),
    ).toBeInTheDocument();

    const cameraGroup = within(screen.getByTestId('hotkey-group-camera'));
    const rotate = cameraGroup.getByText(/rotate/i).closest('li');
    expect(within(rotate as HTMLElement).getByText('Q')).toBeInTheDocument();
    expect(within(rotate as HTMLElement).getByText('E')).toBeInTheDocument();

    const overlays = within(screen.getByTestId('hotkey-group-overlays'));
    const arcs = overlays.getByText(/firing arcs/i).closest('li');
    expect(
      within(arcs as HTMLElement).getByText('Shift+A'),
    ).toBeInTheDocument();
  });

  it('suppresses gameplay keys while modalOpen but still handles Escape and help', () => {
    const { camera, callbacks } = renderHotkeys({ modalOpen: true });

    fireEvent.keyDown(window, { key: 'm' });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: '?' });

    expect(callbacks.onToggleMinimap).not.toHaveBeenCalled();
    expect(camera.panByHex).not.toHaveBeenCalled();
    expect(callbacks.onEscape).toHaveBeenCalledTimes(1);
    expect(callbacks.onToggleHelp).toHaveBeenCalledTimes(1);
  });

  it('ignores board keys while another board hides the SVG board, keeping Escape and help', () => {
    const { camera, callbacks } = renderHotkeys({ boardHotkeysEnabled: false });

    for (const key of ['w', 'ArrowLeft', '+', '-', ' ', 'm', 'A', 'l']) {
      fireEvent.keyDown(window, { key });
    }
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: '?' });

    expect(camera.panByHex).not.toHaveBeenCalled();
    expect(camera.zoomIn).not.toHaveBeenCalled();
    expect(camera.zoomOut).not.toHaveBeenCalled();
    expect(camera.centerOn).not.toHaveBeenCalled();
    expect(callbacks.onToggleMinimap).not.toHaveBeenCalled();
    expect(callbacks.onToggleArcs).not.toHaveBeenCalled();
    expect(callbacks.onToggleLOS).not.toHaveBeenCalled();
    expect(callbacks.onEscape).toHaveBeenCalledTimes(1);
    expect(callbacks.onToggleHelp).toHaveBeenCalledTimes(1);
  });

  it('does not steal keystrokes from form controls', () => {
    const { camera, callbacks } = renderHotkeys();
    const input = document.createElement('input');
    document.body.appendChild(input);

    fireEvent.keyDown(input, { key: 'A' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });

    expect(callbacks.onToggleArcs).not.toHaveBeenCalled();
    expect(camera.panByHex).not.toHaveBeenCalled();

    input.remove();
  });

  it('lets Space activate a focused control outside any dialog without recentering', async () => {
    const { camera } = renderHotkeys();
    const commit = jest.fn();
    render(<Button onClick={commit}>Commit Move</Button>);
    screen.getByRole('button', { name: 'Commit Move' }).focus();

    await userEvent.setup().keyboard(' ');

    expect(commit).toHaveBeenCalledTimes(1);
    expect(camera.centerOn).not.toHaveBeenCalled();
  });

  it('leaves Space to a focused native details summary without recentering', () => {
    const { camera } = renderHotkeys();
    render(
      <details>
        <summary>Unit notes</summary>
        <p>Armor detail</p>
      </details>,
    );
    const summary = screen.getByText('Unit notes');
    summary.focus();

    const space = createEvent.keyDown(summary, { key: ' ', cancelable: true });
    fireEvent(summary, space);

    // The browser toggles the disclosure only when Space is not prevented.
    expect(space.defaultPrevented).toBe(false);
    expect(camera.centerOn).not.toHaveBeenCalled();
  });

  it('leaves Space to a control inside a compact battle panel', () => {
    const { camera } = renderHotkeys();
    render(
      <section data-battle-panel="menu">
        <span role="menuitem" tabIndex={0}>
          Forfeit
        </span>
      </section>,
    );
    const item = screen.getByRole('menuitem', { name: 'Forfeit' });
    item.focus();

    const space = createEvent.keyDown(item, { key: ' ', cancelable: true });
    fireEvent(item, space);

    expect(space.defaultPrevented).toBe(false);
    expect(camera.centerOn).not.toHaveBeenCalled();
  });

  it('keeps Space recentering while the battlefield map itself has focus', () => {
    const { camera } = renderHotkeys({ selectedUnitHex: { q: 1, r: 1 } });
    render(<svg tabIndex={0} aria-label="Tactical map battlefield" />);
    const map = screen.getByLabelText('Tactical map battlefield');
    map.focus();

    const space = createEvent.keyDown(map, { key: ' ', cancelable: true });
    fireEvent(map, space);

    expect(space.defaultPrevented).toBe(true);
    expect(camera.centerOn).toHaveBeenCalledWith({ q: 1, r: 1 });
  });

  it('leaves camera, overlay and Escape keys to an open hex context menu', () => {
    const { camera, callbacks } = renderHotkeys();
    const onClose = jest.fn();
    const { unmount } = render(
      <HexContextMenu
        hex={{ q: 1, r: 0 }}
        ctx={{
          activeUnitId: 'unit-a',
          selectedUnitId: 'unit-a',
          targetUnitId: null,
          hoveredHex: null,
          phase: GamePhase.Movement,
          canAct: true,
        }}
        shellMode="combat"
        anchor={{ x: 10, y: 10 }}
        onClose={onClose}
        onAction={jest.fn()}
      />,
    );
    expect(screen.getByRole('menu')).toBeTruthy();

    for (const key of ['w', 'ArrowLeft', '+', ' ', 'm', 'l']) {
      const press = createEvent.keyDown(window, { key, cancelable: true });
      fireEvent(window, press);
      expect(press.defaultPrevented).toBe(false);
    }
    fireEvent.keyDown(window, { key: 'A', shiftKey: true });
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(camera.panByHex).not.toHaveBeenCalled();
    expect(camera.zoomIn).not.toHaveBeenCalled();
    expect(camera.centerOn).not.toHaveBeenCalled();
    expect(callbacks.onToggleMinimap).not.toHaveBeenCalled();
    expect(callbacks.onToggleLOS).not.toHaveBeenCalled();
    expect(callbacks.onToggleArcs).not.toHaveBeenCalled();
    expect(callbacks.onEscape).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    unmount();
    fireEvent.keyDown(window, { key: 'w' });
    expect(camera.panByHex).toHaveBeenCalledWith('up');
  });

  it('recenters on Space only when a selected unit hex exists', () => {
    const { camera } = renderHotkeys({ selectedUnitHex: { q: 3, r: 4 } });

    fireEvent.keyDown(window, { key: ' ' });

    expect(camera.centerOn).toHaveBeenCalledWith({ q: 3, r: 4 });
  });
});
