/**
 * Tabletop dock order safety.
 *
 * While the Movement Intent Composer owns the order, the dock must not
 * expose a command that commits movement outside Lock In. Outside the
 * composer, an in-place turn ends the unit's movement, so it asks first.
 * Hotkey chips appear only for keys that a handler actually dispatches.
 */

import { within } from '@testing-library/react';

import { buildCommandRegistry } from '../useCommandRegistry';
import * as H from './TacticalActionDock.test-helpers';

const { GamePhase, TacticalActionDock, fireEvent, makeCtx, render, screen } = H;

const ROTATE_IDS = ['facing.rotate-left', 'facing.rotate-right'];

describe('tabletop dock orders', () => {
  it('drops in-place rotation from every surface while the composer owns the order', () => {
    const ids = buildCommandRegistry(
      makeCtx({ movementComposerActive: true }),
      'combat',
    ).map((command) => command.id);
    for (const id of ROTATE_IDS) expect(ids).not.toContain(id);
    // Cancel stays: it discards the composer draft through the local cancel.
    expect(ids).toContain('movement.cancel');
  });

  it('keeps in-place rotation without a composer, behind a confirmation', () => {
    const commands = buildCommandRegistry(makeCtx(), 'combat');
    for (const id of ROTATE_IDS) {
      const command = commands.find((candidate) => candidate.id === id)!;
      expect(command.requiresConfirmation).toBe(true);
      expect(command.undoable).toBe(false);
      expect(command.confirmationDetail).toMatch(/ends this unit's movement/i);
    }
  });

  it.each([
    GamePhase.Initiative,
    GamePhase.Movement,
    GamePhase.WeaponAttack,
    GamePhase.PhysicalAttack,
    GamePhase.Heat,
    GamePhase.End,
  ])('labels no unbound or camera key in %s', (phase) => {
    // Q/E rotate the map camera; no handler dispatches D, T, F or Esc to a
    // dock command. Enter and the posture keys belong to their owners.
    const unbound = ['Q', 'D', 'T', 'F', 'Esc'];
    for (const composer of [false, true]) {
      const hotkeys = buildCommandRegistry(
        makeCtx({
          phase,
          targetUnitId: 'enemy-1',
          ...(composer
            ? { movementComposerActive: true, attackComposerActive: true }
            : {}),
        }),
        'combat',
      )
        .map((command) => command.hotkey)
        .filter((hotkey): hotkey is string => Boolean(hotkey));
      for (const hotkey of hotkeys) expect(unbound).not.toContain(hotkey);
    }
  });

  it('asks before an in-place turn and commits only on approval', () => {
    const onAction = jest.fn();
    render(
      <TacticalActionDock
        ctx={makeCtx()}
        shellMode="combat"
        onAction={onAction}
      />,
    );

    const button = screen.getByTestId('command-btn-facing.rotate-left');
    expect(button).not.toHaveTextContent('(Q)');
    fireEvent.click(button);
    expect(onAction).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/ends this unit's movement/i);

    fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/ }));
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('command-btn-facing.rotate-left'));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /^Confirm Rotate Left$/,
      }),
    );
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith('facing-left', {});
  });

  it('keeps the Eject question open while the pointer crosses the map', () => {
    const onAction = jest.fn();
    const dock = (ctx: ReturnType<typeof makeCtx>) => (
      <TacticalActionDock ctx={ctx} shellMode="combat" onAction={onAction} />
    );
    const view = render(dock(makeCtx()));
    fireEvent.click(screen.getByTestId('command-btn-utility.eject'));

    // Every hex under the pointer brings a new context with its own forecast.
    view.rerender(dock(makeCtx({ hoveredHex: { q: 2, r: 1 } })));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Eject' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith('eject', expect.anything());

    // The question was about one unit: it closes when another unit acts.
    fireEvent.click(screen.getByTestId('command-btn-utility.eject'));
    view.rerender(dock(makeCtx({ activeUnitId: 'player-2' })));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows Cancel without an Esc chip it cannot honour', () => {
    render(
      <TacticalActionDock
        ctx={makeCtx()}
        shellMode="combat"
        onAction={jest.fn()}
      />,
    );
    expect(
      screen.getByTestId('command-btn-movement.cancel'),
    ).not.toHaveTextContent('Esc');
  });
});
