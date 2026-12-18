// @spec openspec/changes/complete-multiplayer-game-surface/specs/multiplayer-game-surface/spec.md
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ConfirmedOrder } from '../NetworkedConfirmedOrder';
import { useNativeDialogStub } from './nativeDialog.test-support';

/**
 * The confirmation must open on the browser top layer: a hosted action dock
 * that clips its overflow once hid the confirm and Cancel buttons, so an
 * in-tree overlay is not enough.
 */
describe('ConfirmedOrder top-layer confirmation', () => {
  useNativeDialogStub();

  function renderOrder(onConfirm = jest.fn()) {
    const view = render(
      <div data-testid="clipping-dock" style={{ overflow: 'hidden' }}>
        <ConfirmedOrder
          testId="concede-button"
          label="Concede"
          enabled
          describedBy={undefined}
          authorityKey="pid_guest"
          title="Concede match?"
          body="This ends the match for your side."
          confirmLabel="Concede match"
          onConfirm={onConfirm}
        />
      </div>,
    );
    return { ...view, onConfirm };
  }

  it('opens a native modal dialog outside the clipping dock without sending', () => {
    const { onConfirm } = renderOrder();
    fireEvent.click(screen.getByTestId('concede-button'));

    const dialog = screen.getByRole('dialog', { name: 'Concede match?' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('clipping-dock')).not.toContainElement(dialog);
    expect(dialog).toContainElement(
      screen.getByTestId('concede-button-cancel'),
    );
    expect(dialog).toContainElement(
      screen.getByTestId('concede-button-confirm'),
    );
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('cancel closes without sending and returns focus to the trigger', () => {
    const { onConfirm } = renderOrder();
    const trigger = screen.getByTestId('concede-button');
    trigger.focus();
    fireEvent.click(trigger);
    expect(
      screen.getByRole('dialog', { name: 'Concede match?' }),
    ).toContainElement(document.activeElement as HTMLElement);

    fireEvent.click(screen.getByTestId('concede-button-cancel'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('confirm sends exactly once and returns focus to the trigger', () => {
    const { onConfirm } = renderOrder();
    const trigger = screen.getByTestId('concede-button');
    trigger.focus();
    fireEvent.click(trigger);
    const confirm = screen.getByTestId('concede-button-confirm');
    // Both clicks land before React commits the close, as a fast double
    // click can.
    act(() => {
      confirm.click();
      confirm.click();
    });

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
